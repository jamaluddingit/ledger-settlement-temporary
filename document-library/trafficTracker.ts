import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isValidIdentifier } from './visitorTracker';
import { UserSubscriptionRecord, getActiveSubscriptionForEmail, isSubscriptionActive } from './subscriptionManager';

export type TrafficUserStatus = 'admin' | 'whitelisted' | 'paid' | 'expired' | 'free' | 'guest';

export interface TrafficDocActivity {
  docId: string;
  title: string;
  category: string;
  count: number;
  lastAt: number;
}

export interface TrafficUserRecord {
  id: string; // 'traffic_user_<sanitizedEmail>' or 'traffic_guest_<visitorId>'
  kind: 'gmail' | 'guest';
  identifier: string; // Gmail email or 'Guest-<shortId>'
  visitorId?: string;
  firstSeenAt: number;
  lastSeenAt: number;
  visitCount: number;
  viewCount: number;
  downloadCount: number;
  lockedAttemptCount: number;
  deviceInfo: string;
  browserInfo: string;
  viewedDocs: TrafficDocActivity[];
  downloadedDocs: TrafficDocActivity[];
  lockedDocs: TrafficDocActivity[];
}

export interface TrafficIdentity {
  email?: string;
  isAdmin?: boolean;
}

const VISITOR_ID_KEY = 'audit_traffic_visitor_id';
const OWN_RECORD_CACHE_PREFIX = 'audit_traffic_own_record_';
const SESSION_PING_PREFIX = 'audit_traffic_session_ping_';
const ADMIN_TRAFFIC_LAST_SEEN_KEY = 'audit_admin_traffic_last_seen_at';
const MAX_DOC_HISTORY = 30;
const MAX_LOCKED_HISTORY = 20;

const memoryRecordCache = new Map<string, TrafficUserRecord>();
const cloudHydratedIds = new Set<string>();
const pendingWriteChains = new Map<string, Promise<void>>();

const sanitizeEmailForRowId = (email: string): string => {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9@._-]/g, '_');
};

export const getOrCreateBrowserVisitorId = (): string => {
  try {
    let existing = localStorage.getItem(VISITOR_ID_KEY);
    if (existing && existing.length >= 6) return existing;
    const randomPart = Math.random().toString(36).substring(2, 8);
    const tsPart = Date.now().toString(36).slice(-5);
    existing = `${tsPart}_${randomPart}`;
    localStorage.setItem(VISITOR_ID_KEY, existing);
    return existing;
  } catch {
    return `anon_${Math.random().toString(36).substring(2, 10)}`;
  }
};

export const detectDeviceAndBrowser = (): { deviceInfo: string; browserInfo: string } => {
  if (typeof navigator === 'undefined') {
    return { deviceInfo: 'Desktop', browserInfo: 'Browser' };
  }
  const ua = navigator.userAgent || '';
  const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  let os = 'Desktop';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac/i.test(ua)) os = 'Mac';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';

  return {
    deviceInfo: `${isMobile ? 'Mobile' : 'Desktop'} (${os})`,
    browserInfo: browser
  };
};

const resolveTrafficIdentity = (identity?: TrafficIdentity): {
  rowId: string;
  kind: 'gmail' | 'guest';
  identifier: string;
  visitorId: string;
} => {
  const visitorId = getOrCreateBrowserVisitorId();
  const cleanEmail = (identity?.email || '').trim().toLowerCase();
  if (cleanEmail && isValidIdentifier(cleanEmail)) {
    return {
      rowId: `traffic_user_${sanitizeEmailForRowId(cleanEmail)}`,
      kind: 'gmail',
      identifier: cleanEmail,
      visitorId
    };
  }
  const shortGuest = visitorId.slice(0, 6).toUpperCase();
  return {
    rowId: `traffic_guest_${visitorId}`,
    kind: 'guest',
    identifier: `অতিথি-${shortGuest}`,
    visitorId
  };
};

const normalizeDocList = (list: any, limit: number): TrafficDocActivity[] => {
  if (!Array.isArray(list)) return [];
  const map = new Map<string, TrafficDocActivity>();
  for (const item of list) {
    if (!item || !item.docId) continue;
    const key = String(item.docId);
    const prev = map.get(key);
    const count = Math.max(1, Number(item.count) || 1);
    const lastAt = Number(item.lastAt) || 0;
    if (prev) {
      map.set(key, {
        docId: key,
        title: String(item.title || prev.title || 'শিরোনামহীন নথি'),
        category: String(item.category || prev.category || 'অন্যান্য'),
        count: Math.max(prev.count, count),
        lastAt: Math.max(prev.lastAt, lastAt)
      });
    } else {
      map.set(key, {
        docId: key,
        title: String(item.title || 'শিরোনামহীন নথি'),
        category: String(item.category || 'অন্যান্য'),
        count,
        lastAt
      });
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.lastAt - a.lastAt)
    .slice(0, limit);
};

const mergeDocActivities = (
  aList: TrafficDocActivity[],
  bList: TrafficDocActivity[],
  limit: number
): TrafficDocActivity[] => {
  const map = new Map<string, TrafficDocActivity>();
  for (const item of [...aList, ...bList]) {
    if (!item || !item.docId) continue;
    const existing = map.get(item.docId);
    if (existing) {
      map.set(item.docId, {
        docId: item.docId,
        title: item.title || existing.title,
        category: item.category || existing.category,
        count: Math.max(existing.count, item.count),
        lastAt: Math.max(existing.lastAt, item.lastAt)
      });
    } else {
      map.set(item.docId, { ...item });
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.lastAt - a.lastAt)
    .slice(0, limit);
};

const upsertDocActivity = (
  list: TrafficDocActivity[],
  doc: { id: string; title?: string; category?: string },
  now: number,
  limit: number
): TrafficDocActivity[] => {
  const docId = String(doc.id || '');
  if (!docId) return list;
  const title = String(doc.title || 'শিরোনামহীন নথি').slice(0, 140);
  const category = String(doc.category || 'অন্যান্য');
  const next = [...list];
  const idx = next.findIndex(item => item.docId === docId);
  if (idx >= 0) {
    next[idx] = {
      docId,
      title,
      category,
      count: (next[idx].count || 0) + 1,
      lastAt: now
    };
  } else {
    next.unshift({
      docId,
      title,
      category,
      count: 1,
      lastAt: now
    });
  }
  return next.sort((a, b) => b.lastAt - a.lastAt).slice(0, limit);
};

export const normalizeTrafficRecord = (raw: any, fallbackId = ''): TrafficUserRecord | null => {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || fallbackId || '');
  if (!id || (!id.startsWith('traffic_user_') && !id.startsWith('traffic_guest_'))) return null;
  const kind: 'gmail' | 'guest' = raw.kind === 'guest' || id.startsWith('traffic_guest_') ? 'guest' : 'gmail';
  const now = Date.now();
  return {
    id,
    kind,
    identifier: String(raw.identifier || (kind === 'guest' ? 'অতিথি ভিজিটর' : 'Unknown')),
    visitorId: raw.visitorId ? String(raw.visitorId) : undefined,
    firstSeenAt: Number(raw.firstSeenAt) || now,
    lastSeenAt: Number(raw.lastSeenAt) || now,
    visitCount: Math.max(1, Number(raw.visitCount) || 1),
    viewCount: Math.max(0, Number(raw.viewCount) || 0),
    downloadCount: Math.max(0, Number(raw.downloadCount) || 0),
    lockedAttemptCount: Math.max(0, Number(raw.lockedAttemptCount) || 0),
    deviceInfo: String(raw.deviceInfo || 'Desktop'),
    browserInfo: String(raw.browserInfo || 'Browser'),
    viewedDocs: normalizeDocList(raw.viewedDocs, MAX_DOC_HISTORY),
    downloadedDocs: normalizeDocList(raw.downloadedDocs, MAX_DOC_HISTORY),
    lockedDocs: normalizeDocList(raw.lockedDocs, MAX_LOCKED_HISTORY)
  };
};

const readLocalCachedRecord = (rowId: string): TrafficUserRecord | null => {
  if (memoryRecordCache.has(rowId)) {
    return memoryRecordCache.get(rowId)!;
  }
  try {
    const raw = localStorage.getItem(`${OWN_RECORD_CACHE_PREFIX}${rowId}`);
    if (raw) {
      const parsed = normalizeTrafficRecord(JSON.parse(raw), rowId);
      if (parsed) {
        memoryRecordCache.set(rowId, parsed);
        return parsed;
      }
    }
  } catch {}
  return null;
};

const writeLocalCachedRecord = (record: TrafficUserRecord) => {
  memoryRecordCache.set(record.id, record);
  try {
    localStorage.setItem(`${OWN_RECORD_CACHE_PREFIX}${record.id}`, JSON.stringify(record));
  } catch {}
};

const hydrateRecordFromCloudOnce = async (rowId: string): Promise<TrafficUserRecord | null> => {
  if (!isSupabaseConfigured || cloudHydratedIds.has(rowId)) {
    return readLocalCachedRecord(rowId);
  }
  cloudHydratedIds.add(rowId);
  try {
    const { data, error } = await supabase
      .from('settlement_entries')
      .select('content')
      .eq('id', rowId)
      .maybeSingle();

    if (!error && data && data.content) {
      const parsedJson = typeof data.content === 'string' ? JSON.parse(data.content) : data.content;
      const cloudRecord = normalizeTrafficRecord(parsedJson, rowId);
      if (cloudRecord) {
        return cloudRecord;
      }
    }
  } catch {}
  return null;
};

const enqueueRecordMutation = (
  identity: TrafficIdentity | undefined,
  mutator: (current: TrafficUserRecord, now: number) => TrafficUserRecord | null
): void => {
  const resolved = resolveTrafficIdentity(identity);
  const { rowId, kind, identifier, visitorId } = resolved;

  const previousChain = pendingWriteChains.get(rowId) || Promise.resolve();
  const nextChain = previousChain
    .catch(() => {})
    .then(async () => {
      const now = Date.now();
      const { deviceInfo, browserInfo } = detectDeviceAndBrowser();
      const localExisting = readLocalCachedRecord(rowId);
      const cloudExisting = await hydrateRecordFromCloudOnce(rowId);

      let base: TrafficUserRecord;
      if (cloudExisting && localExisting) {
        base = {
          ...cloudExisting,
          ...localExisting,
          firstSeenAt: Math.min(cloudExisting.firstSeenAt, localExisting.firstSeenAt),
          lastSeenAt: Math.max(cloudExisting.lastSeenAt, localExisting.lastSeenAt),
          visitCount: Math.max(cloudExisting.visitCount, localExisting.visitCount),
          viewCount: Math.max(cloudExisting.viewCount, localExisting.viewCount),
          downloadCount: Math.max(cloudExisting.downloadCount, localExisting.downloadCount),
          lockedAttemptCount: Math.max(cloudExisting.lockedAttemptCount, localExisting.lockedAttemptCount),
          viewedDocs: mergeDocActivities(cloudExisting.viewedDocs, localExisting.viewedDocs, MAX_DOC_HISTORY),
          downloadedDocs: mergeDocActivities(cloudExisting.downloadedDocs, localExisting.downloadedDocs, MAX_DOC_HISTORY),
          lockedDocs: mergeDocActivities(cloudExisting.lockedDocs, localExisting.lockedDocs, MAX_LOCKED_HISTORY)
        };
      } else if (cloudExisting) {
        base = cloudExisting;
      } else if (localExisting) {
        base = localExisting;
      } else {
        base = {
          id: rowId,
          kind,
          identifier,
          visitorId,
          firstSeenAt: now,
          lastSeenAt: now,
          visitCount: 0,
          viewCount: 0,
          downloadCount: 0,
          lockedAttemptCount: 0,
          deviceInfo,
          browserInfo,
          viewedDocs: [],
          downloadedDocs: [],
          lockedDocs: []
        };
      }

      const updated = mutator(
        {
          ...base,
          identifier,
          visitorId,
          deviceInfo,
          browserInfo
        },
        now
      );

      if (!updated) return;
      updated.visitCount = Math.max(1, updated.visitCount);
      writeLocalCachedRecord(updated);

      if (!isSupabaseConfigured) return;
      try {
        const serialized = JSON.stringify(updated);
        const { error } = await supabase.from('settlement_entries').upsert({
          id: updated.id,
          content: serialized,
          created_at: new Date(updated.lastSeenAt).toISOString()
        });
        if (error) {
          await supabase
            .from('settlement_entries')
            .update({ content: serialized })
            .eq('id', updated.id);
        }
      } catch {}
    });

  pendingWriteChains.set(rowId, nextChain);
};

export const recordTrafficVisit = (identity?: TrafficIdentity): void => {
  const { rowId } = resolveTrafficIdentity(identity);
  try {
    const pingKey = `${SESSION_PING_PREFIX}${rowId}`;
    if (sessionStorage.getItem(pingKey) === '1') {
      return;
    }
    sessionStorage.setItem(pingKey, '1');
  } catch {}

  enqueueRecordMutation(identity, (current, now) => ({
    ...current,
    lastSeenAt: now,
    visitCount: (current.visitCount || 0) + 1
  }));
};

export const recordTrafficDocView = (
  identity: TrafficIdentity | undefined,
  doc: { id: string; title?: string; category?: string }
): void => {
  if (!doc?.id) return;
  enqueueRecordMutation(identity, (current, now) => ({
    ...current,
    lastSeenAt: now,
    visitCount: Math.max(1, current.visitCount || 1),
    viewCount: (current.viewCount || 0) + 1,
    viewedDocs: upsertDocActivity(current.viewedDocs, doc, now, MAX_DOC_HISTORY)
  }));
};

export const recordTrafficDocDownload = (
  identity: TrafficIdentity | undefined,
  doc: { id: string; title?: string; category?: string }
): void => {
  if (!doc?.id) return;
  enqueueRecordMutation(identity, (current, now) => ({
    ...current,
    lastSeenAt: now,
    visitCount: Math.max(1, current.visitCount || 1),
    downloadCount: (current.downloadCount || 0) + 1,
    downloadedDocs: upsertDocActivity(current.downloadedDocs, doc, now, MAX_DOC_HISTORY)
  }));
};

export const recordTrafficLockedAttempt = (
  identity: TrafficIdentity | undefined,
  doc: { id: string; title?: string; category?: string }
): void => {
  if (!doc?.id) return;
  enqueueRecordMutation(identity, (current, now) => ({
    ...current,
    lastSeenAt: now,
    visitCount: Math.max(1, current.visitCount || 1),
    lockedAttemptCount: (current.lockedAttemptCount || 0) + 1,
    lockedDocs: upsertDocActivity(current.lockedDocs, doc, now, MAX_LOCKED_HISTORY)
  }));
};

export const fetchAllTrafficRecords = async (): Promise<TrafficUserRecord[]> => {
  const recordsMap = new Map<string, TrafficUserRecord>();

  // Include local device records first as offline fallback
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(OWN_RECORD_CACHE_PREFIX)) {
        const raw = localStorage.getItem(k);
        if (raw) {
          const rec = normalizeTrafficRecord(JSON.parse(raw));
          if (rec) recordsMap.set(rec.id, rec);
        }
      }
    }
  } catch {}

  if (isSupabaseConfigured) {
    try {
      const PAGE_SIZE = 1000;
      let from = 0;
      const allRows: any[] = [];
      let allPagesOk = true;

      while (true) {
        const { data, error } = await supabase
          .from('settlement_entries')
          .select('*')
          .like('id', 'traffic_%')
          .order('id', { ascending: true })
          .range(from, from + PAGE_SIZE - 1);

        if (error || !Array.isArray(data)) {
          allPagesOk = false;
          break;
        }

        allRows.push(...data);
        if (data.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }

      if (allPagesOk) {
        recordsMap.clear();
        for (const row of allRows) {
          if (!row || !row.id) continue;
          let content = row.content;
          if (typeof content === 'string') {
            try {
              content = JSON.parse(content);
            } catch {
              continue;
            }
          }
          const rec = normalizeTrafficRecord(content, row.id);
          if (rec) recordsMap.set(rec.id, rec);
        }
      }
    } catch (err) {
      console.error('Fetch traffic records error:', err);
    }
  }

  return Array.from(recordsMap.values()).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
};

export const deleteTrafficRecordsByIds = async (ids: string[]): Promise<boolean> => {
  if (!Array.isArray(ids) || ids.length === 0) return true;

  ids.forEach(id => {
    memoryRecordCache.delete(id);
    cloudHydratedIds.delete(id);
    try {
      localStorage.removeItem(`${OWN_RECORD_CACHE_PREFIX}${id}`);
    } catch {}
  });

  if (!isSupabaseConfigured) return true;

  try {
    const CHUNK_SIZE = 100;
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      const chunk = ids.slice(i, i + CHUNK_SIZE);
      const { error } = await supabase
        .from('settlement_entries')
        .delete()
        .in('id', chunk);
      if (error) {
        console.error('Delete traffic records chunk error:', error);
        return false;
      }
    }
    return true;
  } catch (err) {
    console.error('Delete traffic records error:', err);
    return false;
  }
};

export const classifyTrafficUser = (
  record: TrafficUserRecord,
  options: {
    whitelistedEmails: string[];
    userSubscriptions: UserSubscriptionRecord[];
    adminEmail?: string;
  }
): TrafficUserStatus => {
  if (record.kind === 'guest') return 'guest';

  const cleanEmail = record.identifier.trim().toLowerCase();
  const cleanAdmin = (options.adminEmail || '').trim().toLowerCase();
  if (cleanAdmin && cleanEmail === cleanAdmin) {
    return 'admin';
  }

  const isWhitelisted = options.whitelistedEmails.some(e => e.trim().toLowerCase() === cleanEmail);
  if (isWhitelisted) return 'whitelisted';

  const activeSub = getActiveSubscriptionForEmail(cleanEmail, options.userSubscriptions);
  if (activeSub && isSubscriptionActive(activeSub)) {
    return 'paid';
  }

  const hasAnySub = options.userSubscriptions.some(s => (s.email || '').trim().toLowerCase() === cleanEmail);
  if (hasAnySub) return 'expired';

  return 'free';
};

export const getAdminTrafficLastSeenAt = (): number => {
  try {
    const raw = localStorage.getItem(ADMIN_TRAFFIC_LAST_SEEN_KEY);
    return raw ? Math.max(0, Number(raw) || 0) : 0;
  } catch {
    return 0;
  }
};

export const markAdminTrafficSeenNow = (): number => {
  const now = Date.now();
  try {
    localStorage.setItem(ADMIN_TRAFFIC_LAST_SEEN_KEY, String(now));
  } catch {}
  return now;
};
