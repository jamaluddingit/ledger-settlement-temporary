import { supabase } from '../lib/supabase';

export type SubscriptionPlanId = '1m' | '3m' | '6m' | '1y';

export interface SubscriptionPlan {
  id: SubscriptionPlanId;
  name: string;
  durationLabel: string;
  durationDays: number;
  price: number;
  downloadLimit: number | null;
  downloadLabel: string;
  badge?: string;
  description: string;
}

export const DEFAULT_BKASH_NUMBER = '01789-539494';

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: '1m',
    name: '১ মাস',
    durationLabel: '৩০ দিন',
    durationDays: 30,
    price: 150,
    downloadLimit: 5,
    downloadLabel: '৫টি ডাউনলোড',
    description: 'সব সার্কুলার অনলাইনে দেখা + সর্বোচ্চ ৫টি ডাউনলোড'
  },
  {
    id: '3m',
    name: '৩ মাস',
    durationLabel: '৯০ দিন',
    durationDays: 90,
    price: 300,
    downloadLimit: 20,
    downloadLabel: '২০টি ডাউনলোড',
    description: 'সব সার্কুলার অনলাইনে দেখা + সর্বোচ্চ ২০টি ডাউনলোড'
  },
  {
    id: '6m',
    name: '৬ মাস',
    durationLabel: '১৮০ দিন',
    durationDays: 180,
    price: 500,
    downloadLimit: 60,
    downloadLabel: '৬০টি ডাউনলোড',
    badge: 'জনপ্রিয়',
    description: 'সব দেখা + ৬০টি ডাউনলোড ও দ্রুত আপডেট সুবিধা'
  },
  {
    id: '1y',
    name: '১ বছর',
    durationLabel: '৩৬৫ দিন',
    durationDays: 365,
    price: 1000,
    downloadLimit: null,
    downloadLabel: 'আনলিমিটেড ডাউনলোড',
    badge: 'সেরা সাশ্রয়',
    description: 'সব দেখা, আনলিমিটেড ডাউনলোড ও সারা বছর নতুন সার্কুলার'
  }
];

export interface BkashPaymentRequest {
  id: string;
  email: string;
  planId: SubscriptionPlanId;
  planName: string;
  amount: number;
  durationDays: number;
  senderPhone: string;
  trxId: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedAt?: string;
  rejectionReason?: string;
}

export interface UserSubscriptionRecord {
  email: string;
  planId: SubscriptionPlanId | string;
  planName: string;
  amount: number;
  trxId: string;
  senderPhone?: string;
  startsAt: string;
  expiresAt: string;
  approvedAt: string;
  status: 'active' | 'revoked';
  downloadLimit?: number | null;
  downloadsUsed?: number;
}

const REQUESTS_STORAGE_KEY = 'audit_doc_bkash_payment_requests_v1';
const SUBSCRIPTIONS_STORAGE_KEY = 'audit_doc_user_subscriptions_v1';
const BKASH_NUMBER_STORAGE_KEY = 'audit_doc_payment_number';

const SUPABASE_REQUESTS_ID = 'doc_bkash_payment_requests';
const SUPABASE_SUBSCRIPTIONS_ID = 'doc_user_subscriptions';
const SUPABASE_BKASH_NUM_ID = 'doc_bkash_payment_number';
const DOCUMENT_LOCK_STORAGE_KEY = 'audit_doc_lock_enabled';
const DOCUMENT_LOCK_MODE_STORAGE_KEY = 'audit_doc_lock_mode';
const SUPABASE_DOC_LOCK_ID = 'doc_lock_settings';
export const DEFAULT_DOCUMENT_LOCK_ENABLED = false;
export type DocumentLockMode = 'hybrid' | 'free_subscribe' | 'paid_bkash';
export const DEFAULT_DOCUMENT_LOCK_MODE: DocumentLockMode = 'hybrid';

export interface DocumentLockSettings {
  enabled: boolean;
  lockMode: DocumentLockMode;
  updatedAt?: string;
}

export interface FreeSubscriberRecord {
  email: string;
  subscribedAt: string;
  lastSeenAt: string;
  bookmarks: string[];
}

const FREE_SUBSCRIBERS_STORAGE_KEY = 'audit_doc_free_subscribers_v1';
const SUPABASE_FREE_SUBSCRIBERS_ID = 'doc_free_subscribers';

export interface AdSenseSettings {
  enabled: boolean;
  clientId: string;
  slotFeedId?: string;
  slotDetailId?: string;
  updatedAt?: string;
}

const ADSENSE_SETTINGS_STORAGE_KEY = 'audit_doc_adsense_settings_v1';
const SUPABASE_ADSENSE_SETTINGS_ID = 'doc_adsense_settings';
export const DEFAULT_ADSENSE_SETTINGS: AdSenseSettings = {
  enabled: false,
  clientId: '',
  slotFeedId: '',
  slotDetailId: ''
};

const VAULT_BULK_DELETE_STORAGE_KEY = 'audit_vault_bulk_delete_enabled';
const SUPABASE_VAULT_BULK_DELETE_ID = 'doc_bulk_delete_settings';
export const DEFAULT_VAULT_BULK_DELETE_ENABLED = false;

export const normalizeDocumentLockMode = (raw: unknown): DocumentLockMode => {
  if (raw === 'hybrid' || raw === 'free_subscribe' || raw === 'paid_bkash') {
    return raw;
  }
  return DEFAULT_DOCUMENT_LOCK_MODE;
};

export const normalizePhone = (raw: string): string => {
  const bengaliDigits = '০১২৩৪৫৬৭৮৯';
  const converted = raw.replace(/[০-৯]/g, d => String(bengaliDigits.indexOf(d)));
  return converted.replace(/[^\d]/g, '');
};

export const isValidBdPhone = (raw: string): boolean => {
  const digits = normalizePhone(raw);
  return /^01[3-9]\d{8}$/.test(digits);
};

export const normalizeTrxId = (raw: string): string => {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
};

const readEntryFromSupabase = async <T,>(id: string): Promise<T | null> => {
  try {
    const { data, error } = await supabase
      .from('settlement_entries')
      .select('content')
      .eq('id', id)
      .maybeSingle();

    if (!error && data && data.content !== undefined && data.content !== null) {
      if (typeof data.content === 'string') {
        try {
          return JSON.parse(data.content) as T;
        } catch {
          return null;
        }
      }
      return data.content as T;
    }
  } catch {}
  return null;
};

const writeEntryToSupabase = async (id: string, value: unknown): Promise<boolean> => {
  try {
    const serialized = JSON.stringify(value);
    const { error } = await supabase.from('settlement_entries').upsert({
      id,
      content: serialized,
      created_at: new Date().toISOString()
    });
    if (error) {
      const { error: updateErr } = await supabase
        .from('settlement_entries')
        .update({ content: serialized })
        .eq('id', id);
      if (updateErr) {
        console.error(`Supabase sync error (${id}):`, updateErr);
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
};

export const getLocalPaymentRequests = (): BkashPaymentRequest[] => {
  try {
    const saved = localStorage.getItem(REQUESTS_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
};

export const getLocalUserSubscriptions = (): UserSubscriptionRecord[] => {
  try {
    const saved = localStorage.getItem(SUBSCRIPTIONS_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
};

export const fetchPaymentRequests = async (): Promise<BkashPaymentRequest[]> => {
  const remote = await readEntryFromSupabase<BkashPaymentRequest[]>(SUPABASE_REQUESTS_ID);
  if (Array.isArray(remote)) {
    try {
      localStorage.setItem(REQUESTS_STORAGE_KEY, JSON.stringify(remote));
    } catch {}
    return remote;
  }
  return getLocalPaymentRequests();
};

export const savePaymentRequests = async (list: BkashPaymentRequest[]): Promise<boolean> => {
  try {
    localStorage.setItem(REQUESTS_STORAGE_KEY, JSON.stringify(list));
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent('payment-requests-updated', { detail: list }));
  } catch {}
  return await writeEntryToSupabase(SUPABASE_REQUESTS_ID, list);
};

export const fetchUserSubscriptions = async (): Promise<UserSubscriptionRecord[]> => {
  const remote = await readEntryFromSupabase<UserSubscriptionRecord[]>(SUPABASE_SUBSCRIPTIONS_ID);
  if (Array.isArray(remote)) {
    try {
      localStorage.setItem(SUBSCRIPTIONS_STORAGE_KEY, JSON.stringify(remote));
    } catch {}
    return remote;
  }
  return getLocalUserSubscriptions();
};

export const saveUserSubscriptions = async (list: UserSubscriptionRecord[]): Promise<boolean> => {
  try {
    localStorage.setItem(SUBSCRIPTIONS_STORAGE_KEY, JSON.stringify(list));
  } catch {}
  return await writeEntryToSupabase(SUPABASE_SUBSCRIPTIONS_ID, list);
};

export const fetchBkashNumber = async (): Promise<string> => {
  const remote = await readEntryFromSupabase<{ number?: string } | string>(SUPABASE_BKASH_NUM_ID);
  if (remote) {
    const num = typeof remote === 'string' ? remote.trim() : (remote.number || '').trim();
    if (num) {
      try {
        localStorage.setItem(BKASH_NUMBER_STORAGE_KEY, num);
      } catch {}
      return num;
    }
  }
  return localStorage.getItem(BKASH_NUMBER_STORAGE_KEY) || DEFAULT_BKASH_NUMBER;
};

export const saveBkashNumber = async (num: string): Promise<boolean> => {
  const trimmed = num.trim();
  if (!trimmed) return false;
  try {
    localStorage.setItem(BKASH_NUMBER_STORAGE_KEY, trimmed);
  } catch {}
  return await writeEntryToSupabase(SUPABASE_BKASH_NUM_ID, { number: trimmed });
};

export const getLocalDocumentLockEnabled = (): boolean => {
  try {
    const saved = localStorage.getItem(DOCUMENT_LOCK_STORAGE_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {}
  return DEFAULT_DOCUMENT_LOCK_ENABLED;
};

export const getLocalDocumentLockMode = (): DocumentLockMode => {
  try {
    return normalizeDocumentLockMode(localStorage.getItem(DOCUMENT_LOCK_MODE_STORAGE_KEY));
  } catch {}
  return DEFAULT_DOCUMENT_LOCK_MODE;
};

export const getLocalDocumentLockSettings = (): DocumentLockSettings => ({
  enabled: getLocalDocumentLockEnabled(),
  lockMode: getLocalDocumentLockMode()
});

export const fetchDocumentLockSettings = async (): Promise<DocumentLockSettings> => {
  const remote = await readEntryFromSupabase<{ enabled?: boolean; lockMode?: DocumentLockMode; updatedAt?: string } | boolean>(
    SUPABASE_DOC_LOCK_ID
  );
  if (remote !== null && remote !== undefined) {
    const resolvedEnabled =
      typeof remote === 'boolean'
        ? remote
        : typeof remote === 'object' && typeof remote.enabled === 'boolean'
        ? remote.enabled
        : DEFAULT_DOCUMENT_LOCK_ENABLED;
    const resolvedMode =
      typeof remote === 'object' && remote !== null
        ? normalizeDocumentLockMode(remote.lockMode)
        : getLocalDocumentLockMode();
    try {
      localStorage.setItem(DOCUMENT_LOCK_STORAGE_KEY, resolvedEnabled ? 'true' : 'false');
      localStorage.setItem(DOCUMENT_LOCK_MODE_STORAGE_KEY, resolvedMode);
    } catch {}
    return {
      enabled: resolvedEnabled,
      lockMode: resolvedMode,
      updatedAt: typeof remote === 'object' && remote !== null ? remote.updatedAt : undefined
    };
  }
  return getLocalDocumentLockSettings();
};

export const fetchDocumentLockStatus = async (): Promise<boolean> => {
  const settings = await fetchDocumentLockSettings();
  return settings.enabled;
};

export const saveDocumentLockSettings = async (
  partial: { enabled?: boolean; lockMode?: DocumentLockMode }
): Promise<boolean> => {
  const current = getLocalDocumentLockSettings();
  const nextEnabled =
    typeof partial.enabled === 'boolean' ? partial.enabled : current.enabled;
  const nextMode =
    partial.lockMode !== undefined
      ? normalizeDocumentLockMode(partial.lockMode)
      : current.lockMode;
  const updatedAt = new Date().toISOString();

  try {
    localStorage.setItem(DOCUMENT_LOCK_STORAGE_KEY, nextEnabled ? 'true' : 'false');
    localStorage.setItem(DOCUMENT_LOCK_MODE_STORAGE_KEY, nextMode);
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent('document-lock-settings-updated', { detail: nextEnabled }));
    window.dispatchEvent(
      new CustomEvent('document-lock-mode-updated', {
        detail: { enabled: nextEnabled, lockMode: nextMode, updatedAt }
      })
    );
  } catch {}

  return await writeEntryToSupabase(SUPABASE_DOC_LOCK_ID, {
    enabled: nextEnabled,
    lockMode: nextMode,
    updatedAt
  });
};

export const saveDocumentLockStatus = async (enabled: boolean): Promise<boolean> => {
  return await saveDocumentLockSettings({ enabled: Boolean(enabled) });
};

export const getLocalFreeSubscribers = (): FreeSubscriberRecord[] => {
  try {
    const saved = localStorage.getItem(FREE_SUBSCRIBERS_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item: any) => item && typeof item.email === 'string' && item.email.trim()
        );
      }
    }
  } catch {}
  return [];
};

export const fetchFreeSubscribers = async (): Promise<FreeSubscriberRecord[]> => {
  const remote = await readEntryFromSupabase<FreeSubscriberRecord[]>(SUPABASE_FREE_SUBSCRIBERS_ID);
  if (Array.isArray(remote)) {
    const clean = remote
      .filter((item: any) => item && typeof item.email === 'string' && item.email.trim())
      .map(item => ({
        email: item.email.trim().toLowerCase(),
        subscribedAt: item.subscribedAt || new Date().toISOString(),
        lastSeenAt: item.lastSeenAt || item.subscribedAt || new Date().toISOString(),
        bookmarks: Array.isArray(item.bookmarks) ? Array.from(new Set(item.bookmarks.map(String))) : []
      }));
    try {
      localStorage.setItem(FREE_SUBSCRIBERS_STORAGE_KEY, JSON.stringify(clean));
    } catch {}
    return clean;
  }
  return getLocalFreeSubscribers();
};

export const saveFreeSubscribers = async (list: FreeSubscriberRecord[]): Promise<boolean> => {
  try {
    localStorage.setItem(FREE_SUBSCRIBERS_STORAGE_KEY, JSON.stringify(list));
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent('free-subscribers-updated', { detail: list }));
  } catch {}
  return await writeEntryToSupabase(SUPABASE_FREE_SUBSCRIBERS_ID, list);
};

export const registerOrTouchFreeSubscriber = async (
  email: string,
  currentList?: FreeSubscriberRecord[]
): Promise<FreeSubscriberRecord[]> => {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return currentList || getLocalFreeSubscribers();

  const baseList =
    Array.isArray(currentList) && currentList.length > 0
      ? currentList
      : await fetchFreeSubscribers().catch(() => getLocalFreeSubscribers());

  const now = new Date().toISOString();
  const idx = baseList.findIndex(r => r.email.trim().toLowerCase() === cleanEmail);
  let nextList: FreeSubscriberRecord[];
  if (idx >= 0) {
    const existing = baseList[idx];
    nextList = [...baseList];
    nextList[idx] = {
      ...existing,
      email: cleanEmail,
      lastSeenAt: now,
      bookmarks: Array.isArray(existing.bookmarks) ? existing.bookmarks : []
    };
  } else {
    nextList = [
      {
        email: cleanEmail,
        subscribedAt: now,
        lastSeenAt: now,
        bookmarks: []
      },
      ...baseList
    ];
  }
  await saveFreeSubscribers(nextList);
  return nextList;
};

export const toggleSubscriberBookmark = async (
  email: string,
  docId: string,
  currentList?: FreeSubscriberRecord[]
): Promise<FreeSubscriberRecord[]> => {
  const cleanEmail = email.trim().toLowerCase();
  const cleanDocId = String(docId || '').trim();
  if (!cleanEmail || !cleanDocId) return currentList || getLocalFreeSubscribers();

  const baseList =
    Array.isArray(currentList) && currentList.length > 0
      ? currentList
      : await fetchFreeSubscribers().catch(() => getLocalFreeSubscribers());

  const now = new Date().toISOString();
  const idx = baseList.findIndex(r => r.email.trim().toLowerCase() === cleanEmail);
  let nextList: FreeSubscriberRecord[];
  if (idx >= 0) {
    const existing = baseList[idx];
    const prevBookmarks = Array.isArray(existing.bookmarks) ? existing.bookmarks : [];
    const hasIt = prevBookmarks.includes(cleanDocId);
    const nextBookmarks = hasIt
      ? prevBookmarks.filter(id => id !== cleanDocId)
      : [cleanDocId, ...prevBookmarks];
    nextList = [...baseList];
    nextList[idx] = {
      ...existing,
      email: cleanEmail,
      lastSeenAt: now,
      bookmarks: nextBookmarks
    };
  } else {
    nextList = [
      {
        email: cleanEmail,
        subscribedAt: now,
        lastSeenAt: now,
        bookmarks: [cleanDocId]
      },
      ...baseList
    ];
  }
  await saveFreeSubscribers(nextList);
  return nextList;
};

export const isEmailFreeSubscribed = (
  email: string,
  list: FreeSubscriberRecord[]
): boolean => {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return false;
  return list.some(r => r.email.trim().toLowerCase() === cleanEmail);
};

export const getBookmarksForEmail = (
  email: string,
  list: FreeSubscriberRecord[]
): string[] => {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return [];
  const rec = list.find(r => r.email.trim().toLowerCase() === cleanEmail);
  return Array.isArray(rec?.bookmarks) ? rec!.bookmarks : [];
};

export const getLocalAdSenseSettings = (): AdSenseSettings => {
  try {
    const saved = localStorage.getItem(ADSENSE_SETTINGS_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        return {
          enabled: Boolean(parsed.enabled),
          clientId: String(parsed.clientId || '').trim(),
          slotFeedId: String(parsed.slotFeedId || '').trim(),
          slotDetailId: String(parsed.slotDetailId || '').trim(),
          updatedAt: parsed.updatedAt
        };
      }
    }
  } catch {}
  return { ...DEFAULT_ADSENSE_SETTINGS };
};

export const fetchAdSenseSettings = async (): Promise<AdSenseSettings> => {
  const remote = await readEntryFromSupabase<AdSenseSettings>(SUPABASE_ADSENSE_SETTINGS_ID);
  if (remote && typeof remote === 'object') {
    const resolved: AdSenseSettings = {
      enabled: Boolean(remote.enabled),
      clientId: String(remote.clientId || '').trim(),
      slotFeedId: String(remote.slotFeedId || '').trim(),
      slotDetailId: String(remote.slotDetailId || '').trim(),
      updatedAt: remote.updatedAt
    };
    try {
      localStorage.setItem(ADSENSE_SETTINGS_STORAGE_KEY, JSON.stringify(resolved));
    } catch {}
    return resolved;
  }
  return getLocalAdSenseSettings();
};

export const saveAdSenseSettings = async (settings: AdSenseSettings): Promise<boolean> => {
  const resolved: AdSenseSettings = {
    enabled: Boolean(settings.enabled),
    clientId: String(settings.clientId || '').trim(),
    slotFeedId: String(settings.slotFeedId || '').trim(),
    slotDetailId: String(settings.slotDetailId || '').trim(),
    updatedAt: new Date().toISOString()
  };
  try {
    localStorage.setItem(ADSENSE_SETTINGS_STORAGE_KEY, JSON.stringify(resolved));
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent('adsense-settings-updated', { detail: resolved }));
  } catch {}
  return await writeEntryToSupabase(SUPABASE_ADSENSE_SETTINGS_ID, resolved);
};

export const getLocalVaultBulkDeleteEnabled = (): boolean => {
  try {
    const saved = localStorage.getItem(VAULT_BULK_DELETE_STORAGE_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {}
  return DEFAULT_VAULT_BULK_DELETE_ENABLED;
};

export const fetchVaultBulkDeleteStatus = async (): Promise<boolean> => {
  const remote = await readEntryFromSupabase<{ enabled?: boolean } | boolean>(SUPABASE_VAULT_BULK_DELETE_ID);
  if (remote !== null && remote !== undefined) {
    const resolved =
      typeof remote === 'boolean'
        ? remote
        : typeof remote === 'object' && typeof remote.enabled === 'boolean'
        ? remote.enabled
        : DEFAULT_VAULT_BULK_DELETE_ENABLED;
    try {
      localStorage.setItem(VAULT_BULK_DELETE_STORAGE_KEY, resolved ? 'true' : 'false');
    } catch {}
    return resolved;
  }
  return getLocalVaultBulkDeleteEnabled();
};

export const saveVaultBulkDeleteStatus = async (enabled: boolean): Promise<boolean> => {
  const resolved = Boolean(enabled);
  try {
    localStorage.setItem(VAULT_BULK_DELETE_STORAGE_KEY, resolved ? 'true' : 'false');
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent('vault-bulk-delete-settings-updated', { detail: resolved }));
  } catch {}
  return await writeEntryToSupabase(SUPABASE_VAULT_BULK_DELETE_ID, {
    enabled: resolved,
    updatedAt: new Date().toISOString()
  });
};

export const isSubscriptionActive = (sub?: UserSubscriptionRecord | null): boolean => {
  if (!sub || sub.status !== 'active') return false;
  if (sub.expiresAt === 'lifetime') return true;
  const expMs = new Date(sub.expiresAt).getTime();
  return !isNaN(expMs) && expMs > Date.now();
};

export const getActiveSubscriptionForEmail = (
  email: string,
  subscriptions: UserSubscriptionRecord[]
): UserSubscriptionRecord | null => {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return null;
  const found = subscriptions.find(s => s.email.trim().toLowerCase() === cleanEmail);
  return isSubscriptionActive(found) ? found! : null;
};

export const getSubscriptionForEmail = (
  email: string,
  subscriptions: UserSubscriptionRecord[]
): UserSubscriptionRecord | null => {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return null;
  return subscriptions.find(s => s.email.trim().toLowerCase() === cleanEmail) || null;
};

export const getDaysRemaining = (expiresAt?: string): number | null => {
  if (!expiresAt || expiresAt === 'lifetime') return null;
  const diff = new Date(expiresAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
};

export const getEffectiveDownloadLimit = (sub?: UserSubscriptionRecord | null): number | null => {
  if (!sub) return null;
  if (sub.downloadLimit === null) return null;
  if (typeof sub.downloadLimit === 'number' && !isNaN(sub.downloadLimit)) {
    return Math.max(0, sub.downloadLimit);
  }
  const matchedPlan = SUBSCRIPTION_PLANS.find(p => p.id === sub.planId);
  return matchedPlan ? matchedPlan.downloadLimit : null;
};

export const getRemainingDownloads = (sub?: UserSubscriptionRecord | null): number | null => {
  const limit = getEffectiveDownloadLimit(sub);
  if (limit === null) return null;
  const used = Math.max(0, Number(sub?.downloadsUsed || 0));
  return Math.max(0, limit - used);
};

export const incrementSubscriptionDownloadCount = async (
  email: string,
  subscriptions: UserSubscriptionRecord[]
): Promise<UserSubscriptionRecord[]> => {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return subscriptions;

  const updated = subscriptions.map(sub => {
    if (sub.email.trim().toLowerCase() !== cleanEmail) return sub;
    return {
      ...sub,
      downloadsUsed: Math.max(0, Number(sub.downloadsUsed || 0)) + 1
    };
  });

  await saveUserSubscriptions(updated);
  return updated;
};

export const submitBkashPaymentRequest = async (params: {
  email: string;
  planId: SubscriptionPlanId;
  senderPhone: string;
  trxId: string;
}): Promise<{ ok: boolean; message: string; requests?: BkashPaymentRequest[]; request?: BkashPaymentRequest }> => {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail) {
    return { ok: false, message: 'অনুগ্রহ করে প্রথমে Google দিয়ে সাইন-ইন করুন।' };
  }

  const plan = SUBSCRIPTION_PLANS.find(p => p.id === params.planId);
  if (!plan) {
    return { ok: false, message: 'অনুগ্রহ করে একটি সঠিক সাবস্ক্রিপশন প্যাকেজ নির্বাচন করুন।' };
  }

  const cleanPhone = normalizePhone(params.senderPhone);
  if (!isValidBdPhone(cleanPhone)) {
    return { ok: false, message: 'অনুগ্রহ করে সঠিক ১১ ডিজিটের বিকাশ মোবাইল নম্বর লিখুন (যেমন: 017XXXXXXXX)।' };
  }

  const cleanTrxId = normalizeTrxId(params.trxId);
  if (cleanTrxId.length < 6 || !/^[A-Z0-9]+$/.test(cleanTrxId)) {
    return { ok: false, message: 'অনুগ্রহ করে সঠিক বিকাশ Transaction ID (TrxID) লিখুন।' };
  }

  const latestRequests = await fetchPaymentRequests();

  const duplicateTrx = latestRequests.find(
    r => normalizeTrxId(r.trxId) === cleanTrxId && r.status !== 'rejected'
  );
  if (duplicateTrx) {
    return {
      ok: false,
      message: `এই Transaction ID (${cleanTrxId}) ইতিমধ্যেই ব্যবহার করা হয়েছে! অনুগ্রহ করে আপনার সঠিক TrxID দিন।`
    };
  }

  const existingPending = latestRequests.find(
    r => r.email.trim().toLowerCase() === cleanEmail && r.status === 'pending'
  );
  if (existingPending) {
    return {
      ok: false,
      message: `আপনার একটি পেমেন্ট রিকোয়েস্ট (TrxID: ${existingPending.trxId}) ইতিমধ্যেই যাচাইয়ের অপেক্ষায় রয়েছে।`
    };
  }

  const newReq: BkashPaymentRequest = {
    id: `pay_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    email: cleanEmail,
    planId: plan.id,
    planName: plan.name,
    amount: plan.price,
    durationDays: plan.durationDays,
    senderPhone: cleanPhone,
    trxId: cleanTrxId,
    status: 'pending',
    submittedAt: new Date().toISOString()
  };

  const updated = [newReq, ...latestRequests];
  const saved = await savePaymentRequests(updated);
  if (!saved) {
    return {
      ok: false,
      message: 'ডাটাবেজে রিকোয়েস্ট সংরক্ষণ করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'
    };
  }

  return {
    ok: true,
    message: 'আপনার বিকাশ পেমেন্ট তথ্য সফলভাবে জমা হয়েছে! এডমিন যাচাই করে অনুমোদন দেওয়ার সাথে সাথেই সব নথি আনলক হয়ে যাবে।',
    requests: updated,
    request: newReq
  };
};
