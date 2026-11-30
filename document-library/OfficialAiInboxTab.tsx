import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Building,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  Edit2,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Hash,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  XCircle
} from 'lucide-react';
import { getAuthHeaders, isSupabaseConfigured, supabase } from '../lib/supabase';
import { toBengaliDigits } from '../utils/numberUtils';
import { PreparedUploadPart } from './browserFileOptimizer';
import {
  ALL_OFFICIAL_INSTITUTIONS,
  INSTITUTION_BY_KEY,
  MINISTRY_BY_KEY,
  OFFICIAL_MINISTRIES,
  OfficialFilterKey,
  OfficialSourceGroup,
  inferFilterKeyFromHostname
} from '../api/agent/_officialCatalog';

export type { OfficialSourceGroup, OfficialFilterKey };

export interface OfficialInboxItem {
  id: string;
  title: string;
  category: string;
  authority: string;
  memoNo: string;
  docDate: string;
  description: string;
  sourcePdfUrl: string;
  sourcePageUrl: string;
  sourceDomain: string;
  sourceGroup: OfficialSourceGroup;
  sourceKey?: OfficialFilterKey;
  docLanguage?: 'bn' | 'en' | 'unknown';
  tags?: string;
  collectedAt: string;
  uploadedByRole: 'ai_collector';
  status: 'inbox';
  duplicateWarning?: {
    matchedTitle: string;
    reason?: string;
    checkedAt: string;
  } | null;
}

export interface MatchedExistingRef {
  id: string;
  title: string;
  memoNo?: string;
  docDate?: string;
  category?: string;
  authority?: string;
  archiveId?: string;
  sourcePdfUrl?: string;
  location: 'vault' | 'pending' | 'inbox';
}

export interface AlreadyKnownMatchItem {
  scannedTitle: string;
  scannedPdfUrl: string;
  scannedPageUrl?: string;
  scannedDomain: string;
  scannedAuthority: string;
  scannedDateHint?: string;
  scannedMemoHint?: string;
  matchReason: 'url' | 'title';
  matchedDoc: MatchedExistingRef;
}

export interface AiInboxQueueEntry {
  itemId: string;
  item: OfficialInboxItem;
  forceIgnoreDup: boolean;
  status: 'queued' | 'processing' | 'done' | 'duplicate' | 'error';
  stepText?: string;
  error?: string;
  duplicateTitle?: string;
  addedAt: number;
}

interface OfficialAiInboxTabProps {
  items: OfficialInboxItem[];
  onItemsChange: (nextItems: OfficialInboxItem[]) => void;
  vaultDocuments: any[];
  pendingDocs: any[];
  checkIsDuplicate: (candidate: any, vaultDocs: any[], pendingList: any[], excludeId?: string) => any;
  inboxQueue: AiInboxQueueEntry[];
  isQueueRunning: boolean;
  queueBanner?: { type: 'success' | 'warning' | 'error'; text: string } | null;
  onDismissQueueBanner?: () => void;
  onQueueApproveItems: (entries: Array<{ item: OfficialInboxItem; forceIgnoreDup?: boolean }>) => void;
  onRemoveFromQueue: (itemId: string) => void;
  onStopQueue: () => void;
  preparedPartsCacheRef?: React.MutableRefObject<
    Map<
      string,
      {
        parts: PreparedUploadPart[];
        fileName: string;
        fileHash: string;
        visualHash: string;
        pageVisualHashes: string[];
        pageCount?: number;
      }
    >
  >;
  onCompareItem?: (payload: {
    item: OfficialInboxItem;
    previousDoc: any | null;
    currentFileUrl: string;
    currentMimeType: string;
    reason: string;
  }) => void;
}

const isSafeExternalUrl = (raw: string): boolean => {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
};

const toEnDigitsStr = (val: string): string =>
  val.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));

export const formatEnDayMonthYear = (raw?: string | null, timeZone?: string): string => {
  if (!raw) return '';
  const trimmed = toEnDigitsStr(String(raw).trim());
  if (!trimmed) return '';

  const isoDateOnly = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoDateOnly) {
    return `${isoDateOnly[3].padStart(2, '0')}-${isoDateOnly[2].padStart(2, '0')}-${isoDateOnly[1]}`;
  }

  const dmyMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[1].padStart(2, '0')}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[3]}`;
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timeZone || 'Asia/Dhaka',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
      }).formatToParts(parsed);
      const day = parts.find((p) => p.type === 'day')?.value;
      const month = parts.find((p) => p.type === 'month')?.value;
      const year = parts.find((p) => p.type === 'year')?.value;
      if (day && month && year) {
        return `${day}-${month}-${year}`;
      }
    } catch {}
  }

  const embeddedIso = trimmed.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (embeddedIso) {
    return `${embeddedIso[3]}-${embeddedIso[2]}-${embeddedIso[1]}`;
  }

  return trimmed;
};

export const formatEnDhakaArrivalDateTime = (raw?: string | null): string => {
  if (!raw) return '';
  const parsed = new Date(String(raw).trim());
  if (Number.isNaN(parsed.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).formatToParts(parsed);
    const day = parts.find((p) => p.type === 'day')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const year = parts.find((p) => p.type === 'year')?.value;
    const hour = parts.find((p) => p.type === 'hour')?.value;
    const minute = parts.find((p) => p.type === 'minute')?.value;
    const dayPeriod = parts.find((p) => p.type === 'dayPeriod')?.value?.toUpperCase();
    if (day && month && year && hour && minute && dayPeriod) {
      return `${day}-${month}-${year} : ${hour}:${minute} ${dayPeriod}`;
    }
  } catch {}
  return formatEnDayMonthYear(raw, 'Asia/Dhaka');
};

const getYesterdayDhakaYmd = (): string => {
  try {
    const todayDhaka = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
    const [y, m, d] = todayDhaka.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() - 1);
    return dt.toISOString().slice(0, 10);
  } catch {
    return new Date(Date.now() - 86400 * 1000).toISOString().slice(0, 10);
  }
};

const sourceGroupLabel = (group: OfficialSourceGroup): string => {
  if (group === 'bangladesh_bank') return 'বাংলাদেশ ব্যাংক';
  if (group === 'bjmc') return 'বিজেএমসি';
  return 'মন্ত্রণালয় / গেজেট';
};

type MinistryFilterOption = string;
type InstitutionFilterOption = string;

const normalizeLegacySourceKey = (key?: string): OfficialFilterKey | null => {
  if (!key) return null;
  if (key === 'mof') return 'mof_hq';
  if (key === 'mopa') return 'mopa_hq';
  if (key === 'cabinet') return 'cabinet_hq';
  return key;
};

const inferFilterKeyFromItem = (it: OfficialInboxItem): OfficialFilterKey | null => {
  const explicit = normalizeLegacySourceKey(it.sourceKey);
  if (explicit && INSTITUTION_BY_KEY[explicit]) return explicit;

  const domainKey = inferFilterKeyFromHostname(it.sourceDomain || '');
  if (domainKey && INSTITUTION_BY_KEY[domainKey]) return domainKey;

  for (const urlCandidate of [it.sourcePdfUrl, it.sourcePageUrl]) {
    if (!urlCandidate) continue;
    try {
      const host = new URL(urlCandidate).hostname;
      const fromUrl = inferFilterKeyFromHostname(host);
      if (fromUrl && INSTITUTION_BY_KEY[fromUrl]) return fromUrl;
    } catch {}
  }

  const cleanAuth = (it.authority || '').trim();
  if (cleanAuth) {
    const authMatch = ALL_OFFICIAL_INSTITUTIONS.find(
      (inst) => inst.label === cleanAuth || inst.ministryLabel === cleanAuth
    );
    if (authMatch) return authMatch.key;
  }

  if (explicit && MINISTRY_BY_KEY[explicit]?.institutions?.[0]) {
    return MINISTRY_BY_KEY[explicit].institutions[0].key;
  }

  return explicit || null;
};

const cleanLegacyDisplayTitle = (text: string): string =>
  (text || '')
    .replace(/\bnot\s+available\s+bangla\b/gi, ' ')
    .replace(/\bbangla\s+not\s+available\b/gi, ' ')
    .replace(/\bnot\s+available\s+english\b/gi, ' ')
    .replace(/\benglish\s+not\s+available\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

interface DropdownOptionItem {
  value: string;
  label: string;
}

interface DownwardFilterDropdownProps {
  id: string;
  ariaLabel: string;
  value: string;
  options: DropdownOptionItem[];
  onChange: (value: string) => void;
}

const DownwardFilterDropdown: React.FC<DownwardFilterDropdownProps> = ({
  id,
  ariaLabel,
  value,
  options,
  onChange
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({ top: 0, left: 0, width: 280, maxHeight: 288 });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const selectedItemRef = useRef<HTMLButtonElement | null>(null);

  const selectedOption = options.find((opt) => opt.value === value) || options[0];

  const updatePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const desiredWidth = Math.min(Math.max(rect.width, 310), viewportW - 24);
    const clampedLeft = Math.max(12, Math.min(rect.left, viewportW - desiredWidth - 12));
    const spaceBelow = viewportH - rect.bottom - 16;
    const maxHeight = Math.max(160, Math.min(300, spaceBelow));
    setMenuPos({
      top: rect.bottom + 6,
      left: clampedLeft,
      width: desiredWidth,
      maxHeight
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();
    const raf = requestAnimationFrame(() => {
      selectedItemRef.current?.scrollIntoView({ block: 'nearest' });
    });

    const handleOutsideMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setIsOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handleOutsideMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', handleOutsideMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen]);

  return (
    <div className="relative group">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
        className="w-full h-[38px] pl-3 pr-8 rounded-xl bg-slate-800/95 hover:bg-slate-800 border border-slate-600/80 hover:border-blue-400/70 focus:border-blue-400 focus:ring-2 focus:ring-blue-500/30 text-xs font-bold text-slate-100 shadow-inner outline-none transition-all cursor-pointer flex items-center text-left"
      >
        <span className="truncate block w-full">{selectedOption?.label || ''}</span>
      </button>
      <ChevronDown
        size={14}
        className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 group-hover:text-slate-200 transition-transform duration-150 ${
          isOpen ? 'rotate-180 text-blue-300' : ''
        }`}
      />
      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              width: `${menuPos.width}px`,
              maxHeight: `${menuPos.maxHeight}px`
            }}
            className="z-[9999] overflow-y-auto rounded-xl bg-slate-900 border border-slate-600/90 shadow-2xl py-1.5 divide-y divide-slate-800/40"
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  ref={isSelected ? selectedItemRef : undefined}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.value);
                    setIsOpen(false);
                  }}
                  className={`w-full px-3 py-2 text-left text-xs font-bold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-200 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <span className="leading-snug">{opt.label}</span>
                  {isSelected && <Check size={13} className="shrink-0 text-white" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
};

export const OfficialAiInboxTab: React.FC<OfficialAiInboxTabProps> = ({
  items,
  onItemsChange,
  vaultDocuments,
  pendingDocs,
  checkIsDuplicate,
  inboxQueue,
  isQueueRunning,
  queueBanner,
  onDismissQueueBanner,
  onQueueApproveItems,
  onRemoveFromQueue,
  onStopQueue,
  preparedPartsCacheRef: sharedPreparedPartsCacheRef,
  onCompareItem
}) => {
  const [selectedMinistry, setSelectedMinistry] = useState<MinistryFilterOption>('fid');
  const [selectedInstitution, setSelectedInstitution] = useState<InstitutionFilterOption>('bangladesh_bank');
  const [selectedLangMode, setSelectedLangMode] = useState<'bn_only' | 'all'>('all');
  const [selectedTargetDate, setSelectedTargetDate] = useState<string>(() => getYesterdayDhakaYmd());
  const [isCollecting, setIsCollecting] = useState(false);
  const [collectNotice, setCollectNotice] = useState<string | null>(null);
  const [collectNoticeType, setCollectNoticeType] = useState<'success' | 'warning'>('success');
  const [alreadyKnownMatches, setAlreadyKnownMatches] = useState<AlreadyKnownMatchItem[]>([]);
  const [showAlreadyKnownList, setShowAlreadyKnownList] = useState<boolean>(true);
  const [compareKnownLoadingKey, setCompareKnownLoadingKey] = useState<string | null>(null);
  const [collectError, setCollectError] = useState<string | null>(null);
  const [dismissingItemId, setDismissingItemId] = useState<string | null>(null);
  const [compareLoadingId, setCompareLoadingId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<OfficialInboxItem>>({});
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [showAllWaitingOverride, setShowAllWaitingOverride] = useState<boolean>(false);
  const [isBulkDismissingHidden, setIsBulkDismissingHidden] = useState<boolean>(false);
  const localPreparedPartsCacheRef = useRef<
    Map<
      string,
      {
        parts: PreparedUploadPart[];
        fileName: string;
        fileHash: string;
        visualHash: string;
        pageVisualHashes: string[];
        pageCount?: number;
      }
    >
  >(new Map());
  const preparedPartsCacheRef = sharedPreparedPartsCacheRef || localPreparedPartsCacheRef;

  const queueEntryByItemId = new Map<string, AiInboxQueueEntry>();
  const queuedOrderByItemId = new Map<string, number>();
  let queuedRank = 0;
  for (const entry of inboxQueue) {
    queueEntryByItemId.set(entry.itemId, entry);
    if (entry.status === 'queued') {
      queuedRank += 1;
      queuedOrderByItemId.set(entry.itemId, queuedRank);
    }
  }
  const activeQueueCount = inboxQueue.filter(
    (q) => q.status === 'queued' || q.status === 'processing'
  ).length;

  const availableInstitutions =
    MINISTRY_BY_KEY[selectedMinistry]?.institutions || OFFICIAL_MINISTRIES[0]?.institutions || [];

  const handleMinistryChange = (nextMinistry: MinistryFilterOption) => {
    setSelectedMinistry(nextMinistry);
    const nextList = MINISTRY_BY_KEY[nextMinistry]?.institutions || [];
    if (nextList.length > 0 && !nextList.some((inst) => inst.key === selectedInstitution)) {
      setSelectedInstitution(nextList[0].key);
    }
    setShowAllWaitingOverride(false);
    setCollectNotice(null);
    setCollectError(null);
    setAlreadyKnownMatches([]);
  };

  const resolvedInstitutionKey: OfficialFilterKey =
    availableInstitutions.some((inst) => inst.key === selectedInstitution)
      ? selectedInstitution
      : availableInstitutions[0]?.key || 'bangladesh_bank';

  const activeFilterKeys: OfficialFilterKey[] = [resolvedInstitutionKey];

  const resolvedSourceGroup: OfficialSourceGroup =
    resolvedInstitutionKey === 'bangladesh_bank'
      ? 'bangladesh_bank'
      : resolvedInstitutionKey === 'bjmc'
      ? 'bjmc'
      : 'ministry';

  const resolvedSourceKey: OfficialFilterKey = resolvedInstitutionKey;

  const visibleItems = showAllWaitingOverride
    ? items
    : items.filter((it) => {
        const itemKey = inferFilterKeyFromItem(it);
        let matchesSource = false;
        if (itemKey) {
          matchesSource = itemKey === resolvedInstitutionKey;
        } else {
          matchesSource =
            (resolvedInstitutionKey === 'bangladesh_bank' && it.sourceGroup === 'bangladesh_bank') ||
            (resolvedInstitutionKey === 'bjmc' && it.sourceGroup === 'bjmc') ||
            (resolvedInstitutionKey !== 'bangladesh_bank' &&
              resolvedInstitutionKey !== 'bjmc' &&
              it.sourceGroup === 'ministry');
        }
        const matchesLang = selectedLangMode === 'all' || it.docLanguage !== 'en';
        return matchesSource && matchesLang;
      });

  const waitingGroups = React.useMemo(() => {
    if (visibleItems.length > 0 || items.length === 0) return [];
    const map = new Map<
      string,
      {
        institutionKey: string;
        ministryKey: string;
        label: string;
        count: number;
        hasOnlyEnglish: boolean;
      }
    >();
    for (const it of items) {
      const itemKey = inferFilterKeyFromItem(it) || '';
      const instDef = itemKey ? INSTITUTION_BY_KEY[itemKey] : undefined;
      const groupKey = instDef?.key || itemKey || it.authority || it.sourceGroup || 'other';
      const label =
        instDef?.label ||
        it.authority ||
        sourceGroupLabel(it.sourceGroup);
      const prev = map.get(groupKey);
      const isEn = it.docLanguage === 'en';
      if (prev) {
        prev.count += 1;
        prev.hasOnlyEnglish = prev.hasOnlyEnglish && isEn;
      } else {
        map.set(groupKey, {
          institutionKey: instDef?.key || '',
          ministryKey: instDef?.ministryKey || '',
          label,
          count: 1,
          hasOnlyEnglish: isEn
        });
      }
    }
    return Array.from(map.values());
  }, [items, visibleItems.length]);

  useEffect(() => {
    setSelectedItemIds((prev) => {
      if (prev.length === 0) return prev;
      const existingIds = new Set(items.map((it) => it.id));
      const next = prev.filter((id) => {
        if (!existingIds.has(id)) return false;
        const st = inboxQueue.find((q) => q.itemId === id)?.status;
        return st !== 'queued' && st !== 'processing';
      });
      return next.length === prev.length ? prev : next;
    });
  }, [items, inboxQueue]);

  const selectableVisibleItems = visibleItems.filter((it) => {
    const st = queueEntryByItemId.get(it.id)?.status;
    return st !== 'queued' && st !== 'processing';
  });
  const selectedIdSet = new Set(selectedItemIds);
  const selectedVisibleItems = selectableVisibleItems.filter((it) => selectedIdSet.has(it.id));
  const allSelectableSelected =
    selectableVisibleItems.length > 0 &&
    selectableVisibleItems.every((it) => selectedIdSet.has(it.id));

  const handleToggleSelectItem = (itemId: string) => {
    setSelectedItemIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  };

  const handleToggleSelectAllVisible = () => {
    if (selectableVisibleItems.length === 0) return;
    if (allSelectableSelected) {
      const visibleSelectableSet = new Set(selectableVisibleItems.map((it) => it.id));
      setSelectedItemIds((prev) => prev.filter((id) => !visibleSelectableSet.has(id)));
    } else {
      const merged = new Set(selectedItemIds);
      selectableVisibleItems.forEach((it) => merged.add(it.id));
      setSelectedItemIds(Array.from(merged));
    }
  };

  const handleApproveSelectedBulk = () => {
    if (selectedVisibleItems.length === 0) return;
    onQueueApproveItems(
      selectedVisibleItems.map((it) => ({
        item: it,
        forceIgnoreDup: false
      }))
    );
    const queuedSet = new Set(selectedVisibleItems.map((it) => it.id));
    setSelectedItemIds((prev) => prev.filter((id) => !queuedSet.has(id)));
  };

  const handleRunCollector = async () => {
    if (isCollecting) return;
    setIsCollecting(true);
    setCollectError(null);
    setAlreadyKnownMatches([]);
    setShowAlreadyKnownList(true);
    const targetDateDisplay = selectedTargetDate ? formatEnDayMonthYear(selectedTargetDate) : '';
    setCollectNoticeType('success');
    setCollectNotice(
      selectedLangMode === 'bn_only'
        ? `${targetDateDisplay ? `${targetDateDisplay} তারিখের ` : ''}বাংলা সার্কুলার ও গেজেট সরকারি পোর্টাল থেকে স্ক্যান করা হচ্ছে...`
        : `${targetDateDisplay ? `${targetDateDisplay} তারিখের ` : ''}সরকারি পোর্টাল (বাংলা ও ইংরেজি অফিসিয়াল) স্ক্যান করা হচ্ছে...`
    );

    let totalCollected = 0;
    const maxBatches = resolvedSourceGroup === 'bangladesh_bank' ? 3 : 2;
    let lastMessage = '';
    let hadZeroWarning = false;
    const collectedKnownMap = new Map<string, AlreadyKnownMatchItem>();

    const vaultPool: any[] =
      Array.isArray(vaultDocuments) && vaultDocuments.length > 0
        ? vaultDocuments
        : (() => {
            try {
              return JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]');
            } catch {
              return [];
            }
          })();
    const pendingPool: any[] = Array.isArray(pendingDocs) ? pendingDocs : [];

    const enrichMatchedRecord = (m: AlreadyKnownMatchItem): AlreadyKnownMatchItem => {
      const targetId = String(m.matchedDoc?.id || '').trim();
      const targetTitleLower = String(m.matchedDoc?.title || m.scannedTitle || '').trim().toLowerCase();
      const targetPdfLower = String(m.matchedDoc?.sourcePdfUrl || m.scannedPdfUrl || '').trim().toLowerCase();

      const findInList = (list: any[]) =>
        list.find((d) => {
          if (!d) return false;
          if (targetId && String(d.id || '') === targetId) return true;
          if (targetPdfLower && String(d.sourcePdfUrl || '').trim().toLowerCase() === targetPdfLower) return true;
          if (targetTitleLower && String(d.title || '').trim().toLowerCase() === targetTitleLower) return true;
          return false;
        });

      const vaultHit = findInList(vaultPool);
      const pendingHit = !vaultHit ? findInList(pendingPool) : null;
      const inboxHit = !vaultHit && !pendingHit ? findInList(items) : null;
      const richDoc = vaultHit || pendingHit || inboxHit;
      if (!richDoc) return m;

      return {
        ...m,
        matchedDoc: {
          id: String(richDoc.id || m.matchedDoc?.id || ''),
          title: String(richDoc.title || m.matchedDoc?.title || ''),
          memoNo: richDoc.memoNo ? String(richDoc.memoNo) : m.matchedDoc?.memoNo || '',
          docDate: richDoc.docDate ? String(richDoc.docDate) : m.matchedDoc?.docDate || '',
          category: richDoc.category ? String(richDoc.category) : m.matchedDoc?.category || '',
          authority: richDoc.authority ? String(richDoc.authority) : m.matchedDoc?.authority || '',
          archiveId: richDoc.archiveId ? String(richDoc.archiveId) : m.matchedDoc?.archiveId || '',
          sourcePdfUrl: richDoc.sourcePdfUrl
            ? String(richDoc.sourcePdfUrl)
            : richDoc.fileUrl
            ? String(richDoc.fileUrl)
            : m.matchedDoc?.sourcePdfUrl || '',
          location: vaultHit ? 'vault' : pendingHit ? 'pending' : inboxHit ? 'inbox' : m.matchedDoc.location
        }
      };
    };

    try {
      for (let batch = 1; batch <= maxBatches; batch++) {
        const resp = await fetch('/api/agent/collect-official', {
          method: 'POST',
          headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            sourceGroup: resolvedSourceGroup,
            sourceKey: resolvedSourceKey,
            sourceKeys: activeFilterKeys,
            languageMode: selectedLangMode,
            targetDate: selectedTargetDate || undefined,
            maxItems: resolvedSourceKey === 'bangladesh_bank' ? 20 : 12,
            batchOffset: batch - 1
          })
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.success) {
          if (totalCollected > 0) {
            break;
          }
          throw new Error(data?.error || `সংগ্রহ করতে সমস্যা হয়েছে (HTTP ${resp.status})`);
        }

        const batchCollected = Number(data.collectedCount || 0);
        totalCollected += batchCollected;
        lastMessage = data.message || '';
        if (Array.isArray(data.alreadyKnownMatches)) {
          for (const rawMatch of data.alreadyKnownMatches as AlreadyKnownMatchItem[]) {
            if (!rawMatch || !rawMatch.scannedPdfUrl) continue;
            const key = rawMatch.scannedPdfUrl.trim().toLowerCase();
            if (!collectedKnownMap.has(key)) {
              collectedKnownMap.set(key, enrichMatchedRecord(rawMatch));
            }
          }
        }
        if (
          batchCollected === 0 &&
          (Number(data.englishOnlySkippedCount || 0) > 0 ||
            (Number(data.portalFailedCount || 0) >= Number(data.scannedSourcesCount || 1) &&
              Number(data.alreadyKnownCount || 0) === 0))
        ) {
          hadZeroWarning = true;
        }

        if (Array.isArray(data.items)) {
          onItemsChange(data.items);
        }

        if (!data.hasMore || batchCollected === 0 || batch === maxBatches) {
          break;
        }

        setCollectNotice(
          `ধাপ ${toBengaliDigits(batch)} সম্পন্ন: ইতিমধ্যে ${toBengaliDigits(totalCollected)}টি নতুন নথি যুক্ত হয়েছে, পরবর্তী নথিগুলো আনা হচ্ছে...`
        );
      }

      const finalKnownMatches = Array.from(collectedKnownMap.values());
      setAlreadyKnownMatches(finalKnownMatches);

      if (totalCollected > 0) {
        setCollectNoticeType('success');
        setCollectNotice(
          `স্ক্যান সম্পন্ন: ${targetDateDisplay ? `${targetDateDisplay} তারিখে প্রকাশিত ` : ''}মোট ${toBengaliDigits(totalCollected)}টি নতুন সরকারি সার্কুলার/গেজেট পাওয়া গেছে এবং ইনবক্সে রাখা হয়েছে (Archive.org-এ এখনো আপলোড হয়নি)।`
        );
      } else {
        setCollectNoticeType(hadZeroWarning ? 'warning' : 'success');
        setCollectNotice(
          lastMessage ||
            'নতুন কোনো অসংরক্ষিত সরকারি সার্কুলার পাওয়া যায়নি (সব সাম্প্রতিক নথি ইতিমধ্যেই ভল্ট বা ইনবক্সে রয়েছে)।'
        );
      }
    } catch (err: any) {
      setCollectNotice(null);
      setAlreadyKnownMatches([]);
      setCollectError(err?.message || 'সরকারি পোর্টাল থেকে সার্কুলার সংগ্রহ করা যায়নি।');
    } finally {
      setIsCollecting(false);
    }
  };

  const removeItemFromStore = async (itemId: string, itemSnapshot?: OfficialInboxItem) => {
    preparedPartsCacheRef.current.delete(itemId);
    const matchedSnapshot = itemSnapshot || items.find((it) => it.id === itemId);
    const next = items.filter((it) => it.id !== itemId);
    onItemsChange(next);
    try {
      localStorage.setItem('official_ai_inbox_items', JSON.stringify(next));
    } catch {}

    try {
      const qs = new URLSearchParams({ id: itemId, reason: 'dismissed' });
      if (matchedSnapshot?.sourcePdfUrl) qs.set('sourcePdfUrl', matchedSnapshot.sourcePdfUrl);
      if (matchedSnapshot?.title) qs.set('title', matchedSnapshot.title);
      if (matchedSnapshot?.memoNo) qs.set('memoNo', matchedSnapshot.memoNo);
      if (matchedSnapshot?.docDate) qs.set('docDate', matchedSnapshot.docDate);
      await fetch(`/api/agent/collect-official?${qs.toString()}`, {
        method: 'DELETE',
        headers: await getAuthHeaders()
      });
    } catch {}

    if (isSupabaseConfigured) {
      try {
        await supabase.from('settlement_entries').delete().eq('id', itemId);
      } catch {}
    }
  };

  const handleDismissItem = async (item: OfficialInboxItem) => {
    const qSt = queueEntryByItemId.get(item.id)?.status;
    if (dismissingItemId === item.id || qSt === 'queued' || qSt === 'processing') return;
    setDismissingItemId(item.id);
    setCollectError(null);
    try {
      await removeItemFromStore(item.id, item);
      setSelectedItemIds((prev) => prev.filter((id) => id !== item.id));
      setCollectNotice(`"${item.title}" বাতিল করা হয়েছে (Archive.org-এ কোনো জায়গা নষ্ট হয়নি)।`);
    } finally {
      setDismissingItemId(null);
    }
  };

  const handleDismissHiddenWaitingItems = async () => {
    if (isBulkDismissingHidden || items.length === 0) return;
    const targets = items.filter((it) => {
      const qSt = queueEntryByItemId.get(it.id)?.status;
      return qSt !== 'queued' && qSt !== 'processing';
    });
    if (targets.length === 0) return;
    setIsBulkDismissingHidden(true);
    setCollectError(null);
    try {
      for (const it of targets) {
        preparedPartsCacheRef.current.delete(it.id);
        try {
          const qs = new URLSearchParams({ id: it.id, reason: 'dismissed' });
          if (it.sourcePdfUrl) qs.set('sourcePdfUrl', it.sourcePdfUrl);
          if (it.title) qs.set('title', it.title);
          if (it.memoNo) qs.set('memoNo', it.memoNo);
          if (it.docDate) qs.set('docDate', it.docDate);
          await fetch(`/api/agent/collect-official?${qs.toString()}`, {
            method: 'DELETE',
            headers: await getAuthHeaders()
          });
        } catch {}
        if (isSupabaseConfigured) {
          try {
            await supabase.from('settlement_entries').delete().eq('id', it.id);
          } catch {}
        }
      }
      const removedIds = new Set(targets.map((t) => t.id));
      const remaining = items.filter((it) => !removedIds.has(it.id));
      onItemsChange(remaining);
      try {
        localStorage.setItem('official_ai_inbox_items', JSON.stringify(remaining));
      } catch {}
      setSelectedItemIds((prev) => prev.filter((id) => !removedIds.has(id)));
      setShowAllWaitingOverride(false);
      setCollectNoticeType('success');
      setCollectNotice(
        `অন্যান্য প্রতিষ্ঠানের পুরোনো ${toBengaliDigits(targets.length)}টি নথি স্থায়ীভাবে বাতিল করা হয়েছে — এগুলো আর ইনবক্সে ফিরে আসবে না।`
      );
    } finally {
      setIsBulkDismissingHidden(false);
    }
  };

  const persistInboxItemUpdate = async (updatedItem: OfficialInboxItem) => {
    const next = items.map((it) => (it.id === updatedItem.id ? updatedItem : it));
    onItemsChange(next);
    try {
      localStorage.setItem('official_ai_inbox_items', JSON.stringify(next));
    } catch {}
    if (isSupabaseConfigured) {
      try {
        const serialized = JSON.stringify(updatedItem);
        const { error: updErr } = await supabase
          .from('settlement_entries')
          .update({ content: serialized })
          .eq('id', updatedItem.id);
        if (updErr) {
          await supabase.from('settlement_entries').upsert({
            id: updatedItem.id,
            content: serialized,
            created_at: updatedItem.collectedAt || new Date().toISOString()
          });
        }
      } catch {}
    }
  };

  const handleSaveInlineEdit = (itemId: string) => {
    const existing = items.find((it) => it.id === itemId);
    if (!existing) return;
    const updatedItem: OfficialInboxItem = {
      ...existing,
      title: (editDraft.title ?? existing.title).trim() || existing.title,
      category: editDraft.category || existing.category,
      authority: (editDraft.authority ?? existing.authority).trim() || existing.authority,
      memoNo: (editDraft.memoNo ?? existing.memoNo).trim(),
      docDate: editDraft.docDate ?? existing.docDate,
      description: (editDraft.description ?? existing.description).trim()
    };
    void persistInboxItemUpdate(updatedItem);
    setEditingItemId(null);
    setEditDraft({});
  };

  const resolveBestComparisonDoc = (
    item: OfficialInboxItem,
    vaultList: any[]
  ): { doc: any | null; reason: string } => {
    const combinedPool = [
      ...pendingDocs.map((d) => ({ ...d, location: 'pending' })),
      ...vaultList.map((d) => ({ ...d, location: 'vault' }))
    ];

    if (item.duplicateWarning?.matchedTitle) {
      const exactTitle = item.duplicateWarning.matchedTitle.trim().toLowerCase();
      const matched = combinedPool.find(
        (d) => String(d?.title || '').trim().toLowerCase() === exactTitle
      );
      return {
        doc: matched || {
          id: '__dup_inbox_match__',
          title: item.duplicateWarning.matchedTitle,
          category: item.category || 'সার্কুলার',
          location: 'vault'
        },
        reason:
          item.duplicateWarning.reason ||
          `ডুপ্লিকেট শনাক্ত হয়েছে: "${item.duplicateWarning.matchedTitle}" নথির সাথে মিল পাওয়া গেছে।`
      };
    }

    const quickDup = checkIsDuplicate(
      { title: item.title, memoNo: item.memoNo, docDate: item.docDate },
      vaultList,
      pendingDocs
    );
    if (quickDup?.isDuplicate && quickDup.matchedDoc) {
      return {
        doc: { ...quickDup.matchedDoc, location: quickDup.location || 'vault' },
        reason: quickDup.reason || 'পূর্ববর্তী নথির সাথে মিল পাওয়া গেছে — পাশাপাশি যাচাই করুন।'
      };
    }

    if (combinedPool.length === 0) {
      return {
        doc: null,
        reason: 'মূল ভল্ট বা অপেক্ষমাণ তালিকায় তুলনা করার মতো কোনো পূর্ববর্তী নথি এখনো সংরক্ষিত নেই।'
      };
    }

    const tokenize = (str: string) =>
      cleanLegacyDisplayTitle(str)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2);

    const itemTokens = new Set(tokenize(`${item.title} ${item.tags || ''} ${item.authority}`));
    let bestDoc = combinedPool[0];
    let bestScore = -1;

    for (const cand of combinedPool) {
      let score = 0;
      const candTokens = tokenize(`${cand.title || ''} ${cand.tags || ''} ${cand.authority || ''}`);
      candTokens.forEach((t) => {
        if (itemTokens.has(t)) score += 3;
      });
      if (cand.authority && item.authority && String(cand.authority).includes(item.authority.slice(0, 8))) {
        score += 2;
      }
      if (cand.category && item.category && cand.category === item.category) {
        score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestDoc = cand;
      }
    }

    return {
      doc: bestDoc,
      reason:
        bestScore > 2
          ? 'সম্ভাব্য সম্পর্কিত নথি বামে নির্বাচন করা হয়েছে। প্রয়োজনে বাম দিকের ড্রপডাউন থেকে ভল্টের যেকোনো নথি পরিবর্তন করে মেলাতে পারবেন।'
          : 'বামে ভল্টের নথি এবং ডানে নতুন সংগৃহীত সরকারি PDF পাশাপাশি প্রদর্শিত হচ্ছে (বামের তালিকা থেকে অন্য নথি বেছে নেওয়া যাবে)।'
    };
  };

  const handleCompareInboxItem = async (item: OfficialInboxItem) => {
    if (!onCompareItem || compareLoadingId) return;
    setCompareLoadingId(item.id);
    setCollectError(null);

    try {
      const vaultList =
        Array.isArray(vaultDocuments) && vaultDocuments.length > 0
          ? vaultDocuments
          : JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]');
      const { doc: previousDoc, reason } = resolveBestComparisonDoc(item, vaultList);

      let currentFileUrl = '';
      let currentMimeType = 'application/pdf';

      const cached = preparedPartsCacheRef.current.get(item.id);
      if (cached && cached.parts[0]?.dataUrl) {
        const res = await fetch(cached.parts[0].dataUrl);
        const blob = await res.blob();
        currentMimeType = cached.parts[0].mimeType || blob.type || 'application/pdf';
        currentFileUrl = URL.createObjectURL(blob);
      } else {
        const pdfResp = await fetch(
          `/api/agent/fetch-official-pdf?url=${encodeURIComponent(item.sourcePdfUrl)}`,
          { headers: await getAuthHeaders() }
        );
        if (!pdfResp.ok) {
          const errJson = await pdfResp.json().catch(() => ({}));
          throw new Error(errJson?.error || `তুলনার জন্য PDF লোড করা যায়নি (HTTP ${pdfResp.status})`);
        }
        const rawBlob = await pdfResp.blob();
        currentMimeType = rawBlob.type && rawBlob.type !== 'application/octet-stream' ? rawBlob.type : 'application/pdf';
        const typedBlob = new Blob([rawBlob], { type: currentMimeType });
        currentFileUrl = URL.createObjectURL(typedBlob);
      }

      onCompareItem({
        item,
        previousDoc,
        currentFileUrl,
        currentMimeType,
        reason
      });
    } catch (err: any) {
      setCollectError(err?.message || 'পাশাপাশি তুলনার জন্য ডকুমেন্টটি লোড করা যায়নি।');
    } finally {
      setCompareLoadingId(null);
    }
  };

  const handleCompareAlreadyKnown = async (match: AlreadyKnownMatchItem, rowKey: string) => {
    if (!onCompareItem || compareKnownLoadingKey || compareLoadingId) return;
    if (!isSafeExternalUrl(match.scannedPdfUrl)) return;
    setCompareKnownLoadingKey(rowKey);
    setCollectError(null);

    try {
      const vaultList =
        Array.isArray(vaultDocuments) && vaultDocuments.length > 0
          ? vaultDocuments
          : JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]');
      const combinedPool = [
        ...vaultList.map((d: any) => ({ ...d, location: 'vault' })),
        ...(Array.isArray(pendingDocs) ? pendingDocs.map((d: any) => ({ ...d, location: 'pending' })) : [])
      ];

      const matchedId = String(match.matchedDoc?.id || '').trim();
      const matchedTitleLower = String(match.matchedDoc?.title || '').trim().toLowerCase();
      const previousDoc =
        combinedPool.find((d) => matchedId && String(d?.id || '') === matchedId) ||
        combinedPool.find((d) => matchedTitleLower && String(d?.title || '').trim().toLowerCase() === matchedTitleLower) || {
          id: matchedId || rowKey,
          title: match.matchedDoc?.title || match.scannedTitle,
          memoNo: match.matchedDoc?.memoNo || '',
          docDate: match.matchedDoc?.docDate || '',
          category: match.matchedDoc?.category || 'সার্কুলার',
          authority: match.matchedDoc?.authority || match.scannedAuthority,
          archiveId: match.matchedDoc?.archiveId || '',
          sourcePdfUrl: match.matchedDoc?.sourcePdfUrl || '',
          location: match.matchedDoc?.location || 'vault'
        };

      const pdfResp = await fetch(
        `/api/agent/fetch-official-pdf?url=${encodeURIComponent(match.scannedPdfUrl)}`,
        { headers: await getAuthHeaders() }
      );
      if (!pdfResp.ok) {
        const errJson = await pdfResp.json().catch(() => ({}));
        throw new Error(errJson?.error || `তুলনার জন্য PDF লোড করা যায়নি (HTTP ${pdfResp.status})`);
      }
      const rawBlob = await pdfResp.blob();
      const currentMimeType =
        rawBlob.type && rawBlob.type !== 'application/octet-stream' ? rawBlob.type : 'application/pdf';
      const typedBlob = new Blob([rawBlob], { type: currentMimeType });
      const currentFileUrl = URL.createObjectURL(typedBlob);

      const syntheticItem: OfficialInboxItem = {
        id: `known_preview_${Date.now()}`,
        title: cleanLegacyDisplayTitle(match.scannedTitle) || match.scannedDomain,
        category: match.matchedDoc?.category || 'সার্কুলার',
        authority: match.scannedAuthority || match.matchedDoc?.authority || '',
        memoNo: match.scannedMemoHint || match.matchedDoc?.memoNo || '',
        docDate: match.scannedDateHint || match.matchedDoc?.docDate || '',
        description: `পোর্টাল (${match.scannedDomain}) থেকে পাওয়া নথি।`,
        sourcePdfUrl: match.scannedPdfUrl,
        sourcePageUrl: match.scannedPageUrl || match.scannedPdfUrl,
        sourceDomain: match.scannedDomain,
        sourceGroup: resolvedSourceGroup,
        sourceKey: resolvedSourceKey,
        collectedAt: new Date().toISOString(),
        uploadedByRole: 'ai_collector',
        status: 'inbox'
      };

      const locationLabel =
        match.matchedDoc?.location === 'pending'
          ? 'অপেক্ষমাণ তালিকা'
          : match.matchedDoc?.location === 'inbox'
          ? 'এআই ইনবক্স'
          : 'মূল ভল্ট';
      const matchReasonText =
        match.matchReason === 'url' ? 'একই অফিসিয়াল PDF লিংক (URL)' : 'একই শিরোনাম';

      onCompareItem({
        item: syntheticItem,
        previousDoc,
        currentFileUrl,
        currentMimeType,
        reason: `${locationLabel}-এর সাথে মিল পাওয়া গেছে (${matchReasonText})। বামে সংরক্ষিত নথি ও ডানে পোর্টালের নথি পাশাপাশি মিলিয়ে দেখুন।`
      });
    } catch (err: any) {
      setCollectError(err?.message || 'পাশাপাশি তুলনার জন্য পোর্টালের ডকুমেন্টটি লোড করা যায়নি।');
    } finally {
      setCompareKnownLoadingKey(null);
    }
  };

  const handleQueueSingleApprove = (item: OfficialInboxItem, forceIgnoreDup = false) => {
    const qSt = queueEntryByItemId.get(item.id)?.status;
    if (qSt === 'queued' || qSt === 'processing') return;
    setCollectError(null);
    setCollectNotice(null);
    setSelectedItemIds((prev) => prev.filter((id) => id !== item.id));
    onQueueApproveItems([{ item, forceIgnoreDup }]);
  };

  return (
    <div className="space-y-4">
      {/* Guardrail Info Header */}
      <div className="p-4 bg-slate-900 text-white rounded-2xl border border-slate-700 space-y-3">
        <div className="space-y-1">
          <h4 className="text-sm font-black flex items-center gap-2">
            <Sparkles size={16} className="text-amber-300" />
            অফিসিয়াল সরকারি এআই ইনবক্স (স্টেজিং কিউ)
          </h4>
          <p className="text-xs text-slate-300 leading-relaxed">
            সকল মন্ত্রণালয় (<span className="font-mono text-emerald-300">*.gov.bd</span>), বাংলাদেশ ব্যাংক (<span className="font-mono text-emerald-300">bb.org.bd</span>) ও বিজেএমসি (<span className="font-mono text-emerald-300">bjmc.gov.bd</span>) থেকে সংগৃহীত নতুন নথি এখানে জমা থাকে। <strong className="text-white">অনুমোদনের আগে Archive.org-এ আপলোড হয় না।</strong>
          </p>
        </div>

        {/* Premium Structured Dropdown Filters + Search Button + Security Icon */}
        <div className="flex flex-wrap items-end gap-2.5 pt-3 border-t border-slate-800/90">
          {/* 1. Ministry Dropdown */}
          <div className="flex flex-col gap-1 min-w-[200px] sm:w-[250px] flex-1 sm:flex-initial">
            <label
              htmlFor="ai-inbox-ministry-select"
              className="text-[10px] font-bold tracking-wide text-slate-400 pl-0.5 whitespace-nowrap"
            >
              মন্ত্রণালয় ও বিভাগ
            </label>
            <DownwardFilterDropdown
              id="ai-inbox-ministry-select"
              ariaLabel="মন্ত্রণালয় বা বিভাগ নির্বাচন করুন"
              value={selectedMinistry}
              onChange={(val) => handleMinistryChange(val as MinistryFilterOption)}
              options={OFFICIAL_MINISTRIES.map((ministry) => ({
                value: ministry.key,
                label: ministry.label
              }))}
            />
          </div>

          {/* 2. Institution Dropdown */}
          <div className="flex flex-col gap-1 min-w-[190px] sm:w-[230px] flex-1 sm:flex-initial">
            <label
              htmlFor="ai-inbox-institution-select"
              className="text-[10px] font-bold tracking-wide text-slate-400 pl-0.5 whitespace-nowrap"
            >
              প্রতিষ্ঠান ও সংস্থা
            </label>
            <DownwardFilterDropdown
              id="ai-inbox-institution-select"
              ariaLabel="প্রতিষ্ঠান বা সংস্থা নির্বাচন করুন"
              value={resolvedInstitutionKey}
              onChange={(val) => {
                setSelectedInstitution(val as InstitutionFilterOption);
                setShowAllWaitingOverride(false);
                setCollectNotice(null);
                setCollectError(null);
                setAlreadyKnownMatches([]);
              }}
              options={availableInstitutions.map((inst) => ({
                value: inst.key,
                label: inst.label
              }))}
            />
          </div>

          {/* 3. Language Dropdown */}
          <div className="flex flex-col gap-1 min-w-[170px] flex-1 sm:flex-initial">
            <label
              htmlFor="ai-inbox-lang-select"
              className="text-[10px] font-bold tracking-wide text-slate-400 pl-0.5 whitespace-nowrap"
            >
              নথির ভাষা
            </label>
            <div className="relative group">
              <select
                id="ai-inbox-lang-select"
                aria-label="নথির ভাষা নির্বাচন করুন"
                value={selectedLangMode}
                onChange={(e) => {
                  setSelectedLangMode(e.target.value as 'bn_only' | 'all');
                  setCollectNotice(null);
                  setCollectError(null);
                  setAlreadyKnownMatches([]);
                }}
                className="w-full h-[38px] appearance-none pl-3 pr-8 rounded-xl bg-slate-800/95 hover:bg-slate-800 border border-emerald-700/70 hover:border-emerald-500/80 focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/30 text-xs font-bold text-emerald-300 shadow-inner outline-none transition-all cursor-pointer"
              >
                <option value="bn_only" className="bg-slate-900 text-emerald-300">শুধু বাংলা নথি</option>
                <option value="all" className="bg-slate-900 text-slate-100">সব ভাষা (বাংলা শিরোনামসহ)</option>
              </select>
              <ChevronDown
                size={14}
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-emerald-400/80 group-hover:text-emerald-300 transition-colors"
              />
            </div>
          </div>

          {/* 4. Target Publish Date Picker */}
          <div className="flex flex-col gap-1 min-w-[155px] flex-1 sm:flex-initial">
            <label
              htmlFor="ai-inbox-target-date"
              className="text-[10px] font-bold tracking-wide text-slate-400 pl-0.5 whitespace-nowrap"
            >
              প্রকাশের তারিখ
            </label>
            <input
              id="ai-inbox-target-date"
              aria-label="প্রকাশের তারিখ নির্বাচন করুন"
              type="date"
              value={selectedTargetDate}
              onChange={(e) => {
                setSelectedTargetDate(e.target.value);
                setCollectNotice(null);
                setCollectError(null);
                setAlreadyKnownMatches([]);
              }}
              className="w-full h-[38px] px-3 rounded-xl bg-slate-800/95 hover:bg-slate-800 border border-slate-600/80 hover:border-blue-400/70 focus:border-blue-400 focus:ring-2 focus:ring-blue-500/30 text-xs font-bold text-slate-100 shadow-inner outline-none transition-all cursor-pointer [color-scheme:dark]"
            />
          </div>

          {/* 5. AI Search Action ("খুঁজুন") */}
          <button
            type="button"
            onClick={handleRunCollector}
            disabled={isCollecting}
            className="h-[38px] px-5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-60 text-white rounded-xl text-xs font-black flex items-center gap-2 shadow-lg shadow-emerald-950/30 border border-emerald-400/30 transition-all cursor-pointer shrink-0 whitespace-nowrap active:scale-95"
          >
            {isCollecting ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            <span>{isCollecting ? 'খুঁজছে...' : 'খুঁজুন'}</span>
          </button>

          <span
            title="Strict Allowlist + SSRF সুরক্ষিত"
            aria-label="Strict Allowlist + SSRF সুরক্ষিত"
            className="ml-auto h-[38px] flex items-center justify-center text-emerald-400 shrink-0 px-1.5"
          >
            <ShieldCheck size={18} />
          </span>
        </div>
      </div>

      {collectNotice && (
        <div
          className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 border ${
            collectNoticeType === 'warning'
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          {collectNoticeType === 'warning' ? (
            <AlertTriangle size={15} className="text-amber-600 shrink-0" />
          ) : (
            <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
          )}
          <span>{collectNotice}</span>
        </div>
      )}

      {!isCollecting && alreadyKnownMatches.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="bg-slate-50 border-b border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-black text-slate-800">
              <Database size={14} className="text-blue-600 shrink-0" />
              <span>
                পোর্টালে পাওয়া পূর্ব-সংরক্ষিত নথি ও ভল্টের মিল ({toBengaliDigits(alreadyKnownMatches.length)}টি)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAlreadyKnownList((prev) => !prev)}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700 flex items-center gap-1 cursor-pointer transition-colors"
              >
                {showAlreadyKnownList ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                <span>{showAlreadyKnownList ? 'তালিকা লুকান' : 'তালিকা দেখুন'}</span>
              </button>
              <button
                type="button"
                onClick={() => setAlreadyKnownMatches([])}
                title="তালিকা বন্ধ করুন"
                aria-label="তালিকা বন্ধ করুন"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer transition-colors"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {showAlreadyKnownList && (
            <div className="max-h-[430px] overflow-y-auto divide-y divide-slate-100">
              {alreadyKnownMatches.map((match, idx) => {
                const rowKey = `${match.scannedPdfUrl}_${idx}`;
                const hasSafeScannedPdf = isSafeExternalUrl(match.scannedPdfUrl);
                const vaultArchiveUrl = match.matchedDoc?.archiveId
                  ? `https://archive.org/details/${encodeURIComponent(match.matchedDoc.archiveId)}`
                  : match.matchedDoc?.sourcePdfUrl && isSafeExternalUrl(match.matchedDoc.sourcePdfUrl)
                  ? match.matchedDoc.sourcePdfUrl
                  : '';
                const locationBadge =
                  match.matchedDoc?.location === 'pending'
                    ? { label: 'অপেক্ষমাণ তালিকা', cls: 'bg-amber-50 text-amber-800 border-amber-200' }
                    : match.matchedDoc?.location === 'inbox'
                    ? { label: 'এআই ইনবক্স', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' }
                    : { label: 'মূল ভল্ট', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
                const matchReasonLabel =
                  match.matchReason === 'url' ? 'একই অফিসিয়াল লিংক (URL)' : 'একই শিরোনাম';

                return (
                  <div
                    key={rowKey}
                    className="grid grid-cols-1 lg:grid-cols-2 gap-3 p-3.5 hover:bg-slate-50/70 transition-colors"
                  >
                    {/* Left Column: Scanned Portal Document */}
                    <div className="space-y-1.5 lg:pr-3 lg:border-r lg:border-slate-100">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-slate-500">
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-slate-800 text-white text-[10px] font-black shrink-0">
                          {toBengaliDigits(idx + 1)}
                        </span>
                        <span className="text-blue-700 font-black">পোর্টালে পাওয়া শিরোনাম</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-slate-600">{match.scannedDomain}</span>
                        {match.scannedDateHint && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{formatEnDayMonthYear(match.scannedDateHint)}</span>
                          </>
                        )}
                      </div>
                      <p className="text-xs font-bold text-slate-900 leading-snug break-words">
                        {cleanLegacyDisplayTitle(match.scannedTitle) || match.scannedPdfUrl}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {hasSafeScannedPdf && (
                          <a
                            href={match.scannedPdfUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition-colors"
                          >
                            <FileText size={12} />
                            <span>পোর্টালের PDF দেখুন</span>
                            <ExternalLink size={10} />
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Right Column: Matched Vault / Pending / Inbox Document */}
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                        <span className={`px-2 py-0.5 rounded-md border font-black ${locationBadge.cls}`}>
                          {locationBadge.label}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 font-bold">
                          মিল: {matchReasonLabel}
                        </span>
                      </div>
                      <p className="text-xs font-black text-slate-800 leading-snug break-words">
                        {cleanLegacyDisplayTitle(match.matchedDoc?.title || '') || 'পূর্ব-সংরক্ষিত নথি'}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 font-medium">
                        {match.matchedDoc?.authority && (
                          <span className="inline-flex items-center gap-1">
                            <Building size={11} className="text-slate-400" />
                            <span>{match.matchedDoc.authority}</span>
                          </span>
                        )}
                        {match.matchedDoc?.memoNo && (
                          <span className="inline-flex items-center gap-1">
                            <Hash size={11} className="text-slate-400" />
                            <span>{match.matchedDoc.memoNo}</span>
                          </span>
                        )}
                        {match.matchedDoc?.docDate && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar size={11} className="text-slate-400" />
                            <span>{formatEnDayMonthYear(match.matchedDoc.docDate)}</span>
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {vaultArchiveUrl && (
                          <a
                            href={vaultArchiveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold transition-colors"
                          >
                            <Database size={11} />
                            <span>ভল্ট/সংরক্ষিত ফাইল</span>
                            <ExternalLink size={10} />
                          </a>
                        )}
                        {onCompareItem && hasSafeScannedPdf && (
                          <button
                            type="button"
                            onClick={() => void handleCompareAlreadyKnown(match, rowKey)}
                            disabled={
                              Boolean(compareKnownLoadingKey) || Boolean(compareLoadingId)
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-60"
                          >
                            {compareKnownLoadingKey === rowKey ? (
                              <Loader2 size={11} className="animate-spin" />
                            ) : (
                              <Eye size={11} />
                            )}
                            <span>
                              {compareKnownLoadingKey === rowKey ? 'লোড হচ্ছে...' : 'পাশাপাশি মিলিয়ে দেখুন'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {queueBanner && (
        <div
          className={`p-3 rounded-xl text-xs font-bold flex items-center justify-between gap-2 border ${
            queueBanner.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : queueBanner.type === 'warning'
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {queueBanner.type === 'error' ? (
              <AlertTriangle size={15} className="text-rose-600 shrink-0" />
            ) : queueBanner.type === 'warning' ? (
              <AlertTriangle size={15} className="text-amber-600 shrink-0" />
            ) : (
              <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
            )}
            <span>{queueBanner.text}</span>
          </div>
          {onDismissQueueBanner && (
            <button
              type="button"
              onClick={onDismissQueueBanner}
              className="p-1 rounded-lg hover:bg-black/5 cursor-pointer shrink-0"
              aria-label="বার্তা বন্ধ করুন"
            >
              <X size={13} />
            </button>
          )}
        </div>
      )}

      {collectError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-900 flex items-center gap-2">
          <AlertTriangle size={15} className="text-rose-600 shrink-0" />
          <span>{collectError}</span>
        </div>
      )}

      {visibleItems.length === 0 ? (
        items.length > 0 ? (
          <div className="text-center py-8 px-4 bg-amber-50/70 border-2 border-dashed border-amber-300/80 rounded-2xl space-y-3">
            <Building size={28} className="mx-auto text-amber-600" />
            <div className="space-y-1">
              <p className="text-sm font-black text-slate-800">
                বর্তমান ফিল্টারে ({INSTITUTION_BY_KEY[resolvedInstitutionKey]?.label || 'নির্বাচিত প্রতিষ্ঠান'}) কোনো নথি নেই — তবে অন্য প্রতিষ্ঠানে মোট {toBengaliDigits(items.length)}টি নথি জমা আছে
              </p>
              <p className="text-xs text-slate-600">
                নিচের প্রতিষ্ঠানে ক্লিক করলে জমা থাকা নথিগুলো সরাসরি দেখতে, অনুমোদন করতে বা বাতিল করতে পারবেন:
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {waitingGroups.map((grp, idx) => (
                <button
                  key={`${grp.institutionKey || grp.label}_${idx}`}
                  type="button"
                  onClick={() => {
                    if (grp.ministryKey && grp.institutionKey) {
                      setSelectedMinistry(grp.ministryKey);
                      setSelectedInstitution(grp.institutionKey);
                      setShowAllWaitingOverride(false);
                    } else {
                      setShowAllWaitingOverride(true);
                    }
                    if (grp.hasOnlyEnglish && selectedLangMode === 'bn_only') {
                      setSelectedLangMode('all');
                    }
                    setCollectNotice(null);
                    setCollectError(null);
                    setAlreadyKnownMatches([]);
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-50 border border-amber-300 hover:border-emerald-400 text-xs font-black text-slate-800 shadow-xs transition-all cursor-pointer"
                >
                  <Eye size={13} className="text-emerald-600 shrink-0" />
                  <span>{grp.label} দেখুন</span>
                  <span className="px-1.5 py-0.5 rounded-md bg-emerald-600 text-white text-[10px]">
                    {toBengaliDigits(grp.count)}টি
                  </span>
                </button>
              ))}
              <button
                type="button"
                onClick={handleDismissHiddenWaitingItems}
                disabled={isBulkDismissingHidden}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 hover:border-rose-300 text-xs font-black text-rose-700 shadow-xs transition-all cursor-pointer disabled:opacity-60"
              >
                {isBulkDismissingHidden ? (
                  <Loader2 size={13} className="animate-spin shrink-0" />
                ) : (
                  <Trash2 size={13} className="shrink-0" />
                )}
                <span>সবগুলো স্থায়ীভাবে বাতিল করুন</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="text-center py-10 px-4 bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl space-y-2">
            <Globe size={30} className="mx-auto text-slate-400" />
            <p className="text-sm font-black text-slate-700">
              ইনবক্সে বর্তমানে অনুমোদনের অপেক্ষায় কোনো সংগৃহীত সার্কুলার নেই
            </p>
            <p className="text-xs text-slate-500">
              উপরের ফিল্টার বেছে নিয়ে “খুঁজুন” বাটনে ক্লিক করলে অনুমোদিত সরকারি সাইটগুলো থেকে নতুন সার্কুলার খুঁজে আনা হবে।
            </p>
          </div>
        )
      ) : (
        <div className="space-y-3">
          {/* Bulk Selection & Multi-Approve Toolbar */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-black text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={allSelectableSelected}
                  onChange={handleToggleSelectAllVisible}
                  disabled={selectableVisibleItems.length === 0}
                  className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer disabled:opacity-50"
                />
                <span>
                  সব নির্বাচন ({toBengaliDigits(selectableVisibleItems.length)}টি)
                </span>
              </label>

              {selectedVisibleItems.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[11px] font-black">
                    {toBengaliDigits(selectedVisibleItems.length)}টি নির্বাচিত
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedItemIds([])}
                    className="text-[11px] font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer"
                  >
                    বাতিল
                  </button>
                </div>
              )}

              {(isQueueRunning || activeQueueCount > 0) && (
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-black">
                  <Loader2 size={12} className="animate-spin shrink-0" />
                  <span>
                    ব্যাকগ্রাউন্ড কিউ চালু ({toBengaliDigits(activeQueueCount)}টি প্রক্রিয়াধীন/অপেক্ষমাণ)
                  </span>
                  <button
                    type="button"
                    onClick={onStopQueue}
                    className="ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black cursor-pointer"
                    title="অপেক্ষমাণ নথিগুলো থামান"
                  >
                    <XCircle size={10} />
                    <span>থামান</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleApproveSelectedBulk}
              disabled={selectedVisibleItems.length === 0}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-black flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              <CheckCircle2 size={14} />
              <span>
                {selectedVisibleItems.length > 0
                  ? `নির্বাচিতগুলো অনুমোদন ও প্রকাশ করুন (${toBengaliDigits(selectedVisibleItems.length)}টি)`
                  : 'নির্বাচিতগুলো অনুমোদন ও প্রকাশ করুন'}
              </span>
            </button>
          </div>

          {visibleItems.map((item) => {
            const queueEntry = queueEntryByItemId.get(item.id);
            const queueStatus = queueEntry?.status;
            const isProcessingThis = queueStatus === 'processing';
            const isQueuedThis = queueStatus === 'queued';
            const isLockedThis = isProcessingThis || isQueuedThis || dismissingItemId === item.id;
            const queueOrderNum = queuedOrderByItemId.get(item.id);
            const isSelected = selectedIdSet.has(item.id);
            const isEditing = editingItemId === item.id;
            const quickDup = checkIsDuplicate(
              { title: item.title, memoNo: item.memoNo, docDate: item.docDate },
              vaultDocuments,
              pendingDocs
            );
            const confirmedDup = item.duplicateWarning;
            const effectiveDupTitle =
              confirmedDup?.matchedTitle || (quickDup?.isDuplicate ? quickDup.matchedDoc?.title : '');
            const hasSafePdf = isSafeExternalUrl(item.sourcePdfUrl);

            return (
              <div
                key={item.id}
                className={`bg-white border-2 rounded-2xl p-4 space-y-3 transition-all ${
                  isProcessingThis
                    ? 'border-blue-400 bg-blue-50/15'
                    : isQueuedThis
                    ? 'border-indigo-300 bg-indigo-50/15'
                    : isSelected
                    ? 'border-emerald-400 bg-emerald-50/15'
                    : confirmedDup || quickDup?.isDuplicate
                    ? 'border-amber-300 bg-amber-50/20'
                    : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-500 border-b border-slate-100 pb-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={isProcessingThis || isQueuedThis}
                      onChange={() => handleToggleSelectItem(item.id)}
                      aria-label={`${cleanLegacyDisplayTitle(item.title)} নির্বাচন করুন`}
                      className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer disabled:opacity-50 shrink-0"
                    />
                    <span className="text-indigo-700 font-black">{sourceGroupLabel(item.sourceGroup)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.category || 'সার্কুলার'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-600">{item.sourceDomain}</span>
                    {item.docLanguage === 'bn' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-700 font-black">বাংলা নথি</span>
                      </>
                    )}
                    {item.docLanguage === 'en' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-500">মূল নথি ইংরেজি</span>
                      </>
                    )}
                    {effectiveDupTitle && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-700 font-black flex items-center gap-1">
                          <AlertTriangle size={12} /> ডুপ্লিকেট ({effectiveDupTitle})
                        </span>
                      </>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-400">
                    সংগ্রহ: {item.collectedAt ? formatEnDayMonthYear(item.collectedAt, 'Asia/Dhaka') : ''}
                  </span>
                </div>

                {confirmedDup && (
                  <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs font-bold text-rose-900 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-start gap-2 flex-1 min-w-[220px]">
                      <AlertTriangle size={15} className="text-rose-600 shrink-0 mt-0.5" />
                      <span>
                        ডুপ্লিকেট শনাক্ত হয়েছে: এটি মূল ভল্টের &ldquo;{confirmedDup.matchedTitle}&rdquo; নথির সাথে মিলে গেছে। Archive.org-এ আপলোড বন্ধ রাখা হয়েছে।
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleQueueSingleApprove(item, true)}
                      disabled={isProcessingThis || isQueuedThis}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-[11px] font-black shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      {isQueuedThis
                        ? 'কিউতে অপেক্ষমাণ...'
                        : isProcessingThis
                        ? 'আপলোড হচ্ছে...'
                        : 'তবুও যুক্ত করুন'}
                    </button>
                  </div>
                )}

                {isEditing ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200">
                    <div className="md:col-span-2">
                      <label className="text-[10px] font-black text-slate-600 block mb-1">শিরোনাম:</label>
                      <input
                        type="text"
                        value={editDraft.title ?? item.title}
                        onChange={(e) => setEditDraft((p) => ({ ...p, title: e.target.value }))}
                        className="w-full px-3 py-1.5 border rounded-lg text-xs font-bold bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-600 block mb-1">দপ্তর / মন্ত্রণালয়:</label>
                      <input
                        type="text"
                        value={editDraft.authority ?? item.authority}
                        onChange={(e) => setEditDraft((p) => ({ ...p, authority: e.target.value }))}
                        className="w-full px-3 py-1.5 border rounded-lg text-xs font-bold bg-white"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] font-black text-slate-600 block mb-1">স্মারক নম্বর:</label>
                        <input
                          type="text"
                          value={editDraft.memoNo ?? item.memoNo}
                          onChange={(e) => setEditDraft((p) => ({ ...p, memoNo: e.target.value }))}
                          className="w-full px-3 py-1.5 border rounded-lg text-xs font-bold bg-white"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-slate-600 block mb-1">তারিখ:</label>
                        <input
                          type="date"
                          value={editDraft.docDate ?? item.docDate}
                          onChange={(e) => setEditDraft((p) => ({ ...p, docDate: e.target.value }))}
                          className="w-full px-3 py-1.5 border rounded-lg text-xs font-bold bg-white"
                        />
                      </div>
                    </div>
                    <div className="md:col-span-2 flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingItemId(null);
                          setEditDraft({});
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-200 text-slate-700 cursor-pointer"
                      >
                        বাতিল
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveInlineEdit(item.id)}
                        className="px-4 py-1.5 rounded-lg text-xs font-black bg-blue-600 text-white cursor-pointer"
                      >
                        সেভ করুন
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <h4 className="text-sm font-black text-slate-900 leading-snug">
                      {cleanLegacyDisplayTitle(item.title)}
                    </h4>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 font-medium">
                      <span className="flex items-center gap-1">
                        <Building size={12} className="text-slate-400" />
                        {item.authority}
                      </span>
                      {item.memoNo && (
                        <span className="flex items-center gap-1">
                          <Hash size={12} className="text-slate-400" />
                          {item.memoNo}
                        </span>
                      )}
                      {item.docDate && (
                        <span className="flex items-center gap-1">
                          <Calendar size={12} className="text-slate-400" />
                          {formatEnDayMonthYear(item.docDate)}
                        </span>
                      )}
                    </div>
                    {item.description && (
                      <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
                    )}
                    {item.tags && (
                      <p className="text-[11px] text-slate-500 font-medium">
                        সার্চ কীওয়ার্ড: {item.tags}
                      </p>
                    )}
                  </div>
                )}

                {isProcessingThis && (
                  <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-xs font-bold text-blue-800 flex items-center gap-2">
                    <Loader2 size={14} className="animate-spin shrink-0" />
                    <span>{queueEntry?.stepText || 'Archive.org-এ নিরাপদ আপলোড ও মূল ভল্টে প্রকাশ হচ্ছে...'}</span>
                  </div>
                )}

                {isQueuedThis && (
                  <div className="p-2.5 bg-indigo-50 border border-indigo-200 rounded-xl text-xs font-bold text-indigo-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Clock size={14} className="shrink-0 text-indigo-600" />
                      <span>
                        কিউতে অপেক্ষমাণ{queueOrderNum ? ` (#${toBengaliDigits(queueOrderNum)})` : ''} — চলমান কাজ শেষ হলেই স্বয়ংক্রিয়ভাবে ভল্টে প্রকাশ শুরু হবে।
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveFromQueue(item.id)}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-indigo-200 hover:border-rose-300 text-indigo-700 hover:text-rose-700 text-[11px] font-black cursor-pointer transition-colors"
                    >
                      কিউ থেকে সরান
                    </button>
                  </div>
                )}

                {queueStatus === 'error' && queueEntry?.error && (
                  <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-800 flex items-center gap-2">
                    <AlertTriangle size={14} className="shrink-0 text-rose-600" />
                    <span>{queueEntry.error}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    {hasSafePdf && (
                      <a
                        href={item.sourcePdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <FileText size={13} />
                        মূল PDF দেখুন
                        <ExternalLink size={11} />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingItemId(item.id);
                        setEditDraft(item);
                      }}
                      disabled={isLockedThis}
                      className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Edit2 size={13} />
                      এডিট
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDismissItem(item)}
                      disabled={isLockedThis || compareLoadingId === item.id}
                      className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-60 text-rose-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {dismissingItemId === item.id ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Trash2 size={13} />
                      )}
                      বাতিল করুন
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCompareInboxItem(item)}
                      disabled={compareLoadingId === item.id}
                      className="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                      title="ভল্ট বা অপেক্ষমাণ নথির সাথে পাশাপাশি মিলিয়ে দেখুন"
                    >
                      {compareLoadingId === item.id ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Eye size={13} />
                      )}
                      <span>{compareLoadingId === item.id ? 'লোড হচ্ছে...' : 'মিলিয়ে দেখুন'}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleQueueSingleApprove(item, false)}
                    disabled={isProcessingThis || isQueuedThis}
                    className={`px-4 py-2 rounded-xl text-white text-xs font-black flex items-center gap-1.5 shadow-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-75 ${
                      isQueuedThis
                        ? 'bg-indigo-600'
                        : isProcessingThis
                        ? 'bg-blue-600'
                        : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    {isProcessingThis ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : isQueuedThis ? (
                      <Clock size={14} />
                    ) : (
                      <CheckCircle2 size={14} />
                    )}
                    <span>
                      {isProcessingThis
                        ? 'আপলোড হচ্ছে...'
                        : isQueuedThis
                        ? `কিউতে অপেক্ষমাণ${queueOrderNum ? ` (#${toBengaliDigits(queueOrderNum)})` : ''}`
                        : queueStatus === 'error'
                        ? 'পুনরায় অনুমোদন ও প্রকাশ করুন'
                        : 'অনুমোদন ও ভল্টে প্রকাশ করুন'}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
