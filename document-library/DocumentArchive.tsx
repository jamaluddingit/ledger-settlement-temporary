import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import JSZip from 'jszip';
import { supabase, signInWithGoogle, isSupabaseConfigured, getAuthHeaders } from '../lib/supabase';
import { ArchiveDoc } from '../types';
import { 
  Library, Search, Filter, Plus, FileText, Calendar, 
  ExternalLink, Trash2, LayoutGrid, List, X, Edit2,
  ChevronLeft, ChevronRight, ChevronDown, ChevronUp, BookOpen, Clock, Eye, EyeOff, Loader2, Sparkles, AlertCircle,
  Lock, Unlock, CheckCircle2, XCircle, CreditCard, Gift, Zap, MessageSquare, Mail, UserCheck, FileSearch, MessageSquarePlus, Send, KeyRound, Smartphone, AlertTriangle, ShieldAlert, Upload, Download, RefreshCw, ArrowUpDown, Maximize2, Minimize2, ZoomIn, ZoomOut, RotateCcw, Activity, Bookmark
} from 'lucide-react';
import { toBengaliDigits, formatDateBN } from '../utils/numberUtils';
import { UnlockStatusModal } from './UnlockStatusModal';
import { AdSenseSlot } from './AdSenseSlot';
import { PublicLegalModal, PublicLegalSection } from './PublicLegalModal';
import { PendingDocsModal } from './PendingDocsModal';
import { AgentApprovalModal, checkIsDuplicate } from './AgentApprovalModal';
import { formatEnDayMonthYear, formatEnDhakaArrivalDateTime } from './OfficialAiInboxTab';
import { TrafficAnalyticsModal } from './TrafficAnalyticsModal';
import { recordVisitorLog, isValidIdentifier } from './visitorTracker';
import {
  recordTrafficVisit,
  recordTrafficDocView,
  recordTrafficDocDownload,
  recordTrafficLockedAttempt,
  fetchAllTrafficRecords,
  classifyTrafficUser,
  getAdminTrafficLastSeenAt
} from './trafficTracker';
import {
  analyzeDocumentWithAIWithAutoRetry,
  AiRetryCountdownStatus,
  summarizeDocumentWithAI,
  fixDocumentTitleWithAI,
  verifyFixedTitleDuplicateWithAI,
  verifyFullVaultDuplicateClient,
  computeFileContentHash,
  computeAllPdfPageVisualHashes,
  extractCanonicalMemoDigits,
  buildContentSignatureText,
  hasConflictingPartTags,
  normalizeMemoForDupCheck,
  normalizeDateForDupCheck,
  computeFuzzyTitleScore,
  uploadToArchiveWithSmartRetry,
  DocumentKeyTakeaway,
  DuplicateMatchInfo,
  ExistingDocCheckItem
} from './aiDocumentAnalyzer';
import {
  prepareFileForUpload,
  RAW_PASSTHROUGH_LIMIT_BYTES,
  getDocumentPageCount
} from './browserFileOptimizer';
import {
  BkashPaymentRequest,
  UserSubscriptionRecord,
  DocumentLockMode,
  FreeSubscriberRecord,
  AdSenseSettings,
  SUBSCRIPTION_PLANS,
  DEFAULT_BKASH_NUMBER,
  getLocalPaymentRequests,
  getLocalUserSubscriptions,
  fetchPaymentRequests,
  savePaymentRequests,
  fetchUserSubscriptions,
  saveUserSubscriptions,
  fetchBkashNumber,
  saveBkashNumber,
  getLocalDocumentLockEnabled,
  getLocalDocumentLockMode,
  fetchDocumentLockSettings,
  getLocalFreeSubscribers,
  fetchFreeSubscribers,
  registerOrTouchFreeSubscriber,
  toggleSubscriberBookmark,
  isEmailFreeSubscribed,
  getBookmarksForEmail,
  getLocalAdSenseSettings,
  fetchAdSenseSettings,
  getLocalVaultBulkDeleteEnabled,
  fetchVaultBulkDeleteStatus,
  saveVaultBulkDeleteStatus,
  getActiveSubscriptionForEmail,
  isSubscriptionActive,
  getEffectiveDownloadLimit,
  getRemainingDownloads,
  incrementSubscriptionDownloadCount
} from './subscriptionManager';
import { applyUserWatermarkToBlob, buildUserWatermarkText } from './fileWatermark';

interface ExtendedArchiveDoc extends ArchiveDoc {
  memoNo?: string;
  authority?: string;
  tags?: string;
  originalFileName?: string;
  archiveDownloadUrl?: string;
  fileHash?: string;
  visualHash?: string;
  pageVisualHashes?: string[];
  canonicalMemoDigits?: string;
  contentSignature?: string;
  status?: 'approved' | 'pending' | 'rejected';
  uploadedBy?: string;
  uploadedByEmail?: string;
  uploadedByRole?: 'admin' | 'uploader';
  uploaderReviewedByAdmin?: boolean;
  isDuplicateChallenge?: boolean;
  duplicateChallengeReason?: string;
  fileData?: string;
  keyTakeaway?: DocumentKeyTakeaway;
}

const DEMO_DOC_IDS = ['doc_101', 'doc_102', 'doc_103', 'doc_104', 'doc_105', 'doc_106'];
const SYSTEM_DOC_SETTLEMENT_IDS = new Set([
  'doc_whitelisted_emails',
  'doc_uploader_emails',
  'doc_audit_register_emails',
  'doc_bkash_payment_requests',
  'doc_user_subscriptions',
  'doc_bkash_payment_number',
  'doc_lock_settings',
  'doc_bulk_delete_settings',
  'doc_free_subscribers',
  'doc_adsense_settings'
]);

const stripFileDataFromDocs = (docs: ExtendedArchiveDoc[]): ExtendedArchiveDoc[] =>
  docs.map(({ fileData: _omit, ...rest }) => rest);

const getDocumentPageCountValue = (doc: ExtendedArchiveDoc): number | null => {
  if (typeof doc.pageCount === 'number' && Number.isFinite(doc.pageCount) && doc.pageCount > 0) {
    return Math.floor(doc.pageCount);
  }
  if (Array.isArray(doc.pageVisualHashes) && doc.pageVisualHashes.length > 0) {
    return doc.pageVisualHashes.length;
  }
  const nameHint = `${doc.originalFileName || ''} ${doc.archiveDownloadUrl || ''}`.toLowerCase();
  if (/\.(jpg|jpeg|png|webp|gif|bmp|svg|tif|tiff)(?:[?#]|$)/i.test(nameHint)) {
    return 1;
  }
  if (doc.fileData && doc.fileData.startsWith('data:image/')) {
    return 1;
  }
  return null;
};

const DocumentCardThumbnail: React.FC<{
  doc: ExtendedArchiveDoc;
  isDocUnlocked: boolean;
  cleanId: string;
  sessionPreviewUrl?: string;
}> = React.memo(({ doc, isDocUnlocked, cleanId, sessionPreviewUrl }) => {
  const [thumbStage, setThumbStage] = useState<'primary' | 'download' | 'fallback'>('primary');

  const localOrSessionImg =
    (sessionPreviewUrl && sessionPreviewUrl.startsWith('data:image/') ? sessionPreviewUrl : '') ||
    (doc.fileData && (doc.fileData.startsWith('data:image/') || /\.(jpg|jpeg|png|webp|gif)/i.test(doc.fileData)) ? doc.fileData : '');

  const isOriginalImage = Boolean(doc.originalFileName && /\.(jpg|jpeg|png|webp|gif)$/i.test(doc.originalFileName));
  const downloadImgSrc =
    cleanId && isOriginalImage && doc.originalFileName
      ? `https://archive.org/download/${cleanId}/${encodeURIComponent(doc.originalFileName)}`
      : '';

  useEffect(() => {
    setThumbStage('primary');
  }, [doc.id, cleanId, localOrSessionImg, downloadImgSrc]);

  const primarySrc = localOrSessionImg || (cleanId ? `https://archive.org/services/img/${cleanId}` : downloadImgSrc);
  const activeSrc =
    thumbStage === 'primary'
      ? primarySrc
      : thumbStage === 'download'
      ? downloadImgSrc
      : '';

  if (thumbStage === 'fallback' || !activeSrc) {
    return (
      <div className={`w-full h-full bg-gradient-to-br from-slate-50 via-slate-100 to-blue-50/40 p-4 flex flex-col justify-between border-b border-slate-100 select-none relative overflow-hidden ${!isDocUnlocked ? 'blur-[1.5px]' : ''}`}>
        <div className="flex items-center justify-between z-10">
          <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shadow-xs">
            <FileText size={16} />
          </div>
          <span className="text-[10px] font-black text-slate-600 uppercase tracking-wider bg-white/95 px-2 py-0.5 rounded border border-slate-200 shadow-2xs">
            {doc.category || 'সার্কুলার'}
          </span>
        </div>

        <div className="my-auto py-2 text-center space-y-1.5 z-10 px-1">
          <p className="text-xs font-black text-slate-800 leading-snug line-clamp-3">
            {doc.title}
          </p>
          {doc.authority && (
            <p className="text-[10px] font-bold text-slate-500 truncate">
              {doc.authority}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between text-[9.5px] font-bold text-slate-400 border-t border-slate-200/80 pt-2 z-10">
          <span className="truncate max-w-[110px]">{doc.memoNo ? `স্মারক: ${doc.memoNo}` : 'সরকারি সার্কুলার'}</span>
          <span>{doc.docDate || ''}</span>
        </div>
      </div>
    );
  }

  return (
    <img 
      src={activeSrc} 
      alt={doc.title}
      loading="lazy"
      decoding="async"
      className={`w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ${!isDocUnlocked ? 'blur-[1.5px] opacity-75' : ''}`}
      onError={() => {
        if (thumbStage === 'primary' && downloadImgSrc && activeSrc !== downloadImgSrc) {
          setThumbStage('download');
        } else {
          setThumbStage('fallback');
        }
      }}
    />
  );
});

const createBlobUrlFromDataUrl = (dataUrl: string): string | null => {
  try {
    if (!dataUrl || !dataUrl.startsWith('data:')) return null;
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const header = dataUrl.slice(0, commaIdx);
    const body = dataUrl.slice(commaIdx + 1);
    const mimeMatch = header.match(/data:([^;]+)/i);
    const mimeType = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
    const isBase64 = /;base64/i.test(header);

    let byteArray: Uint8Array<ArrayBuffer>;
    if (isBase64) {
      const byteChars = atob(body.replace(/\s/g, ''));
      byteArray = new Uint8Array(new ArrayBuffer(byteChars.length));
      for (let i = 0; i < byteChars.length; i++) {
        byteArray[i] = byteChars.charCodeAt(i);
      }
    } else {
      const decoded = decodeURIComponent(body);
      const encoded = new TextEncoder().encode(decoded);
      byteArray = new Uint8Array(new ArrayBuffer(encoded.length));
      byteArray.set(encoded);
    }
    const blob = new Blob([byteArray], { type: mimeType });
    return URL.createObjectURL(blob);
  } catch (e) {
    console.warn('Blob URL conversion failed:', e);
    return null;
  }
};

const extractCleanId = (rawId: string): string => {
  if (!rawId) return '';
  const clean = rawId.trim();

  const itemsMatch = clean.match(/archive\.org\/items\/([^\/\?\#\s]+)/i);
  if (itemsMatch && itemsMatch[1]) return itemsMatch[1];

  const standardMatch = clean.match(/archive\.org\/(?:details|embed|stream|download|metadata|services\/img)\/([^\/\?\#\s]+)/i);
  if (standardMatch && standardMatch[1]) {
    const id = standardMatch[1];
    if (id.toLowerCase() !== 'upload') return id;
  }

  const segments = clean.split('/').filter(Boolean);
  const ignored = ['http:', 'https:', 'www.archive.org', 'archive.org', 'details', 'embed', 'stream', 'download', 'metadata', 'upload', 'ia'];

  const markers = ['details', 'items', 'download', 'stream', 'metadata'];
  for (let i = 0; i < segments.length - 1; i++) {
    if (markers.includes(segments[i].toLowerCase())) {
      const potentialId = segments[i + 1].split(/[?#]/)[0];
      if (potentialId && !potentialId.includes('.archive.org')) {
        return potentialId;
      }
    }
  }

  for (const segment of segments) {
    const s = segment.toLowerCase();
    if (s && !ignored.includes(s) && !s.includes('.archive.org') && !/^\d+$/.test(s)) {
      return segment.split(/[?#]/)[0];
    }
  }

  return clean.replace(/\.pdf$/i, '').trim().replace(/\s+/g, '_');
};

const INITIAL_VISIBLE_DOCS = 24;
const DOCS_BATCH_STEP = 24;

const DocumentArchive: React.FC<{
  isAdmin?: boolean;
  userEmail?: string | null;
  isAuthChecking?: boolean;
  restrictBackToArchive?: boolean;
  onCanGoBackChange?: (canGoBack: boolean) => void;
  isArchiveVisible?: boolean;
  isNavbarHidden?: boolean;
  onVaultBackfillOverlayChange?: (state: {
    isRunning: boolean;
    isModalOpen: boolean;
    processed: number;
    total: number;
    enrichedCount: number;
    currentTitle: string;
    message: string | null;
  }) => void;
  onRequestOpenArchive?: () => void;
  onAgentUploadOverlayChange?: (state: {
    visible: boolean;
    isRunning: boolean;
    doneCount: number;
    errorCount: number;
    queuedCount: number;
    totalCount: number;
    currentTitle: string;
    statusLine: string;
  } | null) => void;
  initialCircularId?: string | null;
  contactLink?: string;
}> = ({
  isAdmin = false,
  userEmail = null,
  isAuthChecking = false,
  restrictBackToArchive = false,
  onCanGoBackChange,
  isArchiveVisible = true,
  isNavbarHidden = false,
  onVaultBackfillOverlayChange,
  onRequestOpenArchive,
  onAgentUploadOverlayChange,
  initialCircularId = null,
  contactLink = 'https://wa.me/8801700000000'
}) => {
  const [documents, setDocuments] = useState<ExtendedArchiveDoc[]>(() => {
    try {
      const saved = localStorage.getItem('audit_criteria_documents');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const userOnly = parsed.filter(
            (d: any) => d && d.id && !DEMO_DOC_IDS.includes(d.id) && !SYSTEM_DOC_SETTLEMENT_IDS.has(d.id)
          );
          if (userOnly.length !== parsed.length) {
            localStorage.setItem('audit_criteria_documents', JSON.stringify(userOnly));
          }
          return userOnly;
        }
      }
    } catch (e) {}
    return [];
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleAuthRedirecting, setIsGoogleAuthRedirecting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('সকল');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_DOCS);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);
  const [hideListHeader, setHideListHeader] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingDoc, setEditingDoc] = useState<ExtendedArchiveDoc | null>(null);
  const [selectedDoc, setSelectedDoc] = useState<ExtendedArchiveDoc | null>(null);
  const [sessionPreviewMap, setSessionPreviewMap] = useState<Record<string, string>>({});
  const [isPublishing, setIsPublishing] = useState(false);
  const [archiveImgError, setArchiveImgError] = useState(false);
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);
  const [isBulkDownloading, setIsBulkDownloading] = useState(false);
  const [bulkDownloadProgress, setBulkDownloadProgress] = useState<{
    total: number;
    completed: number;
    succeeded: number;
    failed: number;
    categoryLabel: string;
    currentTitle: string;
    phase: 'fetching' | 'zipping' | 'done';
    failedTitles: string[];
    isAutoWeekly?: boolean;
  } | null>(null);
  const bulkCancelRef = useRef(false);
  const WEEKLY_AUTO_DOWNLOAD_MS = 7 * 24 * 60 * 60 * 1000;
  const [hasCompletedInitialDocsFetch, setHasCompletedInitialDocsFetch] = useState(false);
  const [weeklyAutoEnabled, setWeeklyAutoEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('audit_weekly_auto_download_enabled') !== 'false';
    } catch {
      return true;
    }
  });
  const [lastWeeklyZipAt, setLastWeeklyZipAt] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('audit_last_weekly_zip_at');
      const parsed = raw ? Number(raw) : NaN;
      if (!isNaN(parsed) && parsed > 0) return parsed;
      const now = Date.now();
      localStorage.setItem('audit_last_weekly_zip_at', String(now));
      return now;
    } catch {
      return Date.now();
    }
  });
  const [showWeeklyBackupPopover, setShowWeeklyBackupPopover] = useState(false);
  const weeklyPopoverRef = useRef<HTMLDivElement>(null);
  const weeklyAutoTriggeredRef = useRef(false);

  useEffect(() => {
    if (!showWeeklyBackupPopover) return;
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (weeklyPopoverRef.current && target && weeklyPopoverRef.current.contains(target)) {
        return;
      }
      setShowWeeklyBackupPopover(false);
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowWeeklyBackupPopover(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showWeeklyBackupPopover]);
  const [confirmDeleteDocId, setConfirmDeleteDocId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmDeleteDocId) return;
    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-delete-confirm-area="true"]')) {
        return;
      }
      setConfirmDeleteDocId(null);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setConfirmDeleteDocId(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [confirmDeleteDocId]);
  const [isEditingDescriptionInline, setIsEditingDescriptionInline] = useState(false);
  const [inlineDescriptionDraft, setInlineDescriptionDraft] = useState('');
  const [isSavingDescriptionDocId, setIsSavingDescriptionDocId] = useState<string | null>(null);
  const [isGeneratingDescriptionDocId, setIsGeneratingDescriptionDocId] = useState<string | null>(null);
  const [descriptionActionError, setDescriptionActionError] = useState<string | null>(null);
  const [isFixingTitleDocId, setIsFixingTitleDocId] = useState<string | null>(null);
  const [fixTitleError, setFixTitleError] = useState<string | null>(null);
  const [fixTitleDuplicateAlert, setFixTitleDuplicateAlert] = useState<{
    docId: string;
    suggestedTitle: string;
    extractedMemoNo?: string;
    extractedDocDate?: string;
    matchedDoc: ExtendedArchiveDoc;
    reason: string;
  } | null>(null);
  const [confirmDeleteDuplicateDocId, setConfirmDeleteDuplicateDocId] = useState<string | null>(null);
  const [fixTitleAutoNextNotice, setFixTitleAutoNextNotice] = useState<{
    docId: string;
    status: 'advancing' | 'done';
    message: string;
    nextDocTitle?: string;
  } | null>(null);
  const [fixTitleComparisonPair, setFixTitleComparisonPair] = useState<{
    previousDoc: ExtendedArchiveDoc;
    currentDoc: ExtendedArchiveDoc;
    suggestedTitle: string;
    extractedMemoNo?: string;
    extractedDocDate?: string;
    reason: string;
  } | null>(null);
  const [comparisonArchiveImgError, setComparisonArchiveImgError] = useState<{
    previous?: boolean;
    current?: boolean;
  }>({});
  const [showComparisonDetails, setShowComparisonDetails] = useState(false);
  const autoNextGarbledTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Upload serial sort order ('newest' = রিসেন্ট আপলোড আগে, 'oldest' = পুরাতন আপলোড আগে)
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');

  // Admin Delete-All Vault Documents Strict Confirmation Modal States
  const [showDeleteAllVaultModal, setShowDeleteAllVaultModal] = useState(false);
  const [deleteAllVaultAckChecked, setDeleteAllVaultAckChecked] = useState(false);
  const [deleteAllVaultConfirmText, setDeleteAllVaultConfirmText] = useState('');
  const [isDeletingAllVault, setIsDeletingAllVault] = useState(false);
  const [deleteAllVaultError, setDeleteAllVaultError] = useState<string | null>(null);

  // AI Ask Popup States
  const AI_ASK_FREE_DAILY_LIMIT = 3;
  const AI_ASK_UNLOCKED_DAILY_LIMIT = 20;
  const getAiAskBdDate = () => {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  };
  const getAiAskClientId = () => {
    try {
      const existing = localStorage.getItem('audit_ai_ask_client_id_v1');
      if (existing) return existing;
      const generated = `cid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem('audit_ai_ask_client_id_v1', generated);
      return generated;
    } catch {
      return 'cid_session_fallback';
    }
  };
  const readAiAskDailyUsed = (scopeKey: string): number => {
    try {
      const today = getAiAskBdDate();
      const raw = localStorage.getItem('audit_ai_ask_daily_usage_v1');
      if (!raw) return 0;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.date !== today || !parsed.counts) return 0;
      return Math.max(0, Number(parsed.counts[scopeKey] || 0));
    } catch {
      return 0;
    }
  };
  const writeAiAskDailyUsed = (scopeKey: string, count: number) => {
    try {
      const today = getAiAskBdDate();
      let existingCounts: Record<string, number> = {};
      const raw = localStorage.getItem('audit_ai_ask_daily_usage_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.date === today && parsed.counts && typeof parsed.counts === 'object') {
          existingCounts = parsed.counts;
        }
      }
      localStorage.setItem(
        'audit_ai_ask_daily_usage_v1',
        JSON.stringify({
          date: today,
          counts: { ...existingCounts, [scopeKey]: Math.max(0, count) }
        })
      );
    } catch {}
  };

  const [showAiAskModal, setShowAiAskModal] = useState(false);
  const [aiAskQuery, setAiAskQuery] = useState('');
  const [isAiAsking, setIsAiAsking] = useState(false);
  const [aiAskError, setAiAskError] = useState<string | null>(null);
  const [aiAskQuotaExceeded, setAiAskQuotaExceeded] = useState(false);
  const [aiAskQuotaTick, setAiAskQuotaTick] = useState(0);
  const aiAskSessionCacheRef = useRef<
    Map<string, { found: boolean; reply: string; matches: { id: string; reason: string }[] }>
  >(new Map());
  const [aiAskResult, setAiAskResult] = useState<{
    found: boolean;
    reply: string;
    matches: { id: string; reason: string }[];
  } | null>(null);

  // Sticky Filter Bar Measurement
  const filterBarRef = useRef<HTMLDivElement>(null);
  const [filterBarHeight, setFilterBarHeight] = useState<number>(140);

  useEffect(() => {
    const updateHeight = () => {
      if (filterBarRef.current) {
        setFilterBarHeight(filterBarRef.current.offsetHeight);
      }
    };
    updateHeight();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && filterBarRef.current) {
      observer = new ResizeObserver(updateHeight);
      observer.observe(filterBarRef.current);
    }
    window.addEventListener('resize', updateHeight);
    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener('resize', updateHeight);
    };
  }, []);

  // Document Feedback Modal State
  const [feedbackDoc, setFeedbackDoc] = useState<ExtendedArchiveDoc | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackUserName, setFeedbackUserName] = useState('');
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);

  // Modal States
  const [showUnlockModal, setShowUnlockModal] = useState(false);
  const [modalInitialTab, setModalInitialTab] = useState<'free' | 'payment' | 'gmail'>('free');
  const [unlockContext, setUnlockContext] = useState<'view' | 'download'>('view');
  const [showPendingModal, setShowPendingModal] = useState(false);
  const [showAgentModal, setShowAgentModal] = useState(false);
  const [isAgentModalMinimized, setIsAgentModalMinimized] = useState(false);
  const [isAgentUploadActive, setIsAgentUploadActive] = useState(false);
  const isAgentUploadActiveRef = useRef(false);
  useEffect(() => {
    isAgentUploadActiveRef.current = isAgentUploadActive;
  }, [isAgentUploadActive]);
  const [showTrafficPage, setShowTrafficPage] = useState(false);
  const [newFreeTrafficCount, setNewFreeTrafficCount] = useState(0);
  const [pendingAgentCount, setPendingAgentCount] = useState(0);

  // bKash Subscription, Free Subscriber, Lock Mode & AdSense States
  const [paymentRequests, setPaymentRequests] = useState<BkashPaymentRequest[]>(() => getLocalPaymentRequests());
  const [userSubscriptions, setUserSubscriptions] = useState<UserSubscriptionRecord[]>(() => getLocalUserSubscriptions());
  const [isDocumentLockEnabled, setIsDocumentLockEnabled] = useState<boolean>(() => getLocalDocumentLockEnabled());
  const [lockMode, setLockMode] = useState<DocumentLockMode>(() => getLocalDocumentLockMode());
  const [freeSubscribers, setFreeSubscribers] = useState<FreeSubscriberRecord[]>(() => getLocalFreeSubscribers());
  const [adsenseSettings, setAdsenseSettings] = useState<AdSenseSettings>(() => getLocalAdSenseSettings());
  const [showBookmarkedOnly, setShowBookmarkedOnly] = useState(false);
  const [legalModalSection, setLegalModalSection] = useState<PublicLegalSection | null>(null);
  const [isVaultBulkDeleteEnabled, setIsVaultBulkDeleteEnabled] = useState<boolean>(() => getLocalVaultBulkDeleteEnabled());
  const autoRegisteredEmailRef = useRef<string>('');
  const deepLinkHandledRef = useRef<string>('');

  // Vault Backfill Scanner Modal State (Admin Only - zero Gemini AI calls)
  const [showVaultDuplicateAuditModal, setShowVaultDuplicateAuditModal] = useState(false);

  useEffect(() => {
    try {
      localStorage.removeItem('audit_vault_ai_dup_pair_cache_v1');
      localStorage.removeItem('audit_vault_ai_dup_dismissed_v1');
      localStorage.removeItem('audit_vault_ai_verified_duplicates_v1');
    } catch {}
  }, []);

  // Part 2: Safe Vault Fingerprint Backfill Scanner States (Admin Only)
  const VAULT_BACKFILL_SKIP_KEY = 'audit_vault_backfill_skip_v1';
  const [vaultBackfillStatus, setVaultBackfillStatus] = useState<{
    isRunning: boolean;
    processed: number;
    total: number;
    enrichedCount: number;
    skippedCount: number;
    currentTitle: string;
    message: string | null;
    error: string | null;
  }>({
    isRunning: false,
    processed: 0,
    total: 0,
    enrichedCount: 0,
    skippedCount: 0,
    currentTitle: '',
    message: null,
    error: null
  });
  const [vaultBackfillSkipNonce, setVaultBackfillSkipNonce] = useState(0);
  const vaultBackfillAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('pending_audit_documents');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setPendingAgentCount(parsed.length);
      }
    } catch (e) {}

    const syncPendingCount = async () => {
      try {
        if (!isSupabaseConfigured) return;
        const { data, error } = await supabase
          .from('settlement_entries')
          .select('id')
          .like('id', 'pending_doc_%');
        if (!error && Array.isArray(data)) {
          setPendingAgentCount(data.length);
        }
      } catch (e) {}
    };

    void syncPendingCount();
    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void syncPendingCount();
      }
    };
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncPendingCount();
      }
    }, 25000);

    return () => {
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      window.clearInterval(intervalId);
    };
  }, []);

  // Listen for navigation clicks from Sidebar or Navbar to reset to vault view
  useEffect(() => {
    const handleResetArchiveView = () => {
      if (isAgentUploadActiveRef.current) {
        setIsAgentModalMinimized(true);
      } else {
        setIsAgentModalMinimized(false);
        setShowAgentModal(false);
      }
      setShowTrafficPage(false);
      setShowVaultDuplicateAuditModal(false);
      setIsFullscreenPreview(false);
      setFullscreenZoom(1);
      setSelectedDoc(null);
      setShowUnlockModal(false);
      setShowPendingModal(false);
    };
    const handleSetArchiveCategory = (e: Event) => {
      const cat = (e as CustomEvent<string>).detail;
      if (typeof cat === 'string' && cat.trim()) {
        setActiveCategory(cat);
        if (isAgentUploadActiveRef.current) {
          setIsAgentModalMinimized(true);
        } else {
          setIsAgentModalMinimized(false);
          setShowAgentModal(false);
        }
        setShowTrafficPage(false);
        setShowVaultDuplicateAuditModal(false);
        setIsFullscreenPreview(false);
        setSelectedDoc(null);
        setShowUnlockModal(false);
        setShowPendingModal(false);
      }
    };
    const handleSetArchiveSearch = (e: Event) => {
      const term = (e as CustomEvent<string>).detail;
      if (typeof term === 'string') {
        setSearchTerm(term);
        if (term.trim()) {
          setShowTrafficPage(false);
        }
      }
    };
    const handleSetArchiveViewMode = (e: Event) => {
      const mode = (e as CustomEvent<string>).detail;
      if (mode === 'grid' || mode === 'list') {
        setViewMode(mode);
      }
    };
    const handleToggleSortOrderEvent = () => {
      setSortOrder(prev => (prev === 'newest' ? 'oldest' : 'newest'));
    };
    const handleToggleListHeaderEvent = () => {
      setHideListHeader(prev => !prev);
    };
    const handleTriggerZipDownloadEvent = () => {
      void handleBulkDownloadZipRef.current();
    };
    const handleToggleWeeklyAutoEvent = () => {
      handleToggleWeeklyAutoRef.current();
    };
    const handleOpenTrafficEvent = () => {
      if (isAgentUploadActiveRef.current) {
        setIsAgentModalMinimized(true);
      } else {
        setIsAgentModalMinimized(false);
        setShowAgentModal(false);
      }
      setShowTrafficPage(true);
    };
    const handleOpenBackfillEvent = () => {
      setShowVaultDuplicateAuditModal(true);
    };
    const handleOpenDeleteAllEvent = () => {
      if (
        !isVaultBulkDeleteEnabledRef.current ||
        isDeletingAllVaultRef.current ||
        realDocCountRef.current === 0
      ) {
        return;
      }
      setDeleteAllVaultAckChecked(false);
      setDeleteAllVaultConfirmText('');
      setDeleteAllVaultError(null);
      setShowDeleteAllVaultModal(true);
    };
    const handleOpenPendingModalEvent = () => {
      setShowPendingModal(true);
    };
    const handleClosePendingModalEvent = () => {
      setShowPendingModal(false);
    };
    window.addEventListener('reset-archive-view', handleResetArchiveView);
    window.addEventListener('archive-set-category', handleSetArchiveCategory);
    window.addEventListener('archive-set-search', handleSetArchiveSearch);
    window.addEventListener('archive-set-view-mode', handleSetArchiveViewMode);
    window.addEventListener('archive-toggle-sort', handleToggleSortOrderEvent);
    window.addEventListener('archive-toggle-list-header', handleToggleListHeaderEvent);
    window.addEventListener('archive-trigger-zip-download', handleTriggerZipDownloadEvent);
    window.addEventListener('archive-toggle-weekly-auto', handleToggleWeeklyAutoEvent);
    window.addEventListener('archive-open-traffic', handleOpenTrafficEvent);
    window.addEventListener('archive-open-backfill', handleOpenBackfillEvent);
    window.addEventListener('archive-open-delete-all', handleOpenDeleteAllEvent);
    window.addEventListener('archive-open-pending-modal', handleOpenPendingModalEvent);
    window.addEventListener('app-close-pending-modal', handleClosePendingModalEvent);
    return () => {
      window.removeEventListener('reset-archive-view', handleResetArchiveView);
      window.removeEventListener('archive-set-category', handleSetArchiveCategory);
      window.removeEventListener('archive-set-search', handleSetArchiveSearch);
      window.removeEventListener('archive-set-view-mode', handleSetArchiveViewMode);
      window.removeEventListener('archive-toggle-sort', handleToggleSortOrderEvent);
      window.removeEventListener('archive-toggle-list-header', handleToggleListHeaderEvent);
      window.removeEventListener('archive-trigger-zip-download', handleTriggerZipDownloadEvent);
      window.removeEventListener('archive-toggle-weekly-auto', handleToggleWeeklyAutoEvent);
      window.removeEventListener('archive-open-traffic', handleOpenTrafficEvent);
      window.removeEventListener('archive-open-backfill', handleOpenBackfillEvent);
      window.removeEventListener('archive-open-delete-all', handleOpenDeleteAllEvent);
      window.removeEventListener('archive-open-pending-modal', handleOpenPendingModalEvent);
      window.removeEventListener('app-close-pending-modal', handleClosePendingModalEvent);
    };
  }, []);

  const [selectedDocBlobUrl, setSelectedDocBlobUrl] = useState<string | null>(null);
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);
  const [fullscreenZoom, setFullscreenZoom] = useState(1);
  const [fullscreenBaseWidth, setFullscreenBaseWidth] = useState<number | null>(null);
  const [fullscreenHoverSide, setFullscreenHoverSide] = useState<'left' | 'right' | null>(null);
  const fullscreenScrollRef = useRef<HTMLDivElement>(null);
  const fullscreenImgRef = useRef<HTMLImageElement>(null);
  const preserveFullscreenOnSwitchRef = useRef<boolean>(false);

  const handleFullscreenImageClick = (e: React.MouseEvent<HTMLImageElement>) => {
    e.stopPropagation();
    setFullscreenHoverSide(null);
    const imgEl = e.currentTarget;
    const container = fullscreenScrollRef.current;
    if (!imgEl) return;

    if (fullscreenZoom > 1) {
      setFullscreenZoom(1);
      return;
    }

    const imgRect = imgEl.getBoundingClientRect();
    const baseW = imgRect.width > 0 ? imgRect.width : fullscreenBaseWidth;
    if (baseW && baseW > 0) {
      setFullscreenBaseWidth(baseW);
    }

    const relX = imgRect.width > 0 ? Math.min(1, Math.max(0, (e.clientX - imgRect.left) / imgRect.width)) : 0.5;
    const relY = imgRect.height > 0 ? Math.min(1, Math.max(0, (e.clientY - imgRect.top) / imgRect.height)) : 0.5;

    setFullscreenZoom(2);

    if (container) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const c = fullscreenScrollRef.current;
          const im = fullscreenImgRef.current;
          if (!c || !im) return;
          const cRect = c.getBoundingClientRect();
          const iRect = im.getBoundingClientRect();
          const imgLeftInScroll = iRect.left - cRect.left + c.scrollLeft;
          const imgTopInScroll = iRect.top - cRect.top + c.scrollTop;
          c.scrollTo({
            left: Math.max(0, imgLeftInScroll + iRect.width * relX - c.clientWidth / 2),
            top: Math.max(0, imgTopInScroll + iRect.height * relY - c.clientHeight / 2),
            behavior: 'smooth'
          });
        });
      });
    }
  };

  const clearAutoNextGarbledTimer = () => {
    if (autoNextGarbledTimerRef.current) {
      clearTimeout(autoNextGarbledTimerRef.current);
      autoNextGarbledTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearAutoNextGarbledTimer();
    };
  }, []);

  const [comparisonLocalBlobUrl, setComparisonLocalBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!fixTitleComparisonPair) {
      setComparisonArchiveImgError({});
      setShowComparisonDetails(false);
      setComparisonLocalBlobUrl(null);
      return;
    }
    setComparisonArchiveImgError({});
    setShowComparisonDetails(false);

    let createdBlobUrl: string | null = null;
    const rawCurrentData = fixTitleComparisonPair.currentDoc?.fileData || '';
    if (rawCurrentData && rawCurrentData.startsWith('data:') && !rawCurrentData.startsWith('data:image/')) {
      try {
        const commaIdx = rawCurrentData.indexOf(',');
        if (commaIdx !== -1) {
          const header = rawCurrentData.slice(0, commaIdx);
          const body = rawCurrentData.slice(commaIdx + 1);
          const mimeMatch = header.match(/data:([^;]+)/i);
          const mimeType = mimeMatch ? mimeMatch[1] : 'application/pdf';
          const byteChars = atob(body.replace(/\s/g, ''));
          const byteArray = new Uint8Array(new ArrayBuffer(byteChars.length));
          for (let i = 0; i < byteChars.length; i++) {
            byteArray[i] = byteChars.charCodeAt(i);
          }
          createdBlobUrl = URL.createObjectURL(new Blob([byteArray], { type: mimeType }));
        }
      } catch (e) {}
    }
    setComparisonLocalBlobUrl(createdBlobUrl);

    const handleComparisonEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFixTitleComparisonPair(null);
      }
    };
    window.addEventListener('keydown', handleComparisonEsc);
    return () => {
      window.removeEventListener('keydown', handleComparisonEsc);
      if (createdBlobUrl && createdBlobUrl.startsWith('blob:')) {
        URL.revokeObjectURL(createdBlobUrl);
      }
    };
  }, [fixTitleComparisonPair]);

  useEffect(() => {
    clearAutoNextGarbledTimer();
    setArchiveImgError(false);
    setIsEditingDescriptionInline(false);
    setInlineDescriptionDraft('');
    setDescriptionActionError(null);
    setFixTitleError(null);
    setFixTitleDuplicateAlert(null);
    setConfirmDeleteDuplicateDocId(null);
    setFixTitleComparisonPair(null);
    setFixTitleAutoNextNotice(prev => (prev && selectedDoc && prev.docId === selectedDoc.id ? prev : null));
    if (preserveFullscreenOnSwitchRef.current && selectedDoc) {
      preserveFullscreenOnSwitchRef.current = false;
    } else {
      setIsFullscreenPreview(false);
    }
    setFullscreenZoom(1);
    setFullscreenBaseWidth(null);
    setFullscreenHoverSide(null);
    if (fullscreenScrollRef.current) {
      fullscreenScrollRef.current.scrollTo({ top: 0, left: 0 });
    }
    const activeData = selectedDoc
      ? (sessionPreviewMap[selectedDoc.id] || selectedDoc.fileData || '')
      : '';
    if (!activeData) {
      setSelectedDocBlobUrl(null);
      return;
    }
    if (!activeData.startsWith('data:')) {
      setSelectedDocBlobUrl(activeData);
      return;
    }
    const blobUrl = createBlobUrlFromDataUrl(activeData);
    setSelectedDocBlobUrl(blobUrl);
    return () => {
      if (blobUrl && blobUrl.startsWith('blob:')) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [selectedDoc?.id, selectedDoc?.fileData, sessionPreviewMap]);

  const handleAgentDocumentApproved = (approvedDoc: any) => {
    const { _sessionPreviewData, fileData: _omitFileData, ...cleanApproved } = approvedDoc || {};
    if (_sessionPreviewData) {
      setSessionPreviewMap(prev => ({ ...prev, [cleanApproved.id]: _sessionPreviewData }));
    }

    setDocuments(prev => {
      const cleanApprovedArchiveId = extractCleanId(cleanApproved.archiveId || cleanApproved.archiveUrl || '');
      const cleanApprovedMemo = (cleanApproved.memoNo || '').trim().toLowerCase();

      // Find if an existing document already matches by id, Archive.org ID, or Memo No
      const existingIdx = prev.findIndex(d => {
        if (d.id === cleanApproved.id) return true;
        const dCleanArchiveId = extractCleanId(d.archiveId || '');
        if (cleanApprovedArchiveId && dCleanArchiveId && cleanApprovedArchiveId.toLowerCase() === dCleanArchiveId.toLowerCase()) {
          return true;
        }
        if (cleanApprovedMemo && cleanApprovedMemo.length >= 3 && d.memoNo) {
          if (d.memoNo.trim().toLowerCase() === cleanApprovedMemo) {
            return true;
          }
        }
        return false;
      });

      let updated: ExtendedArchiveDoc[];
      if (existingIdx >= 0) {
        const existingDoc = prev[existingIdx];
        const retainedId = existingDoc.id;
        if (_sessionPreviewData) {
          setSessionPreviewMap(sp => ({ ...sp, [retainedId]: _sessionPreviewData }));
        }
        const pickNonEmpty = (nextVal: any, prevVal: any) => {
          const s = typeof nextVal === 'string' ? nextVal.trim() : '';
          if (s) return nextVal;
          return prevVal !== undefined ? prevVal : nextVal;
        };
        updated = [...prev];
        updated[existingIdx] = {
          ...existingDoc,
          ...cleanApproved,
          id: retainedId,
          title: pickNonEmpty(cleanApproved.title, existingDoc.title),
          category: pickNonEmpty(cleanApproved.category, existingDoc.category) || 'সার্কুলার',
          authority: pickNonEmpty(cleanApproved.authority, existingDoc.authority) || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
          memoNo: pickNonEmpty(cleanApproved.memoNo, existingDoc.memoNo) || '',
          docDate: pickNonEmpty(cleanApproved.docDate, existingDoc.docDate) || '',
          description: pickNonEmpty(cleanApproved.description, existingDoc.description) || '',
          archiveId: pickNonEmpty(cleanApproved.archiveId, existingDoc.archiveId) || '',
          archiveUrl: pickNonEmpty(cleanApproved.archiveUrl, existingDoc.archiveUrl) || '',
          archiveDownloadUrl: pickNonEmpty(cleanApproved.archiveDownloadUrl, existingDoc.archiveDownloadUrl),
          originalFileName: pickNonEmpty(cleanApproved.originalFileName, existingDoc.originalFileName),
          fileHash: pickNonEmpty(cleanApproved.fileHash, existingDoc.fileHash),
          visualHash: pickNonEmpty(cleanApproved.visualHash, existingDoc.visualHash),
          pageVisualHashes:
            Array.isArray(cleanApproved.pageVisualHashes) && cleanApproved.pageVisualHashes.some(Boolean)
              ? cleanApproved.pageVisualHashes
              : existingDoc.pageVisualHashes,
          pageCount:
            typeof cleanApproved.pageCount === 'number' && cleanApproved.pageCount > 0
              ? cleanApproved.pageCount
              : existingDoc.pageCount,
          canonicalMemoDigits: pickNonEmpty(cleanApproved.canonicalMemoDigits, existingDoc.canonicalMemoDigits),
          contentSignature: pickNonEmpty(cleanApproved.contentSignature, existingDoc.contentSignature),
          createdAt:
            (existingDoc.createdAt && !isNaN(Date.parse(existingDoc.createdAt)) ? existingDoc.createdAt : null) ||
            (cleanApproved.createdAt && !isNaN(Date.parse(cleanApproved.createdAt))
              ? cleanApproved.createdAt
              : new Date().toISOString())
        };
      } else {
        updated = [cleanApproved, ...prev];
      }
      try {
        localStorage.setItem('audit_criteria_documents', JSON.stringify(stripFileDataFromDocs(updated)));
      } catch (e) {}
      return updated;
    });
  };

  // Whitelisted Emails State (Sync with localStorage & Supabase)
  const [whitelistedEmails, setWhitelistedEmails] = useState<string[]>(() => {
    const saved = localStorage.getItem('audit_doc_whitelisted_emails');
    if (saved) {
      try { 
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((e: string) => e.toLowerCase() !== 'approved.auditor@gmail.com');
        }
      } catch (e) {}
    }
    return [];
  });

  // Uploader Emails State (Subset of whitelistedEmails authorized by Admin to upload documents)
  const [uploaderEmails, setUploaderEmails] = useState<string[]>(() => {
    const saved = localStorage.getItem('audit_doc_uploader_emails');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return Array.from(new Set(parsed.map((e: string) => String(e).trim().toLowerCase()).filter(Boolean)));
        }
      } catch (e) {}
    }
    return [];
  });
  const [auditRegisterEmails, setAuditRegisterEmails] = useState<string[]>(() => {
    const saved = localStorage.getItem('audit_doc_audit_register_emails');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return Array.from(new Set(parsed.map((e: string) => String(e).trim().toLowerCase()).filter(Boolean)));
        }
      } catch (e) {}
    }
    return [];
  });
  const [showOnlyUnreviewedUploaderDocs, setShowOnlyUnreviewedUploaderDocs] = useState<boolean>(false);

  // Verified Session logged-in email (strictly from Supabase Google Auth)
  const sessionUserEmail = useMemo(() => {
    return userEmail ? userEmail.trim().toLowerCase() : '';
  }, [userEmail]);

  // Active Current User Gmail State (strictly bound to verified session email)
  const [currentUserEmail, setCurrentUserEmail] = useState<string>(() => {
    return userEmail ? userEmail.trim().toLowerCase() : '';
  });

  useEffect(() => {
    if (userEmail) {
      const clean = userEmail.trim().toLowerCase();
      localStorage.setItem('audit_doc_logged_in_user_email', clean);
      setCurrentUserEmail(clean);
    } else if (!isAuthChecking) {
      localStorage.removeItem('audit_doc_logged_in_user_email');
      localStorage.removeItem('audit_doc_current_user_email');
      setCurrentUserEmail('');
    }
  }, [userEmail, isAuthChecking]);

  useEffect(() => {
    if (sessionUserEmail && isValidIdentifier(sessionUserEmail)) {
      localStorage.setItem('audit_doc_current_user_email', sessionUserEmail);
      const isW = whitelistedEmails.some(e => e.toLowerCase() === sessionUserEmail);
      recordVisitorLog(sessionUserEmail, isW);
    }
  }, [sessionUserEmail, whitelistedEmails]);

  // Demo / Subscription / Admin State
  const [isSubscribed, setIsSubscribed] = useState<boolean>(() => {
    return localStorage.getItem('audit_doc_is_subscribed') === 'true';
  });
  const [demoAdmin, setDemoAdmin] = useState<boolean>(false);
  const effectiveAdmin = isAdmin || demoAdmin;

  // Listen for Escape key on Vault Duplicate Audit Modal (only when side-by-side comparison modal isn't open on top)
  useEffect(() => {
    if (!showVaultDuplicateAuditModal) return;
    const handleEscAudit = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !fixTitleComparisonPair) {
        setShowVaultDuplicateAuditModal(false);
      }
    };
    window.addEventListener('keydown', handleEscAudit);
    return () => window.removeEventListener('keydown', handleEscAudit);
  }, [showVaultDuplicateAuditModal, fixTitleComparisonPair]);

  useEffect(() => {
    return () => {
      if (vaultBackfillAbortRef.current) {
        vaultBackfillAbortRef.current.abort();
        vaultBackfillAbortRef.current = null;
      }
    };
  }, []);

  const vaultBackfillSummary = useMemo(() => {
    const realDocs = documents.filter(d => d && d.id && !DEMO_DOC_IDS.includes(d.id));
    let skipMap: Record<string, number> = {};
    try {
      const raw = localStorage.getItem(VAULT_BACKFILL_SKIP_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') skipMap = parsed;
      }
    } catch {}

    let protectedCount = 0;
    let pendingCount = 0;
    let skippedCount = 0;
    for (const d of realDocs) {
      const hasVisual = Boolean(d.visualHash);
      const hasFileHash = Boolean(d.fileHash);
      const hint = `${d.originalFileName || ''} ${d.archiveDownloadUrl || ''}`.toLowerCase();
      const isExplicitImage = /\.(jpg|jpeg|png|webp|gif)(?:[?#]|$)/i.test(hint);
      const hasPageHashes = Array.isArray(d.pageVisualHashes) && d.pageVisualHashes.some(Boolean);
      const needsPageIndex = !isExplicitImage && !hasPageHashes;
      if (hasVisual && hasFileHash && !needsPageIndex) {
        protectedCount += 1;
        continue;
      }
      const hasSource = Boolean(
        extractCleanId(d.archiveId || '') || d.archiveDownloadUrl || sessionPreviewMap[d.id] || d.fileData
      );
      if (!hasSource) {
        if ((hasVisual || hasFileHash) && !needsPageIndex) protectedCount += 1;
        continue;
      }
      if (skipMap[d.id]) {
        skippedCount += 1;
      } else {
        pendingCount += 1;
      }
    }
    return {
      totalRealDocs: realDocs.length,
      protectedCount,
      pendingCount,
      skippedCount
    };
  }, [documents, sessionPreviewMap, vaultBackfillSkipNonce]);

  const blobToDataUrlClient = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(blob);
    });

  const fetchVaultDocForBackfill = async (
    doc: ExtendedArchiveDoc,
    signal: AbortSignal
  ): Promise<{ dataUrl: string; mimeType: string } | null> => {
    const localData = sessionPreviewMap[doc.id] || doc.fileData || '';
    if (localData && localData.startsWith('data:')) {
      const mimeMatch = localData.match(/^data:([^;]+);/i);
      return {
        dataUrl: localData,
        mimeType: mimeMatch ? mimeMatch[1] : 'application/pdf'
      };
    }

    const cleanId = extractCleanId(doc.archiveId || '');
    const rawDownloadUrl = doc.archiveDownloadUrl || '';
    const originalFileName = doc.originalFileName || '';
    if (!cleanId && !rawDownloadUrl) return null;

    const MAX_BACKFILL_BYTES = 18 * 1024 * 1024;
    const inferMime = (respMime: string): string => {
      const low = (respMime || '').toLowerCase();
      if (low && low !== 'application/octet-stream') return low;
      const hint = `${originalFileName} ${rawDownloadUrl}`.toLowerCase();
      if (hint.includes('.pdf')) return 'application/pdf';
      if (hint.includes('.png')) return 'image/png';
      if (hint.includes('.webp')) return 'image/webp';
      if (hint.includes('.gif')) return 'image/gif';
      return 'image/jpeg';
    };

    const tryFetchBlob = async (url: string, timeoutMs: number): Promise<Blob | null> => {
      const reqCtrl = new AbortController();
      const onParentAbort = () => reqCtrl.abort();
      signal.addEventListener('abort', onParentAbort, { once: true });
      const timer = setTimeout(() => reqCtrl.abort(), timeoutMs);
      try {
        const resp = await fetch(url, { signal: reqCtrl.signal, cache: 'no-store' });
        if (!resp.ok) return null;
        const cType = (resp.headers.get('content-type') || '').toLowerCase();
        if (cType.includes('text/html') || cType.includes('application/json')) return null;
        const blob = await resp.blob();
        if (!blob || blob.size === 0 || blob.size > MAX_BACKFILL_BYTES) return null;
        return blob;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', onParentAbort);
      }
    };

    let resolvedBlob: Blob | null = null;
    const directCandidate =
      rawDownloadUrl && /^https:\/\/(?:[a-z0-9-]+\.)*archive\.org\//i.test(rawDownloadUrl)
        ? rawDownloadUrl
        : cleanId && originalFileName
        ? `https://archive.org/download/${encodeURIComponent(cleanId)}/${encodeURIComponent(originalFileName)}`
        : '';

    if (directCandidate) {
      resolvedBlob = await tryFetchBlob(directCandidate, 12000);
    }

    if (!resolvedBlob && !signal.aborted) {
      const proxyUrl = `/api/agent/download-document?archiveId=${encodeURIComponent(cleanId)}&fileName=${encodeURIComponent(originalFileName)}&downloadUrl=${encodeURIComponent(rawDownloadUrl)}`;
      resolvedBlob = await tryFetchBlob(proxyUrl, 20000);
    }

    if (!resolvedBlob || signal.aborted) return null;
    const dataUrl = await blobToDataUrlClient(resolvedBlob).catch(() => '');
    if (!dataUrl || !dataUrl.startsWith('data:')) return null;
    return {
      dataUrl,
      mimeType: inferMime(resolvedBlob.type)
    };
  };

  const handleStopVaultBackfill = () => {
    if (vaultBackfillAbortRef.current) {
      vaultBackfillAbortRef.current.abort();
      vaultBackfillAbortRef.current = null;
    }
  };

  useEffect(() => {
    onVaultBackfillOverlayChange?.({
      isRunning: vaultBackfillStatus.isRunning,
      isModalOpen: showVaultDuplicateAuditModal,
      processed: vaultBackfillStatus.processed,
      total: vaultBackfillStatus.total,
      enrichedCount: vaultBackfillStatus.enrichedCount,
      currentTitle: vaultBackfillStatus.currentTitle,
      message: vaultBackfillStatus.message
    });
  }, [
    vaultBackfillStatus.isRunning,
    vaultBackfillStatus.processed,
    vaultBackfillStatus.total,
    vaultBackfillStatus.enrichedCount,
    vaultBackfillStatus.currentTitle,
    vaultBackfillStatus.message,
    showVaultDuplicateAuditModal,
    onVaultBackfillOverlayChange
  ]);

  useEffect(() => {
    const handleOpenBackfillModal = () => {
      if (!effectiveAdmin) return;
      setShowVaultDuplicateAuditModal(true);
    };
    const handleStopBackfillEvent = () => {
      handleStopVaultBackfill();
    };
    window.addEventListener('vault-backfill-open-modal', handleOpenBackfillModal);
    window.addEventListener('vault-backfill-stop', handleStopBackfillEvent);
    return () => {
      window.removeEventListener('vault-backfill-open-modal', handleOpenBackfillModal);
      window.removeEventListener('vault-backfill-stop', handleStopBackfillEvent);
    };
  }, [effectiveAdmin]);

  const handleStartVaultBackfill = async (includePreviouslySkipped = false) => {
    if (!effectiveAdmin || vaultBackfillStatus.isRunning) return;

    let skipMap: Record<string, number> = {};
    if (!includePreviouslySkipped) {
      try {
        const raw = localStorage.getItem(VAULT_BACKFILL_SKIP_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') skipMap = parsed;
        }
      } catch {}
    } else {
      try {
        localStorage.removeItem(VAULT_BACKFILL_SKIP_KEY);
      } catch {}
      setVaultBackfillSkipNonce(n => n + 1);
    }

    const persistEnrichedDoc = async (mergedDoc: ExtendedArchiveDoc) => {
      const { fileData: _omitFileData, ...restDoc } = mergedDoc;
      const lightweightDoc = mergedDoc.archiveId ? restDoc : mergedDoc;
      if (isSupabaseConfigured) {
        try {
          await supabase.from('settlement_entries').upsert({
            id: lightweightDoc.id,
            content: JSON.stringify(lightweightDoc),
            created_at: lightweightDoc.createdAt || new Date().toISOString()
          });
        } catch (err) {
          console.warn('Backfill Supabase upsert skipped:', lightweightDoc.id, err);
        }
      }
      try {
        await fetch('/api/admin/documents', {
          method: 'POST',
          headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ doc: lightweightDoc })
        });
      } catch {}
    };

    const applyAdditiveFingerprintUpdate = (
      docId: string,
      patch: { fileHash?: string; visualHash?: string; pageVisualHashes?: string[]; pageCount?: number; canonicalMemoDigits?: string }
    ): ExtendedArchiveDoc | null => {
      let updatedTarget: ExtendedArchiveDoc | null = null;
      setDocuments(prev => {
        const idx = prev.findIndex(d => d.id === docId);
        if (idx < 0) return prev;
        const current = prev[idx];
        const existingPageHashes =
          Array.isArray(current.pageVisualHashes) && current.pageVisualHashes.some(Boolean)
            ? current.pageVisualHashes
            : undefined;
        const patchPageHashes =
          Array.isArray(patch.pageVisualHashes) && patch.pageVisualHashes.some(Boolean)
            ? patch.pageVisualHashes
            : undefined;
        const nextDoc: ExtendedArchiveDoc = {
          ...current,
          fileHash: current.fileHash || patch.fileHash || undefined,
          visualHash: current.visualHash || patch.visualHash || undefined,
          pageVisualHashes: existingPageHashes || patchPageHashes || undefined,
          pageCount: current.pageCount || patch.pageCount || undefined,
          canonicalMemoDigits:
            current.canonicalMemoDigits ||
            patch.canonicalMemoDigits ||
            extractCanonicalMemoDigits(current.memoNo || '') ||
            undefined
        };
        updatedTarget = nextDoc;
        const nextList = [...prev];
        nextList[idx] = nextDoc;
        try {
          localStorage.setItem('audit_criteria_documents', JSON.stringify(stripFileDataFromDocs(nextList)));
        } catch {}
        return nextList;
      });
      return updatedTarget;
    };

    const realDocs = documents.filter(d => d && d.id && !DEMO_DOC_IDS.includes(d.id));
    const needsDocBackfill = (d: ExtendedArchiveDoc): boolean => {
      if (!d.fileHash || !d.visualHash) return true;
      const hint = `${d.originalFileName || ''} ${d.archiveDownloadUrl || ''}`.toLowerCase();
      const isExplicitImage = /\.(jpg|jpeg|png|webp|gif)(?:[?#]|$)/i.test(hint);
      const hasPageHashes = Array.isArray(d.pageVisualHashes) && d.pageVisualHashes.some(Boolean);
      return !isExplicitImage && !hasPageHashes;
    };

    // ধাপ ১: ০-নেটওয়ার্ক লোকাল মেমো ক্যানোনিকালাইজেশন (যেসব নথিতে memoNo আছে কিন্তু canonicalMemoDigits নেই)
    let memoCanonicalCount = 0;
    for (const d of realDocs) {
      if (d.memoNo && !d.canonicalMemoDigits) {
        const canon = extractCanonicalMemoDigits(d.memoNo);
        if (canon) {
          const updatedDoc = applyAdditiveFingerprintUpdate(d.id, { canonicalMemoDigits: canon });
          if (updatedDoc && !needsDocBackfill(d)) {
            void persistEnrichedDoc(updatedDoc);
          }
          memoCanonicalCount += 1;
        }
      }
    }

    const targets = realDocs.filter(d => {
      if (!needsDocBackfill(d)) return false;
      if (!includePreviouslySkipped && skipMap[d.id]) return false;
      return Boolean(
        extractCleanId(d.archiveId || '') || d.archiveDownloadUrl || sessionPreviewMap[d.id] || d.fileData
      );
    });

    if (targets.length === 0) {
      setVaultBackfillStatus({
        isRunning: false,
        processed: 0,
        total: 0,
        enrichedCount: memoCanonicalCount,
        skippedCount: 0,
        currentTitle: '',
        message:
          memoCanonicalCount > 0
            ? `✅ ${toBengaliDigits(memoCanonicalCount)}টি নথির স্মারক সংখ্যা হালনাগাদ হয়েছে; বাকি সব নথি ইতোমধ্যেই ভিজ্যুয়াল/ফাইল হ্যাশে সুরক্ষিত রয়েছে।`
            : '✅ ভল্টের সকল পাঠযোগ্য নথি ইতোমধ্যেই ২৫৬-বিট ভিজ্যুয়াল ও SHA-256 ফিঙ্গারপ্রিন্ট দ্বারা সুরক্ষিত রয়েছে।',
        error: null
      });
      return;
    }

    const controller = new AbortController();
    vaultBackfillAbortRef.current = controller;
    let enrichedCount = 0;
    let skippedCount = 0;

    setVaultBackfillStatus({
      isRunning: true,
      processed: 0,
      total: targets.length,
      enrichedCount: 0,
      skippedCount: 0,
      currentTitle: targets[0]?.title || '',
      message: null,
      error: null
    });

    try {
      for (let i = 0; i < targets.length; i++) {
        if (controller.signal.aborted) break;
        const target = targets[i];

        setVaultBackfillStatus(prev => ({
          ...prev,
          isRunning: true,
          processed: i,
          total: targets.length,
          enrichedCount,
          skippedCount,
          currentTitle: target.title || target.originalFileName || `নথি #${toBengaliDigits(i + 1)}`
        }));

        const fetched = await fetchVaultDocForBackfill(target, controller.signal);
        if (controller.signal.aborted) break;

        if (fetched && fetched.dataUrl) {
          const nextFileHash = target.fileHash || (await computeFileContentHash(fetched.dataUrl));
          const hasExistingPageHashes =
            Array.isArray(target.pageVisualHashes) && target.pageVisualHashes.some(Boolean);
          const computedPages = !hasExistingPageHashes
            ? await computeAllPdfPageVisualHashes(fetched.dataUrl, fetched.mimeType)
            : target.pageVisualHashes!;
          const nextPageVisualHashes =
            Array.isArray(computedPages) && computedPages.some(Boolean)
              ? computedPages
              : target.visualHash
              ? [target.visualHash]
              : [];
          const nextVisualHash =
            target.visualHash || nextPageVisualHashes.find(Boolean) || '';
          const nextPageCount =
            target.pageCount ||
            (await getDocumentPageCount(fetched.dataUrl, fetched.mimeType)) ||
            (nextPageVisualHashes.length > 0 ? nextPageVisualHashes.length : undefined);
          const nextCanon =
            target.canonicalMemoDigits || extractCanonicalMemoDigits(target.memoNo || '') || undefined;

          if (nextFileHash || nextVisualHash || nextPageVisualHashes.some(Boolean) || nextPageCount) {
            const mergedDoc = applyAdditiveFingerprintUpdate(target.id, {
              fileHash: nextFileHash || undefined,
              visualHash: nextVisualHash || undefined,
              pageVisualHashes: nextPageVisualHashes.some(Boolean) ? nextPageVisualHashes : undefined,
              pageCount: nextPageCount,
              canonicalMemoDigits: nextCanon
            });
            if (mergedDoc) {
              await persistEnrichedDoc(mergedDoc);
              enrichedCount += 1;
            }
          } else {
            skipMap[target.id] = Date.now();
            skippedCount += 1;
          }
        } else {
          skipMap[target.id] = Date.now();
          skippedCount += 1;
        }

        try {
          localStorage.setItem(VAULT_BACKFILL_SKIP_KEY, JSON.stringify(skipMap));
        } catch {}

        setVaultBackfillStatus(prev => ({
          ...prev,
          processed: i + 1,
          enrichedCount,
          skippedCount
        }));
        setVaultBackfillSkipNonce(n => n + 1);

        if (!controller.signal.aborted && i < targets.length - 1) {
          await new Promise<void>(resolve => {
            const onAbort = () => {
              clearTimeout(t);
              resolve();
            };
            const t = setTimeout(() => {
              controller.signal.removeEventListener('abort', onAbort);
              resolve();
            }, 450);
            controller.signal.addEventListener('abort', onAbort, { once: true });
          });
        }
      }
    } finally {
      const wasAborted = controller.signal.aborted;
      vaultBackfillAbortRef.current = null;
      setVaultBackfillSkipNonce(n => n + 1);
      setVaultBackfillStatus(prev => ({
        ...prev,
        isRunning: false,
        currentTitle: '',
        message: wasAborted
          ? `⏸️ ব্যাকফিল বিরতি দেওয়া হয়েছে — এ পর্যন্ত ${toBengaliDigits(enrichedCount)}টি নথিতে ফিঙ্গারপ্রিন্ট যুক্ত হয়েছে (বাকিগুলো পরে যেকোনো সময় চালানো যাবে)।`
          : `✅ ব্যাকফিল সম্পন্ন: ${toBengaliDigits(enrichedCount)}টি নথিতে নতুন ফিঙ্গারপ্রিন্ট যুক্ত হয়েছে${skippedCount > 0 ? ` (${toBengaliDigits(skippedCount)}টি বড়/অপ্রাপ্য ফাইল স্কিপ করা হয়েছে)` : ''}।`
      }));
    }
  };

  // Active Single Session Lock State & Functions
  const [sessionLockedNotice, setSessionLockedNotice] = useState<string | null>(null);
  const [downloadQuotaNotice, setDownloadQuotaNotice] = useState<{ planName: string; limit: number } | null>(null);

  const canArchiveGoBack = Boolean(
    downloadQuotaNotice ||
    sessionLockedNotice ||
    feedbackDoc ||
    showAddModal ||
    showPendingModal ||
    showUnlockModal ||
    showAiAskModal ||
    selectedDoc ||
    (showAgentModal && !isAgentModalMinimized) ||
    showTrafficPage ||
    (restrictBackToArchive && (searchTerm.trim() !== '' || activeCategory !== 'সকল'))
  );

  useEffect(() => {
    onCanGoBackChange?.(isArchiveVisible && canArchiveGoBack);
  }, [isArchiveVisible, canArchiveGoBack, onCanGoBackChange]);

  useEffect(() => {
    return () => {
      onCanGoBackChange?.(false);
    };
  }, [onCanGoBackChange]);

  useEffect(() => {
    const handleAppGoBack = (e: Event) => {
      if (!isArchiveVisible) {
        if (showPendingModal) {
          e.preventDefault();
          setShowPendingModal(false);
        }
        return;
      }
      if (downloadQuotaNotice) {
        e.preventDefault();
        setDownloadQuotaNotice(null);
      } else if (sessionLockedNotice) {
        e.preventDefault();
        setSessionLockedNotice(null);
      } else if (feedbackDoc) {
        e.preventDefault();
        setFeedbackDoc(null);
      } else if (showAddModal) {
        e.preventDefault();
        setShowAddModal(false);
        setEditingDoc(null);
      } else if (showPendingModal) {
        e.preventDefault();
        setShowPendingModal(false);
      } else if (showUnlockModal) {
        e.preventDefault();
        setShowUnlockModal(false);
      } else if (showAiAskModal) {
        e.preventDefault();
        setShowAiAskModal(false);
      } else if (selectedDoc) {
        e.preventDefault();
        setSelectedDoc(null);
      } else if (showAgentModal && !isAgentModalMinimized) {
        e.preventDefault();
        if (isAgentUploadActiveRef.current) {
          setIsAgentModalMinimized(true);
        } else {
          setIsAgentModalMinimized(false);
          setShowAgentModal(false);
        }
      } else if (showTrafficPage) {
        e.preventDefault();
        setShowTrafficPage(false);
      } else if (restrictBackToArchive && searchTerm.trim() !== '') {
        e.preventDefault();
        setSearchTerm('');
      } else if (restrictBackToArchive && activeCategory !== 'সকল') {
        e.preventDefault();
        setActiveCategory('সকল');
      }
    };
    window.addEventListener('app:goback', handleAppGoBack);
    return () => window.removeEventListener('app:goback', handleAppGoBack);
  }, [
    isArchiveVisible,
    downloadQuotaNotice,
    sessionLockedNotice,
    feedbackDoc,
    showAddModal,
    showPendingModal,
    showUnlockModal,
    showAiAskModal,
    selectedDoc,
    showAgentModal,
    isAgentModalMinimized,
    showTrafficPage,
    restrictBackToArchive,
    searchTerm,
    activeCategory
  ]);

  const getSessionToken = () => {
    let tok = sessionStorage.getItem('audit_active_session_token');
    if (!tok) {
      tok = 'st_' + Math.random().toString(36).substring(2, 11) + '_' + Date.now();
      sessionStorage.setItem('audit_active_session_token', tok);
    }
    return tok;
  };

  const registerActiveSession = async (email: string) => {
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !isValidIdentifier(trimmed)) return;
    const token = getSessionToken();

    try {
      await fetch('/api/user/active-session', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ email: trimmed, sessionToken: token, action: 'register' })
      });
    } catch (e) {}

    try {
      await supabase.from('settlement_entries').upsert({
        id: 'session_' + trimmed,
        content: JSON.stringify({ token, timestamp: Date.now() }),
        created_at: new Date().toISOString()
      });
    } catch (e) {}
  };

  useEffect(() => {
    const trimmedEmail = currentUserEmail ? currentUserEmail.trim().toLowerCase() : '';
    if (!trimmedEmail || !isValidIdentifier(trimmedEmail) || effectiveAdmin || !isArchiveVisible) {
      return;
    }

    const token = getSessionToken();

    // Register active session when email is set
    registerActiveSession(trimmedEmail);

    const checkActiveSession = async () => {
      let isValid = true;

      // Check Supabase active session directly
      try {
        const { data } = await supabase
          .from('settlement_entries')
          .select('content')
          .eq('id', 'session_' + trimmedEmail)
          .single();

        if (data && data.content) {
          let parsed: any = null;
          try { parsed = typeof data.content === 'string' ? JSON.parse(data.content) : data.content; } catch(e) {}
          if (parsed && parsed.token && parsed.token !== token) {
            isValid = false;
          }
        }
      } catch (e) {}

      if (!isValid) {
        // Terminate local session
        setCurrentUserEmail('');
        localStorage.removeItem('audit_doc_current_user_email');
        setSessionLockedNotice(`⚠️ অন্য একটি ডিভাইস বা ব্রাউজার থেকে এই জিমেইল (${trimmedEmail}) দিয়ে নতুন সেশন শুরু করার কারণে আপনার এই বর্তমান সেশনটি স্বয়ংক্রিয়ভাবে বন্ধ করা হয়েছে।`);
      }
    };

    const intervalId = setInterval(checkActiveSession, 4000);

    const handleFocus = () => {
      checkActiveSession();
    };
    window.addEventListener('focus', handleFocus);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
    };
  }, [currentUserEmail, effectiveAdmin, isArchiveVisible]);

  useEffect(() => {
    localStorage.setItem('audit_doc_whitelisted_emails', JSON.stringify(whitelistedEmails));
  }, [whitelistedEmails]);

  // Custom bKash Personal Payment Number State
  const [paymentNumber, setPaymentNumber] = useState<string>(() => {
    return localStorage.getItem('audit_doc_payment_number') || DEFAULT_BKASH_NUMBER;
  });

  useEffect(() => {
    fetchBkashNumber().then(num => {
      if (num) {
        setPaymentNumber(num);
        localStorage.setItem('audit_doc_payment_number', num);
      }
    });
  }, []);

  const handleUpdatePaymentNumber = async (num: string) => {
    const trimmed = num.trim();
    if (!trimmed) return;
    setPaymentNumber(trimmed);
    localStorage.setItem('audit_doc_payment_number', trimmed);
    await saveBkashNumber(trimmed);

    fetch('/api/admin/whatsapp-number', {
      method: 'POST',
      headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ whatsappNumber: trimmed })
    }).catch(() => {});
  };

  useEffect(() => {
    localStorage.setItem('audit_doc_payment_number', paymentNumber);
  }, [paymentNumber]);

  // Access check strictly based on verified active single-device Google session email or active bKash subscription
  const activeSessionEmail = effectiveAdmin
    ? sessionUserEmail
    : sessionLockedNotice
    ? ''
    : currentUserEmail;

  const isWhitelisted = useMemo(() => {
    if (!activeSessionEmail) return false;
    return whitelistedEmails.some(e => e.toLowerCase() === activeSessionEmail);
  }, [activeSessionEmail, whitelistedEmails]);

  const isEffectiveUploader = useMemo(() => {
    if (effectiveAdmin || !activeSessionEmail || !isWhitelisted) return false;
    return uploaderEmails.some(e => e.toLowerCase() === activeSessionEmail);
  }, [effectiveAdmin, activeSessionEmail, isWhitelisted, uploaderEmails]);

  const unreviewedUploaderDocsCount = useMemo(() => {
    return documents.filter(d => d.uploadedByRole === 'uploader' && d.uploaderReviewedByAdmin === false).length;
  }, [documents]);

  useEffect(() => {
    if (showOnlyUnreviewedUploaderDocs && unreviewedUploaderDocsCount === 0) {
      setShowOnlyUnreviewedUploaderDocs(false);
    }
  }, [showOnlyUnreviewedUploaderDocs, unreviewedUploaderDocsCount]);

  useEffect(() => {
    localStorage.setItem('audit_doc_uploader_emails', JSON.stringify(uploaderEmails));
  }, [uploaderEmails]);

  const activeSubscription = useMemo(() => {
    if (!activeSessionEmail) return null;
    return getActiveSubscriptionForEmail(activeSessionEmail, userSubscriptions);
  }, [activeSessionEmail, userSubscriptions]);

  const activeTrafficIdentity = useMemo(
    () => ({
      email: activeSessionEmail || sessionUserEmail || undefined,
      isAdmin: effectiveAdmin
    }),
    [activeSessionEmail, sessionUserEmail, effectiveAdmin]
  );

  // Record cloud-synced visit once per session (supports both Gmail users & Guest visitors)
  useEffect(() => {
    if (isAuthChecking) return;
    if (sessionUserEmail && isValidIdentifier(sessionUserEmail)) {
      recordTrafficVisit({ email: sessionUserEmail, isAdmin: effectiveAdmin });
    } else {
      recordTrafficVisit({ isAdmin: false });
    }
  }, [isAuthChecking, sessionUserEmail, effectiveAdmin]);

  // Check unseen new Free (non-paid, non-whitelisted) traffic badge for Admin
  useEffect(() => {
    if (!effectiveAdmin || showTrafficPage) return;
    let cancelled = false;
    fetchAllTrafficRecords()
      .then(all => {
        if (cancelled) return;
        const lastSeenAt = getAdminTrafficLastSeenAt();
        const unseenFree = all.filter(rec => {
          const st = classifyTrafficUser(rec, {
            whitelistedEmails,
            userSubscriptions,
            adminEmail: sessionUserEmail || undefined
          });
          if (st !== 'free') return false;
          return lastSeenAt === 0 || rec.lastSeenAt > lastSeenAt;
        }).length;
        setNewFreeTrafficCount(unseenFree);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [effectiveAdmin, showTrafficPage, whitelistedEmails, userSubscriptions, sessionUserEmail]);

  const pendingPaymentRequest = useMemo(() => {
    if (!sessionUserEmail) return null;
    return paymentRequests.find(
      r => r.email.trim().toLowerCase() === sessionUserEmail && r.status === 'pending'
    ) || null;
  }, [sessionUserEmail, paymentRequests]);

  const lastRejectedRequest = useMemo(() => {
    if (!sessionUserEmail) return null;
    return paymentRequests.find(
      r => r.email.trim().toLowerCase() === sessionUserEmail && r.status === 'rejected'
    ) || null;
  }, [sessionUserEmail, paymentRequests]);

  const pendingPaymentsCount = useMemo(() => {
    return paymentRequests.filter(r => r.status === 'pending').length;
  }, [paymentRequests]);

  const isFullyUnlocked = effectiveAdmin || isSubscribed || isWhitelisted || Boolean(activeSubscription);

  const isFreeSubscribed = useMemo(() => {
    const clean = (activeSessionEmail || sessionUserEmail || '').trim().toLowerCase();
    if (!clean) return false;
    return isEmailFreeSubscribed(clean, freeSubscribers);
  }, [activeSessionEmail, sessionUserEmail, freeSubscribers]);

  const userBookmarkedDocIds = useMemo(() => {
    const clean = (activeSessionEmail || sessionUserEmail || '').trim().toLowerCase();
    if (!clean) return new Set<string>();
    return new Set(getBookmarksForEmail(clean, freeSubscribers));
  }, [activeSessionEmail, sessionUserEmail, freeSubscribers]);

  const handleActivateFreeSubscription = async () => {
    const clean = (activeSessionEmail || sessionUserEmail || '').trim().toLowerCase();
    if (!clean) return;
    const updated = await registerOrTouchFreeSubscriber(clean, freeSubscribers);
    setFreeSubscribers(updated);
  };

  const handleToggleBookmark = async (docId: string) => {
    const clean = (activeSessionEmail || sessionUserEmail || '').trim().toLowerCase();
    if (!clean) {
      setUnlockContext('view');
      setModalInitialTab(lockMode === 'paid_bkash' ? 'gmail' : 'free');
      setShowUnlockModal(true);
      return;
    }
    const updated = await toggleSubscriberBookmark(clean, docId, freeSubscribers);
    setFreeSubscribers(updated);
  };

  const shouldShowVaultAds = Boolean(
    isArchiveVisible &&
      !effectiveAdmin &&
      !isSubscribed &&
      !isWhitelisted &&
      !activeSubscription &&
      adsenseSettings.enabled &&
      /^ca-pub-\d{10,20}$/.test((adsenseSettings.clientId || '').trim())
  );

  // Auto-register verified Google sign-in visitors as Free Subscribers (when hybrid or free_subscribe is active)
  useEffect(() => {
    if (isAuthChecking || effectiveAdmin) return;
    const clean = (sessionUserEmail || '').trim().toLowerCase();
    if (!clean || !isValidIdentifier(clean)) return;
    if (lockMode === 'paid_bkash') return;
    if (autoRegisteredEmailRef.current === clean) return;
    autoRegisteredEmailRef.current = clean;
    void registerOrTouchFreeSubscriber(clean, freeSubscribers)
      .then(updated => setFreeSubscribers(updated))
      .catch(() => {});
  }, [isAuthChecking, effectiveAdmin, sessionUserEmail, lockMode]);

  // Deep link (/circular/:docId or ?doc=:docId) resolver & browser title/URL sync
  useEffect(() => {
    if (!documents.length) return;
    let targetDocId = (initialCircularId || '').trim();
    if (!targetDocId && typeof window !== 'undefined') {
      const pathMatch = window.location.pathname.match(/^\/circular\/([^/?#]+)/i);
      if (pathMatch && pathMatch[1]) {
        targetDocId = decodeURIComponent(pathMatch[1]);
      } else {
        const params = new URLSearchParams(window.location.search);
        const queryDoc = params.get('doc');
        if (queryDoc) targetDocId = queryDoc.trim();
      }
    }
    if (!targetDocId || deepLinkHandledRef.current === targetDocId) return;
    const found = documents.find(d => d.id === targetDocId || extractCleanId(d.archiveId) === targetDocId);
    if (found) {
      deepLinkHandledRef.current = targetDocId;
      setSelectedDoc(found);
    }
  }, [documents, initialCircularId]);

  useEffect(() => {
    if (!isArchiveVisible || typeof window === 'undefined') return;
    try {
      if (selectedDoc) {
        document.title = `${selectedDoc.title} — সরকারি অডিট সার্কুলার ও গেজেট ভল্ট`;
        const targetPath = `/circular/${encodeURIComponent(selectedDoc.id)}`;
        if (window.location.pathname !== targetPath) {
          window.history.replaceState(null, '', targetPath);
        }
      } else {
        document.title = 'স্মার্ট অডিট ক্রাইটেরিয়া — সরকারি অডিট সার্কুলার ও গেজেট ভল্ট';
        if (window.location.pathname.startsWith('/circular/')) {
          window.history.replaceState(null, '', '/');
        }
      }
    } catch {}
  }, [selectedDoc, isArchiveVisible]);

  const aiAskTier: 'admin' | 'unlocked' | 'free' = effectiveAdmin
    ? 'admin'
    : isFullyUnlocked
    ? 'unlocked'
    : 'free';
  const aiAskDailyLimit =
    aiAskTier === 'admin' ? null : aiAskTier === 'unlocked' ? AI_ASK_UNLOCKED_DAILY_LIMIT : AI_ASK_FREE_DAILY_LIMIT;
  const aiAskScopeKey = `${aiAskTier}:${(activeSessionEmail || sessionUserEmail || 'guest').toLowerCase()}`;
  const aiAskUsedToday = useMemo(
    () => (aiAskDailyLimit === null ? 0 : readAiAskDailyUsed(aiAskScopeKey)),
    [aiAskDailyLimit, aiAskScopeKey, aiAskQuotaTick]
  );
  const aiAskRemainingToday =
    aiAskDailyLimit === null ? null : Math.max(0, aiAskDailyLimit - aiAskUsedToday);

  // Form state for document addition (Admin only)
  const [newDoc, setNewDoc] = useState({
    title: '',
    category: 'সার্কুলার' as ArchiveDoc['category'],
    archiveId: '',
    docDate: '',
    description: '',
    memoNo: '',
    authority: '',
    tags: ''
  });

  const [newDocFile, setNewDocFile] = useState<{
    file?: File;
    name: string;
    size: string;
    data: string;
    mimeType: string;
    fileHash?: string;
    visualHash?: string;
    pageVisualHashes?: string[];
    pageCount?: number;
    contentSignature?: string;
  } | null>(null);

  const [isAnalyzingAI, setIsAnalyzingAI] = useState(false);
  const [aiRetryNotice, setAiRetryNotice] = useState<AiRetryCountdownStatus | null>(null);
  const [aiSuccessMessage, setAiSuccessMessage] = useState<string | null>(null);
  const [aiWarningMessage, setAiWarningMessage] = useState<string | null>(null);
  const [aiDuplicateMatch, setAiDuplicateMatch] = useState<DuplicateMatchInfo | null>(null);
  const [ignoreDuplicateOverride, setIgnoreDuplicateOverride] = useState(false);
  const aiAbortRef = useRef<AbortController | null>(null);
  const aiRetrySkipRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const isActive = Boolean(effectiveAdmin && (isPublishing || isAnalyzingAI));
    const w = window as any;
    if (!(w.__auditAdminUploadLocks instanceof Set)) {
      w.__auditAdminUploadLocks = new Set<string>();
    }
    const locks: Set<string> = w.__auditAdminUploadLocks;
    const hadLock = locks.has('manual_upload');
    if (isActive) {
      locks.add('manual_upload');
    } else {
      locks.delete('manual_upload');
      if (hadLock && locks.size === 0) {
        window.dispatchEvent(new CustomEvent('admin-upload-finished'));
      }
    }
    return () => {
      if (locks.has('manual_upload')) {
        locks.delete('manual_upload');
        if (locks.size === 0) {
          window.dispatchEvent(new CustomEvent('admin-upload-finished'));
        }
      }
    };
  }, [effectiveAdmin, isPublishing, isAnalyzingAI]);

  const buildExistingDocsPayload = (): ExistingDocCheckItem[] => {
    const merged: ExistingDocCheckItem[] = [];
    const seen = new Set<string>();
    const add = (d: any, location: 'vault' | 'pending') => {
      const hasPageHashes = Array.isArray(d?.pageVisualHashes) && d.pageVisualHashes.some(Boolean);
      if (!d || (editingDoc && d.id === editingDoc.id) || (!d.title && !d.memoNo && !d.fileHash && !d.visualHash && !hasPageHashes)) return;
      const key = String(d.id || d.archiveId || `${location}_${d.title}_${d.memoNo}`);
      if (seen.has(key)) return;
      seen.add(key);
      merged.push({
        id: d.id,
        title: d.title,
        memoNo: d.memoNo,
        docDate: d.docDate,
        authority: d.authority,
        description: d.description,
        archiveId: d.archiveId,
        archiveUrl: d.archiveUrl,
        downloadUrl: d.archiveDownloadUrl,
        originalFileName: d.originalFileName,
        fileHash: d.fileHash,
        visualHash: d.visualHash,
        pageVisualHashes: hasPageHashes ? d.pageVisualHashes : undefined,
        canonicalMemoDigits: d.canonicalMemoDigits || extractCanonicalMemoDigits(d.memoNo || ''),
        contentSignature: d.contentSignature,
        location
      });
    };
    documents.forEach(d => add(d, 'vault'));
    try {
      const pendingSaved = JSON.parse(localStorage.getItem('pending_audit_documents') || '[]');
      if (Array.isArray(pendingSaved)) pendingSaved.forEach(d => add(d, 'pending'));
    } catch (e) {}
    return merged;
  };

  const handleDirectFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
    }
    aiRetrySkipRef.current = null;
    const controller = new AbortController();
    aiAbortRef.current = controller;

    const sizeStr = file.size > 1024 * 1024 
      ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` 
      : `${Math.round(file.size / 1024)} KB`;

    setAiRetryNotice(null);
    setAiSuccessMessage(null);
    setAiWarningMessage(null);
    setAiDuplicateMatch(null);
    setIgnoreDuplicateOverride(false);
    setIsAnalyzingAI(true);

    const processSelectedFile = async () => {
      try {
        let activeFile: File = file;
        let detectedMime = file.type || (file.name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
        let dataUrl = '';
        let displaySize = sizeStr;

        if (file.size > RAW_PASSTHROUGH_LIMIT_BYTES) {
          setAiWarningMessage('🗜️ ফাইলটি ৩.১ MB-এর বড় হওয়ায় স্বয়ংক্রিয়ভাবে কমপ্রেস করা হচ্ছে...');
          const parts = await prepareFileForUpload(file, (msg) => {
            if (!controller.signal.aborted) setAiWarningMessage(msg);
          });
          if (controller.signal.aborted) {
            setIsAnalyzingAI(false);
            return;
          }
          if (parts.length > 1) {
            setAiWarningMessage(
              `⚠️ এই PDF-টি অত্যন্ত বড় হওয়ায় স্বয়ংক্রিয়ভাবে ${toBengaliDigits(parts.length)}টি পর্বে বিভক্ত হয়েছে। একাধিক পর্ব একসাথে আপলোড করতে অনুগ্রহ করে "AI এজেন্ট" ট্যাব থেকে ফাইলটি নির্বাচন করুন।`
            );
            setIsAnalyzingAI(false);
            return;
          }
          const singlePart = parts[0];
          activeFile = singlePart.file;
          detectedMime = singlePart.mimeType;
          dataUrl = singlePart.dataUrl;
          const compressedSizeStr =
            singlePart.finalSizeBytes > 1024 * 1024
              ? `${(singlePart.finalSizeBytes / (1024 * 1024)).toFixed(1)} MB`
              : `${Math.round(singlePart.finalSizeBytes / 1024)} KB`;
          displaySize = `${sizeStr} → ${compressedSizeStr} (কমপ্রেসড)`;
          setAiWarningMessage(null);
        } else {
          dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = (err) => reject(err);
            reader.readAsDataURL(file);
          });
        }

        if (controller.signal.aborted) {
          setIsAnalyzingAI(false);
          return;
        }

        const [computedFileHash, computedPageVisualHashes, computedPageCount] = await Promise.all([
          computeFileContentHash(dataUrl),
          computeAllPdfPageVisualHashes(dataUrl, detectedMime),
          getDocumentPageCount(dataUrl, detectedMime)
        ]);
        const validPageHashes =
          Array.isArray(computedPageVisualHashes) && computedPageVisualHashes.some(Boolean)
            ? computedPageVisualHashes
            : undefined;
        const computedVisualHash = validPageHashes?.find(Boolean) || '';
        const resolvedDirectPageCount =
          computedPageCount || (validPageHashes ? validPageHashes.length : undefined);

        if (controller.signal.aborted) {
          setIsAnalyzingAI(false);
          return;
        }

        setNewDocFile({
          file: activeFile,
          name: activeFile.name,
          size: displaySize,
          data: dataUrl,
          mimeType: detectedMime,
          fileHash: computedFileHash || undefined,
          visualHash: computedVisualHash || undefined,
          pageVisualHashes: validPageHashes,
          pageCount: resolvedDirectPageCount
        });

        const cleanSlug = activeFile.name
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "_")
          .replace(/_+/g, "_")
          .slice(0, 30) || "doc";
        const autoId = `bd_audit_${cleanSlug}_${Date.now()}`;

        setNewDoc(prev => ({
          ...prev,
          archiveId: prev.archiveId && !prev.archiveId.startsWith('bd_audit_') ? prev.archiveId : autoId
        }));

        const pendingSavedForCheck = (() => {
          try {
            const raw = JSON.parse(localStorage.getItem('pending_audit_documents') || '[]');
            return Array.isArray(raw) ? raw : [];
          } catch {
            return [];
          }
        })();

        // Layer 1 Pre-AI Instant Fingerprint Shield (SHA-256 + page-by-page 256-bit Visual dHash — even if title/filename is completely different)
        if (computedFileHash || computedVisualHash || validPageHashes) {
          const preHashDup = checkIsDuplicate(
            {
              fileHash: computedFileHash || undefined,
              visualHash: computedVisualHash || undefined,
              pageVisualHashes: validPageHashes
            },
            documents,
            pendingSavedForCheck,
            editingDoc?.id
          );
          if (preHashDup.isDuplicate && preHashDup.matchedDoc) {
            setAiDuplicateMatch({
              isDuplicate: true,
              matchedId: preHashDup.matchedDoc.id,
              matchedTitle: preHashDup.matchedDoc.title || preHashDup.matchedDoc.memoNo || 'পূর্ববর্তী নথি',
              matchedMemoNo: preHashDup.matchedDoc.memoNo,
              matchedDocDate: preHashDup.matchedDoc.docDate,
              location: preHashDup.location || 'vault',
              similarityPercent: preHashDup.similarityPercent || 100,
              matchedPageNumber: preHashDup.matchedPageNumber,
              matchedTotalPages: preHashDup.matchedTotalPages,
              incomingPageNumber: preHashDup.incomingPageNumber,
              matchSource:
                computedFileHash &&
                preHashDup.matchedDoc.fileHash &&
                String(preHashDup.matchedDoc.fileHash).toLowerCase() === computedFileHash.toLowerCase()
                  ? 'file_hash'
                  : 'visual_hash',
              reason:
                preHashDup.reason ||
                'মূল ফাইলের ডিজিটাল বা ভিজ্যুয়াল ফিঙ্গারপ্রিন্ট পূর্ববর্তী নথির সাথে মিলে গেছে।'
            });
            setIgnoreDuplicateOverride(false);
            setIsAnalyzingAI(false);
            return;
          }
        }

        // AI Multimodal Document Reading & Content-based Duplicate Check (Auto-Retries on High Demand)
        try {
          const existingPayloadForDirect = buildExistingDocsPayload();
          const aiResult = await analyzeDocumentWithAIWithAutoRetry({
            fileBase64: dataUrl,
            fileName: activeFile.name,
            mimeType: detectedMime,
            visualHash: computedVisualHash || undefined,
            pageVisualHashes: validPageHashes,
            existingDocs: existingPayloadForDirect,
            signal: controller.signal,
            onRetryStatus: (st) => {
              if (!controller.signal.aborted) setAiRetryNotice(st);
            },
            registerSkipWait: (fn) => {
              aiRetrySkipRef.current = fn;
            }
          });

          if (controller.signal.aborted) return;

          if (aiResult.success && aiResult.data && aiResult.isAiAnalyzed) {
            const directContentSig = buildContentSignatureText(aiResult.data.contentSignature);
            const directCanonDigits = extractCanonicalMemoDigits(aiResult.data.memoNo || '');

            if (directContentSig) {
              setNewDocFile(prev => (prev ? { ...prev, contentSignature: directContentSig } : prev));
            }

            setNewDoc(prev => ({
              ...prev,
              title: aiResult.data!.title || prev.title,
              category: (aiResult.data!.category as any) || prev.category,
              authority: aiResult.data!.authority || prev.authority,
              memoNo: aiResult.data!.memoNo || prev.memoNo,
              docDate: aiResult.data!.docDate || prev.docDate,
              description: aiResult.data!.description || prev.description,
              archiveId: prev.archiveId && !prev.archiveId.startsWith('bd_audit_') ? prev.archiveId : autoId
            }));
            setAiSuccessMessage('✨ এআই সফলভাবে ডকুমেন্টের আসল বিষয় ও তথ্য স্বয়ংক্রিয়ভাবে পূরণ করেছে');
            setAiWarningMessage(null);
            if (aiResult.duplicateMatch && aiResult.duplicateMatch.isDuplicate) {
              setAiDuplicateMatch(aiResult.duplicateMatch);
              setIgnoreDuplicateOverride(false);
            } else {
              const ruleDirectDup = checkIsDuplicate(
                {
                  title: aiResult.data.title || '',
                  memoNo: aiResult.data.memoNo,
                  docDate: aiResult.data.docDate,
                  fileHash: computedFileHash || undefined,
                  visualHash: computedVisualHash || undefined,
                  pageVisualHashes: validPageHashes,
                  canonicalMemoDigits: directCanonDigits || undefined,
                  contentSignature: directContentSig || undefined
                },
                documents,
                pendingSavedForCheck,
                editingDoc?.id
              );
              if (ruleDirectDup.isDuplicate && ruleDirectDup.matchedDoc) {
                setAiDuplicateMatch({
                  isDuplicate: true,
                  matchedId: ruleDirectDup.matchedDoc.id,
                  matchedTitle: ruleDirectDup.matchedDoc.title || ruleDirectDup.matchedDoc.memoNo || 'পূর্ববর্তী নথি',
                  matchedMemoNo: ruleDirectDup.matchedDoc.memoNo,
                  matchedDocDate: ruleDirectDup.matchedDoc.docDate,
                  location: ruleDirectDup.location || 'vault',
                  similarityPercent: ruleDirectDup.similarityPercent || 95,
                  matchedPageNumber: ruleDirectDup.matchedPageNumber,
                  matchedTotalPages: ruleDirectDup.matchedTotalPages,
                  incomingPageNumber: ruleDirectDup.incomingPageNumber,
                  reason: ruleDirectDup.reason || 'পূর্ববর্তী নথির সাথে মিল পাওয়া গেছে।'
                });
                setIgnoreDuplicateOverride(false);
              } else if (aiResult.data.title || aiResult.data.memoNo || computedFileHash || computedVisualHash || validPageHashes) {
                const fullDup = await verifyFullVaultDuplicateClient({
                  extractedTitle: aiResult.data.title,
                  memoNo: aiResult.data.memoNo,
                  docDate: aiResult.data.docDate,
                  category: aiResult.data.category,
                  authority: aiResult.data.authority,
                  fileHash: computedFileHash || undefined,
                  visualHash: computedVisualHash || undefined,
                  pageVisualHashes: validPageHashes,
                  canonicalMemoDigits: directCanonDigits || undefined,
                  contentSignature: directContentSig || undefined,
                  existingDocs: existingPayloadForDirect,
                  excludeId: editingDoc?.id,
                  fileBase64: dataUrl,
                  fileName: activeFile.name,
                  mimeType: detectedMime,
                  signal: controller.signal,
                  onPhaseChange: (msg) => {
                    if (!controller.signal.aborted) setAiSuccessMessage(msg);
                  }
                });
                if (controller.signal.aborted) return;
                setAiSuccessMessage('✨ এআই সফলভাবে ডকুমেন্টের আসল বিষয় ও তথ্য স্বয়ংক্রিয়ভাবে পূরণ করেছে');
                if (fullDup && fullDup.isDuplicate) {
                  setAiDuplicateMatch(fullDup);
                  setIgnoreDuplicateOverride(false);
                }
              }
            }
          } else {
            // AI ব্যর্থ হলেও SHA-256, ভিজ্যুয়াল dHash ও ফাইল নাম দিয়ে সাথে সাথে ডুপ্লিকেট যাচাই
            const fallbackTitle = activeFile.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ').trim();
            const fallbackDup = checkIsDuplicate(
              {
                title: newDoc.title.trim() || fallbackTitle,
                memoNo: newDoc.memoNo.trim(),
                docDate: newDoc.docDate,
                fileHash: computedFileHash || undefined,
                visualHash: computedVisualHash || undefined,
                pageVisualHashes: validPageHashes
              },
              documents,
              pendingSavedForCheck,
              editingDoc?.id
            );
            if (fallbackDup.isDuplicate && fallbackDup.matchedDoc) {
              setAiDuplicateMatch({
                isDuplicate: true,
                matchedId: fallbackDup.matchedDoc.id,
                matchedTitle: fallbackDup.matchedDoc.title || fallbackDup.matchedDoc.memoNo || 'পূর্ববর্তী নথি',
                matchedMemoNo: fallbackDup.matchedDoc.memoNo,
                matchedDocDate: fallbackDup.matchedDoc.docDate,
                location: fallbackDup.location || 'vault',
                similarityPercent: fallbackDup.similarityPercent || 95,
                matchedPageNumber: fallbackDup.matchedPageNumber,
                matchedTotalPages: fallbackDup.matchedTotalPages,
                incomingPageNumber: fallbackDup.incomingPageNumber,
                reason: fallbackDup.reason || 'মূল ফাইল, ছবি বা শিরোনাম পূর্ববর্তী নথির সাথে মিলে গেছে।'
              });
              setIgnoreDuplicateOverride(false);
            }

            if (aiResult.apiKeyMissing) {
              setAiWarningMessage('⚠️ জেমিনি এপিআই কী (GEMINI_API_KEY) সেট করা নেই! Vercel Settings > Environment Variables-এ GEMINI_API_KEY যুক্ত করুন, অথবা ম্যানুয়ালি তথ্য পূরণ করুন।');
            } else if (aiResult.error) {
              const errStr = String(aiResult.error);
              if (errStr.includes('503') || errStr.includes('high demand') || errStr.includes('UNAVAILABLE') || aiResult.retriesExhausted) {
                setAiWarningMessage('⚠️ জেমিনি সার্ভারে টানা উচ্চ চাপ (High Demand) থাকায় স্বয়ংক্রিয় পুনঃচেষ্টার পরও বিশ্লেষণ সম্পন্ন হয়নি। নিচের “আবার স্বয়ংক্রিয় চেষ্টা শুরু করুন” বাটনে ক্লিক করতে পারেন অথবা ম্যানুয়ালি তথ্য লিখতে পারেন।');
              } else if (errStr.includes('free tier is not available') || errStr.includes('403') || errStr.includes('PERMISSION_DENIED')) {
                setAiWarningMessage('⚠️ আপনার এই Google Project-টিতে Free Tier সক্রিয় নেই। সমাধান: Google AI Studio (aistudio.google.com) থেকে আপনার ব্যক্তিগত @gmail.com অ্যাকাউন্টে "Create API key in new project" সিলেক্ট করে সম্পূর্ণ নতুন একটি ফ্রি কী তৈরি করে Vercel-এ যোগ করুন (কোনো কার্ডের প্রয়োজন নেই)।');
              } else {
                setAiWarningMessage(`⚠️ এআই বিশ্লেষণ সম্পন্ন হয়নি: ${aiResult.error}`);
              }
            }
          }
        } catch (aiErr: any) {
          if (!controller.signal.aborted) {
            console.warn('AI analysis call exception:', aiErr);
            const catchDup = checkIsDuplicate(
              {
                title: newDoc.title.trim() || activeFile.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ').trim(),
                memoNo: newDoc.memoNo.trim(),
                docDate: newDoc.docDate,
                fileHash: computedFileHash || undefined,
                visualHash: computedVisualHash || undefined,
                pageVisualHashes: validPageHashes
              },
              documents,
              pendingSavedForCheck,
              editingDoc?.id
            );
            if (catchDup.isDuplicate && catchDup.matchedDoc) {
              setAiDuplicateMatch({
                isDuplicate: true,
                matchedId: catchDup.matchedDoc.id,
                matchedTitle: catchDup.matchedDoc.title || catchDup.matchedDoc.memoNo || 'পূর্ববর্তী নথি',
                matchedMemoNo: catchDup.matchedDoc.memoNo,
                matchedDocDate: catchDup.matchedDoc.docDate,
                location: catchDup.location || 'vault',
                similarityPercent: catchDup.similarityPercent || 95,
                matchedPageNumber: catchDup.matchedPageNumber,
                matchedTotalPages: catchDup.matchedTotalPages,
                incomingPageNumber: catchDup.incomingPageNumber,
                reason: catchDup.reason || 'মূল ফাইল, ছবি বা শিরোনাম পূর্ববর্তী নথির সাথে মিলে গেছে।'
              });
              setIgnoreDuplicateOverride(false);
            }
            setAiWarningMessage('⚠️ এআই নথিটি পড়তে পারেনি। অনুগ্রহ করে ম্যানুয়ালি তথ্য পূরণ করুন।');
          }
        } finally {
          if (!controller.signal.aborted) {
            setIsAnalyzingAI(false);
            setAiRetryNotice(null);
            aiRetrySkipRef.current = null;
          }
        }
      } catch (prepErr: any) {
        if (!controller.signal.aborted) {
          setIsAnalyzingAI(false);
          setAiRetryNotice(null);
          aiRetrySkipRef.current = null;
          setAiWarningMessage(`⚠️ ${prepErr?.message || 'বড় ফাইলটি কমপ্রেস করতে সমস্যা হয়েছে।'}`);
        }
      }
    };

    void processSelectedFile();
  };

  const handleRetryDirectAiAnalysis = async () => {
    if (!newDocFile?.data || isAnalyzingAI) return;
    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
    }
    aiRetrySkipRef.current = null;
    const controller = new AbortController();
    aiAbortRef.current = controller;

    setAiRetryNotice(null);
    setAiWarningMessage(null);
    setAiSuccessMessage(null);
    setIsAnalyzingAI(true);

    try {
      const existingPayloadForDirect = buildExistingDocsPayload();
      const aiResult = await analyzeDocumentWithAIWithAutoRetry({
        fileBase64: newDocFile.data,
        fileName: newDocFile.name,
        mimeType: newDocFile.mimeType,
        visualHash: newDocFile.visualHash || undefined,
        pageVisualHashes: newDocFile.pageVisualHashes,
        existingDocs: existingPayloadForDirect,
        signal: controller.signal,
        onRetryStatus: (st) => {
          if (!controller.signal.aborted) setAiRetryNotice(st);
        },
        registerSkipWait: (fn) => {
          aiRetrySkipRef.current = fn;
        }
      });

      if (controller.signal.aborted) return;

      if (aiResult.success && aiResult.data && aiResult.isAiAnalyzed) {
        const directContentSig = buildContentSignatureText(aiResult.data.contentSignature);
        const directCanonDigits = extractCanonicalMemoDigits(aiResult.data.memoNo || '');
        if (directContentSig) {
          setNewDocFile(prev => (prev ? { ...prev, contentSignature: directContentSig } : prev));
        }
        setNewDoc(prev => ({
          ...prev,
          title: aiResult.data!.title || prev.title,
          category: (aiResult.data!.category as any) || prev.category,
          authority: aiResult.data!.authority || prev.authority,
          memoNo: aiResult.data!.memoNo || prev.memoNo,
          docDate: aiResult.data!.docDate || prev.docDate,
          description: aiResult.data!.description || prev.description
        }));
        setAiSuccessMessage('✨ এআই সফলভাবে ডকুমেন্টের আসল বিষয় ও তথ্য স্বয়ংক্রিয়ভাবে পূরণ করেছে');
        setAiWarningMessage(null);
        if (aiResult.duplicateMatch && aiResult.duplicateMatch.isDuplicate) {
          setAiDuplicateMatch(aiResult.duplicateMatch);
          setIgnoreDuplicateOverride(false);
        } else {
          let pendingSavedForCheck: any[] = [];
          try {
            const raw = JSON.parse(localStorage.getItem('pending_audit_documents') || '[]');
            if (Array.isArray(raw)) pendingSavedForCheck = raw;
          } catch {}
          const ruleDirectDup = checkIsDuplicate(
            {
              title: aiResult.data.title || '',
              memoNo: aiResult.data.memoNo,
              docDate: aiResult.data.docDate,
              fileHash: newDocFile.fileHash || undefined,
              visualHash: newDocFile.visualHash || undefined,
              pageVisualHashes: newDocFile.pageVisualHashes,
              canonicalMemoDigits: directCanonDigits || undefined,
              contentSignature: directContentSig || undefined
            },
            documents,
            pendingSavedForCheck,
            editingDoc?.id
          );
          if (ruleDirectDup.isDuplicate && ruleDirectDup.matchedDoc) {
            setAiDuplicateMatch({
              isDuplicate: true,
              matchedId: ruleDirectDup.matchedDoc.id,
              matchedTitle: ruleDirectDup.matchedDoc.title || ruleDirectDup.matchedDoc.memoNo || 'পূর্ববর্তী নথি',
              matchedMemoNo: ruleDirectDup.matchedDoc.memoNo,
              matchedDocDate: ruleDirectDup.matchedDoc.docDate,
              location: ruleDirectDup.location || 'vault',
              similarityPercent: ruleDirectDup.similarityPercent || 95,
              matchedPageNumber: ruleDirectDup.matchedPageNumber,
              matchedTotalPages: ruleDirectDup.matchedTotalPages,
              incomingPageNumber: ruleDirectDup.incomingPageNumber,
              reason: ruleDirectDup.reason || 'পূর্ববর্তী নথির সাথে মিল পাওয়া গেছে।'
            });
            setIgnoreDuplicateOverride(false);
          } else {
            const fullDup = await verifyFullVaultDuplicateClient({
              extractedTitle: aiResult.data.title,
              memoNo: aiResult.data.memoNo,
              docDate: aiResult.data.docDate,
              category: aiResult.data.category,
              authority: aiResult.data.authority,
              fileHash: newDocFile.fileHash || undefined,
              visualHash: newDocFile.visualHash || undefined,
              pageVisualHashes: newDocFile.pageVisualHashes,
              canonicalMemoDigits: directCanonDigits || undefined,
              contentSignature: directContentSig || undefined,
              existingDocs: existingPayloadForDirect,
              excludeId: editingDoc?.id,
              fileBase64: newDocFile.data,
              fileName: newDocFile.name,
              mimeType: newDocFile.mimeType,
              signal: controller.signal,
              onPhaseChange: (msg) => {
                if (!controller.signal.aborted) setAiSuccessMessage(msg);
              }
            });
            if (controller.signal.aborted) return;
            setAiSuccessMessage('✨ এআই সফলভাবে ডকুমেন্টের আসল বিষয় ও তথ্য স্বয়ংক্রিয়ভাবে পূরণ করেছে');
            if (fullDup && fullDup.isDuplicate) {
              setAiDuplicateMatch(fullDup);
              setIgnoreDuplicateOverride(false);
            }
          }
        }
      } else if (aiResult.error) {
        const errStr = String(aiResult.error);
        if (errStr.includes('503') || errStr.includes('high demand') || errStr.includes('UNAVAILABLE') || aiResult.retriesExhausted) {
          setAiWarningMessage('⚠️ জেমিনি সার্ভারে টানা উচ্চ চাপ (High Demand) থাকায় স্বয়ংক্রিয় পুনঃচেষ্টার পরও বিশ্লেষণ সম্পন্ন হয়নি। নিচের “আবার স্বয়ংক্রিয় চেষ্টা শুরু করুন” বাটনে ক্লিক করতে পারেন অথবা ম্যানুয়ালি তথ্য লিখতে পারেন।');
        } else {
          setAiWarningMessage(`⚠️ এআই বিশ্লেষণ সম্পন্ন হয়নি: ${aiResult.error}`);
        }
      }
    } catch {
      if (!controller.signal.aborted) {
        setAiWarningMessage('⚠️ এআই নথিটি পড়তে পারেনি। অনুগ্রহ করে ম্যানুয়ালি তথ্য পূরণ করুন বা আবার চেষ্টা করুন।');
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsAnalyzingAI(false);
        setAiRetryNotice(null);
        aiRetrySkipRef.current = null;
      }
    }
  };

  const categories = ['সকল', 'সার্কুলার', 'অফিস আদেশ', 'গেজেট', 'অন্যান্য'];

  const formatPremiumDate = (iso: string | undefined | null) => {
    if (!iso) return '';
    try {
      const date = new Date(iso);
      if (isNaN(date.getTime())) return toBengaliDigits(iso);
      const day = toBengaliDigits(date.getDate().toString().padStart(2, '0'));
      const monthNames = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
      const month = monthNames[date.getMonth()];
      const year = toBengaliDigits(date.getFullYear().toString());
      return `${day} ${month} ${year}`;
    } catch (e) {
      return toBengaliDigits(iso);
    }
  };

  const formatPremiumTime = (iso: string | undefined | null) => {
    if (!iso) return '';
    try {
      const date = new Date(iso);
      if (isNaN(date.getTime())) return '';
      let hours = date.getHours();
      const minutes = toBengaliDigits(date.getMinutes().toString().padStart(2, '0'));
      const period = hours >= 12 ? 'বিকাল' : 'সকাল';
      if (hours > 12) hours -= 12;
      if (hours === 0) hours = 12;
      const hourStr = toBengaliDigits(hours.toString());
      return `${period} ${hourStr}:${minutes}`;
    } catch (e) {
      return '';
    }
  };

  const refreshSubscriptionData = async () => {
    const [reqs, subs, bkashNum, lockSettings, bulkDeleteEnabled, freeSubs, adsCfg] = await Promise.all([
      fetchPaymentRequests(),
      fetchUserSubscriptions(),
      fetchBkashNumber(),
      fetchDocumentLockSettings(),
      fetchVaultBulkDeleteStatus(),
      fetchFreeSubscribers(),
      fetchAdSenseSettings()
    ]);
    setPaymentRequests(reqs);
    setUserSubscriptions(subs);
    if (bkashNum) setPaymentNumber(bkashNum);
    setIsDocumentLockEnabled(lockSettings.enabled);
    setLockMode(lockSettings.lockMode);
    setIsVaultBulkDeleteEnabled(bulkDeleteEnabled);
    setFreeSubscribers(freeSubs);
    setAdsenseSettings(adsCfg);
  };

  const hasMountedArchiveRef = useRef(false);

  useEffect(() => {
    fetchDocuments();
    fetchWhitelistedEmails();
    fetchUploaderEmails();
    fetchAuditRegisterEmails();
    refreshSubscriptionData();

    const handleDocLockUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<boolean>;
      if (typeof customEvent.detail === 'boolean') {
        setIsDocumentLockEnabled(customEvent.detail);
      }
    };

    const handleDocLockModeUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<{ enabled?: boolean; lockMode?: DocumentLockMode }>;
      if (customEvent.detail) {
        if (typeof customEvent.detail.enabled === 'boolean') {
          setIsDocumentLockEnabled(customEvent.detail.enabled);
        }
        if (customEvent.detail.lockMode) {
          setLockMode(customEvent.detail.lockMode);
        }
      }
    };

    const handleFreeSubsUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<FreeSubscriberRecord[]>;
      if (Array.isArray(customEvent.detail)) {
        setFreeSubscribers(customEvent.detail);
      }
    };

    const handleAdsenseUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<AdSenseSettings>;
      if (customEvent.detail) {
        setAdsenseSettings(customEvent.detail);
      }
    };

    const handleVaultBulkDeleteUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<boolean>;
      if (typeof customEvent.detail === 'boolean') {
        setIsVaultBulkDeleteEnabled(customEvent.detail);
      }
    };

    const handleAuditRegUpdate = (e: Event) => {
      const detail = (e as CustomEvent<string[]>).detail;
      if (Array.isArray(detail)) {
        setAuditRegisterEmails(normalizeWhitelistArray(detail));
      }
    };

    const handleWhitelistUpdate = (e: Event) => {
      const detail = (e as CustomEvent<string[]>).detail;
      if (Array.isArray(detail)) {
        setWhitelistedEmails(normalizeWhitelistArray(detail));
      }
    };

    window.addEventListener('document-lock-settings-updated', handleDocLockUpdate);
    window.addEventListener('document-lock-mode-updated', handleDocLockModeUpdate);
    window.addEventListener('free-subscribers-updated', handleFreeSubsUpdate);
    window.addEventListener('adsense-settings-updated', handleAdsenseUpdate);
    window.addEventListener('vault-bulk-delete-settings-updated', handleVaultBulkDeleteUpdate);
    window.addEventListener('audit-register-emails-updated', handleAuditRegUpdate);
    window.addEventListener('whitelisted-emails-updated', handleWhitelistUpdate);
    return () => {
      window.removeEventListener('document-lock-settings-updated', handleDocLockUpdate);
      window.removeEventListener('document-lock-mode-updated', handleDocLockModeUpdate);
      window.removeEventListener('free-subscribers-updated', handleFreeSubsUpdate);
      window.removeEventListener('adsense-settings-updated', handleAdsenseUpdate);
      window.removeEventListener('vault-bulk-delete-settings-updated', handleVaultBulkDeleteUpdate);
      window.removeEventListener('audit-register-emails-updated', handleAuditRegUpdate);
      window.removeEventListener('whitelisted-emails-updated', handleWhitelistUpdate);
    };
  }, []);

  // Silent background refresh when returning to the kept-alive Archive tab
  useEffect(() => {
    if (!hasMountedArchiveRef.current) {
      hasMountedArchiveRef.current = true;
      return;
    }
    if (isArchiveVisible) {
      void fetchDocuments();
      void fetchWhitelistedEmails();
      void fetchUploaderEmails();
      void fetchAuditRegisterEmails();
      void fetchDocumentLockSettings()
        .then(lockSettings => {
          setIsDocumentLockEnabled(lockSettings.enabled);
          setLockMode(lockSettings.lockMode);
        })
        .catch(() => {});
      void fetchFreeSubscribers().then(list => setFreeSubscribers(list)).catch(() => {});
      void fetchAdSenseSettings().then(cfg => setAdsenseSettings(cfg)).catch(() => {});
      void fetchVaultBulkDeleteStatus().then(enabled => setIsVaultBulkDeleteEnabled(enabled)).catch(() => {});
    }
  }, [isArchiveVisible]);

  useEffect(() => {
    localStorage.setItem('audit_doc_whitelisted_emails', JSON.stringify(whitelistedEmails));
  }, [whitelistedEmails]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('archive-category-changed', { detail: activeCategory }));
  }, [activeCategory]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('archive-search-changed', { detail: searchTerm }));
  }, [searchTerm]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('archive-view-mode-changed', { detail: viewMode }));
  }, [viewMode]);

  const handleBulkDownloadZipRef = useRef<() => Promise<void> | void>(() => {});
  const handleToggleWeeklyAutoRef = useRef<() => void>(() => {});
  const isVaultBulkDeleteEnabledRef = useRef<boolean>(isVaultBulkDeleteEnabled);
  const isDeletingAllVaultRef = useRef<boolean>(isDeletingAllVault);
  const realDocCountRef = useRef<number>(0);

  const realVaultDocCount = documents.filter(
    d => d && d.id && !DEMO_DOC_IDS.includes(d.id)
  ).length;
  isVaultBulkDeleteEnabledRef.current = isVaultBulkDeleteEnabled;
  isDeletingAllVaultRef.current = isDeletingAllVault;
  realDocCountRef.current = realVaultDocCount;

  useEffect(() => {
    const weeklyNextDaysLeft = Math.max(
      0,
      Math.ceil((lastWeeklyZipAt + WEEKLY_AUTO_DOWNLOAD_MS - Date.now()) / (24 * 60 * 60 * 1000))
    );
    window.dispatchEvent(
      new CustomEvent('archive-admin-toolbar-state', {
        detail: {
          sortOrder,
          hideListHeader,
          isBulkDownloading,
          weeklyAutoEnabled,
          weeklyNextDaysLeft,
          newFreeTrafficCount,
          isVaultBackfillRunning: vaultBackfillStatus.isRunning,
          isVaultBulkDeleteEnabled,
          isDeletingAllVault,
          realDocCount: realVaultDocCount
        }
      })
    );
  }, [
    sortOrder,
    hideListHeader,
    isBulkDownloading,
    weeklyAutoEnabled,
    lastWeeklyZipAt,
    newFreeTrafficCount,
    vaultBackfillStatus.isRunning,
    isVaultBulkDeleteEnabled,
    isDeletingAllVault,
    realVaultDocCount
  ]);

  useEffect(() => {
    localStorage.setItem('audit_doc_current_user_email', currentUserEmail);
  }, [currentUserEmail]);

  useEffect(() => {
    localStorage.setItem('audit_doc_is_subscribed', isSubscribed ? 'true' : 'false');
  }, [isSubscribed]);

  useEffect(() => {
    if (editingDoc) {
      setNewDoc({
        title: editingDoc.title,
        category: editingDoc.category,
        archiveId: editingDoc.archiveId,
        docDate: editingDoc.docDate,
        description: editingDoc.description || '',
        memoNo: editingDoc.memoNo || '',
        authority: editingDoc.authority || '',
        tags: editingDoc.tags || ''
      });
      setShowAddModal(true);
    }
  }, [editingDoc]);

  const normalizeWhitelistArray = (raw: unknown): string[] => {
    if (!Array.isArray(raw)) return [];
    return Array.from(
      new Set(
        raw
          .map(e => String(e).trim().toLowerCase())
          .filter(e => Boolean(e) && e !== 'approved.auditor@gmail.com')
      )
    );
  };

  const fetchWhitelistedEmails = async () => {
    // 1. Primary source of truth: Supabase settlement_entries ('doc_whitelisted_emails')
    try {
      const { data, error } = await supabase
        .from('settlement_entries')
        .select('*')
        .eq('id', 'doc_whitelisted_emails')
        .maybeSingle();

      if (!error && data && data.content !== undefined && data.content !== null) {
        let parsedList = data.content;
        if (typeof parsedList === 'string') {
          try { parsedList = JSON.parse(parsedList); } catch (e) { parsedList = null; }
        }
        if (Array.isArray(parsedList)) {
          const cleanSupabaseList = normalizeWhitelistArray(parsedList);
          setWhitelistedEmails(cleanSupabaseList);
          localStorage.setItem('audit_doc_whitelisted_emails', JSON.stringify(cleanSupabaseList));
          return;
        }
      }
    } catch (e) {}

    // 2. Fallback: Express server API (when Supabase record does not exist or is unreachable)
    try {
      const res = await fetch('/api/admin/whitelisted-emails?t=' + Date.now(), {
        cache: 'no-store',
        headers: await getAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.emails)) {
          const cleanServerList = normalizeWhitelistArray(data.emails);
          setWhitelistedEmails(cleanServerList);
          localStorage.setItem('audit_doc_whitelisted_emails', JSON.stringify(cleanServerList));
          return;
        }
      }
    } catch (e) {}

    // 3. Last-resort fallback: localStorage
    try {
      const saved = localStorage.getItem('audit_doc_whitelisted_emails');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setWhitelistedEmails(normalizeWhitelistArray(parsed));
        }
      }
    } catch (e) {}
  };

  const saveWhitelistedEmailsToDb = async (list: string[]) => {
    const cleanList = normalizeWhitelistArray(list);
    try {
      await fetch('/api/admin/whitelisted-emails', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ emails: cleanList })
      });
    } catch (e) {}

    try {
      const payload = {
        id: 'doc_whitelisted_emails',
        content: JSON.stringify(cleanList),
        created_at: new Date().toISOString()
      };
      const { error } = await supabase.from('settlement_entries').upsert(payload);
      if (error) {
        const { error: updateError } = await supabase
          .from('settlement_entries')
          .update({ content: JSON.stringify(cleanList) })
          .eq('id', 'doc_whitelisted_emails');
        if (updateError) {
          console.error('Supabase whitelist sync error:', updateError);
        }
      }
    } catch (e) {}
  };

  const fetchUploaderEmails = async () => {
    try {
      const { data, error } = await supabase
        .from('settlement_entries')
        .select('*')
        .eq('id', 'doc_uploader_emails')
        .maybeSingle();

      if (!error && data && data.content !== undefined && data.content !== null) {
        let parsedList = data.content;
        if (typeof parsedList === 'string') {
          try { parsedList = JSON.parse(parsedList); } catch (e) { parsedList = null; }
        }
        if (Array.isArray(parsedList)) {
          const cleanList = normalizeWhitelistArray(parsedList);
          setUploaderEmails(cleanList);
          localStorage.setItem('audit_doc_uploader_emails', JSON.stringify(cleanList));
          return;
        }
      }
    } catch (e) {}

    try {
      const res = await fetch('/api/admin/uploader-emails?t=' + Date.now(), {
        cache: 'no-store',
        headers: await getAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.emails)) {
          const cleanList = normalizeWhitelistArray(data.emails);
          setUploaderEmails(cleanList);
          localStorage.setItem('audit_doc_uploader_emails', JSON.stringify(cleanList));
          return;
        }
      }
    } catch (e) {}
  };

  const saveUploaderEmailsToDb = async (list: string[]) => {
    const cleanList = normalizeWhitelistArray(list);
    try {
      await fetch('/api/admin/uploader-emails', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ emails: cleanList })
      });
    } catch (e) {}

    try {
      const payload = {
        id: 'doc_uploader_emails',
        content: JSON.stringify(cleanList),
        created_at: new Date().toISOString()
      };
      const { error } = await supabase.from('settlement_entries').upsert(payload);
      if (error) {
        await supabase
          .from('settlement_entries')
          .update({ content: JSON.stringify(cleanList) })
          .eq('id', 'doc_uploader_emails');
      }
    } catch (e) {}
  };

  const fetchAuditRegisterEmails = async () => {
    try {
      const { data, error } = await supabase
        .from('settlement_entries')
        .select('*')
        .eq('id', 'doc_audit_register_emails')
        .maybeSingle();

      if (!error && data && data.content !== undefined && data.content !== null) {
        let parsedList = data.content;
        if (typeof parsedList === 'string') {
          try { parsedList = JSON.parse(parsedList); } catch (e) { parsedList = null; }
        }
        if (Array.isArray(parsedList)) {
          const cleanList = normalizeWhitelistArray(parsedList);
          setAuditRegisterEmails(cleanList);
          localStorage.setItem('audit_doc_audit_register_emails', JSON.stringify(cleanList));
          return;
        }
      }
    } catch (e) {}

    try {
      const res = await fetch('/api/admin/audit-register-emails?t=' + Date.now(), {
        cache: 'no-store',
        headers: await getAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.emails)) {
          const cleanList = normalizeWhitelistArray(data.emails);
          setAuditRegisterEmails(cleanList);
          localStorage.setItem('audit_doc_audit_register_emails', JSON.stringify(cleanList));
          return;
        }
      }
    } catch (e) {}
  };

  const saveAuditRegisterEmailsToDb = async (list: string[]) => {
    const cleanList = normalizeWhitelistArray(list);
    window.dispatchEvent(new CustomEvent('audit-register-emails-updated', { detail: cleanList }));
    try {
      await fetch('/api/admin/audit-register-emails', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ emails: cleanList })
      });
    } catch (e) {}

    try {
      const payload = {
        id: 'doc_audit_register_emails',
        content: JSON.stringify(cleanList),
        created_at: new Date().toISOString()
      };
      const { error } = await supabase.from('settlement_entries').upsert(payload);
      if (error) {
        await supabase
          .from('settlement_entries')
          .update({ content: JSON.stringify(cleanList) })
          .eq('id', 'doc_audit_register_emails');
      }
    } catch (e) {}
  };

  const fetchDocuments = async () => {
    let localList: ExtendedArchiveDoc[] = [];
    let serverList: ExtendedArchiveDoc[] = [];
    let supabaseList: ExtendedArchiveDoc[] = [];
    let supabaseFetchSucceeded = false;

    // 1. LocalStorage cache (instant display without blocking spinner)
    try {
      const saved = localStorage.getItem('audit_criteria_documents');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          localList = parsed;
        }
      }
    } catch (e) {}

    if (localList.length === 0 && documents.length === 0) {
      setIsLoading(true);
    }

    // 2. Supabase first (with automatic batch pagination to support >1,000 documents seamlessly)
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
            .like('id', 'doc_%')
            .order('id', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);

          if (error || !Array.isArray(data)) {
            allPagesOk = false;
            if (error) {
              const errMsg = String((error as any)?.message || '');
              if (/invalid api key/i.test(errMsg)) {
                console.warn("Fetch Documents Supabase Warning (Fallback active):", errMsg);
              } else {
                console.error("Fetch Documents Supabase Page Error:", error);
              }
            }
            break;
          }

          allRows.push(...data);

          if (data.length < PAGE_SIZE) {
            break;
          }
          from += PAGE_SIZE;
        }

        if (allPagesOk) {
          supabaseFetchSucceeded = true;
          allRows.forEach((row: any) => {
          if (!row || !row.id || SYSTEM_DOC_SETTLEMENT_IDS.has(row.id)) return;

          let content = row.content;
          if (typeof content === 'string') {
            try { content = JSON.parse(content); } catch (e) { return; }
          }
          if (!content || typeof content !== 'object' || Array.isArray(content)) return;

          supabaseList.push({
            id: row.id,
            title: String(content.title || ''),
            category: (content.category as any) || 'অন্যান্য',
            archiveId: String(content.archiveId || ''),
            docDate: String(content.docDate || ''),
            description: String(content.description || ''),
            memoNo: String(content.memoNo || ''),
            authority: String(content.authority || ''),
            tags: String(content.tags || ''),
            originalFileName: content.originalFileName ? String(content.originalFileName) : undefined,
            archiveDownloadUrl: content.archiveDownloadUrl ? String(content.archiveDownloadUrl) : undefined,
            fileHash: content.fileHash ? String(content.fileHash) : undefined,
            visualHash: content.visualHash ? String(content.visualHash) : undefined,
            pageVisualHashes:
              Array.isArray(content.pageVisualHashes) && content.pageVisualHashes.some(Boolean)
                ? content.pageVisualHashes.map((h: any) => String(h || ''))
                : undefined,
            pageCount:
              typeof content.pageCount === 'number' && Number.isFinite(content.pageCount) && content.pageCount > 0
                ? Math.floor(content.pageCount)
                : undefined,
            canonicalMemoDigits: content.canonicalMemoDigits
              ? String(content.canonicalMemoDigits)
              : extractCanonicalMemoDigits(String(content.memoNo || '')) || undefined,
            contentSignature: content.contentSignature ? String(content.contentSignature) : undefined,
            status: (content.status as any) || 'approved',
            uploadedBy: String(content.uploadedBy || ''),
            uploadedByEmail: content.uploadedByEmail ? String(content.uploadedByEmail).trim().toLowerCase() : undefined,
            uploadedByRole: content.uploadedByRole === 'uploader' ? 'uploader' : content.uploadedByRole === 'admin' ? 'admin' : undefined,
            uploaderReviewedByAdmin: typeof content.uploaderReviewedByAdmin === 'boolean' ? content.uploaderReviewedByAdmin : undefined,
            isDuplicateChallenge: Boolean(content.isDuplicateChallenge) || undefined,
            duplicateChallengeReason: content.duplicateChallengeReason ? String(content.duplicateChallengeReason) : undefined,
            createdAt: (() => {
              if (content.createdAt && !isNaN(Date.parse(String(content.createdAt)))) return String(content.createdAt);
              if (row.created_at && !isNaN(Date.parse(String(row.created_at)))) return String(row.created_at);
              const idTsMatch = String(row.id || '').match(/(\d{13})/);
              if (idTsMatch) {
                const n = Number(idTsMatch[1]);
                if (!isNaN(n) && n > 1500000000000) return new Date(n).toISOString();
              }
              if (content.docDate && !isNaN(Date.parse(String(content.docDate)))) {
                return new Date(Date.parse(String(content.docDate))).toISOString();
              }
              return '1970-01-01T00:00:00.000Z';
            })(),
            fileData: content.fileData ? String(content.fileData) : undefined,
            keyTakeaway: content.keyTakeaway && typeof content.keyTakeaway === 'object' ? content.keyTakeaway : undefined
          });
        });
        }
      } catch (err) {
        console.error("Fetch Documents Supabase Error:", err);
      }
    }

    // 3. Server API fallback (only when Supabase is unavailable or failed)
    if (!supabaseFetchSucceeded) {
      try {
        const res = await fetch('/api/admin/documents?t=' + Date.now(), { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.documents) && data.documents.length > 0) {
            serverList = data.documents;
          }
        }
      } catch (e) {}
    }

    // Merge all sources without mock/dummy docs:
    // Only genuine user/admin-uploaded documents are loaded and displayed
    const isRealUploadedDoc = (d: ExtendedArchiveDoc) =>
      d && d.id && !DEMO_DOC_IDS.includes(d.id) && !SYSTEM_DOC_SETTLEMENT_IDS.has(d.id);

    const docMap = new Map<string, ExtendedArchiveDoc>();
    if (supabaseFetchSucceeded) {
      const cachedById = new Map<string, ExtendedArchiveDoc>();
      localList.filter(isRealUploadedDoc).forEach(d => cachedById.set(d.id, d));
      serverList.filter(isRealUploadedDoc).forEach(d => {
        const prev = cachedById.get(d.id);
        cachedById.set(d.id, {
          ...(prev || {}),
          ...d,
          fileHash: d.fileHash || prev?.fileHash || undefined,
          visualHash: d.visualHash || prev?.visualHash || undefined,
          pageVisualHashes:
            Array.isArray(d.pageVisualHashes) && d.pageVisualHashes.some(Boolean)
              ? d.pageVisualHashes
              : prev?.pageVisualHashes,
          pageCount: d.pageCount || prev?.pageCount || undefined,
          canonicalMemoDigits: d.canonicalMemoDigits || prev?.canonicalMemoDigits || undefined,
          contentSignature: d.contentSignature || prev?.contentSignature || undefined,
          fileData: d.fileData || prev?.fileData || undefined,
          keyTakeaway: d.keyTakeaway || prev?.keyTakeaway
        });
      });

      supabaseList.filter(isRealUploadedDoc).forEach(d => {
        const existing = cachedById.get(d.id);
        docMap.set(d.id, {
          ...(existing || {}),
          ...d,
          fileHash: d.fileHash || existing?.fileHash || undefined,
          visualHash: d.visualHash || existing?.visualHash || undefined,
          pageVisualHashes:
            Array.isArray(d.pageVisualHashes) && d.pageVisualHashes.some(Boolean)
              ? d.pageVisualHashes
              : existing?.pageVisualHashes,
          pageCount: d.pageCount || existing?.pageCount || undefined,
          canonicalMemoDigits: d.canonicalMemoDigits || existing?.canonicalMemoDigits || undefined,
          contentSignature: d.contentSignature || existing?.contentSignature || undefined,
          fileData: d.fileData || existing?.fileData || undefined,
          keyTakeaway: d.keyTakeaway || existing?.keyTakeaway
        });
      });
    } else {
      localList.filter(isRealUploadedDoc).forEach(d => docMap.set(d.id, d));
      serverList.filter(isRealUploadedDoc).forEach(d => {
        const existing = docMap.get(d.id);
        docMap.set(d.id, {
          ...(existing || {}),
          ...d,
          fileHash: d.fileHash || existing?.fileHash || undefined,
          visualHash: d.visualHash || existing?.visualHash || undefined,
          pageVisualHashes:
            Array.isArray(d.pageVisualHashes) && d.pageVisualHashes.some(Boolean)
              ? d.pageVisualHashes
              : existing?.pageVisualHashes,
          pageCount: d.pageCount || existing?.pageCount || undefined,
          canonicalMemoDigits: d.canonicalMemoDigits || existing?.canonicalMemoDigits || undefined,
          contentSignature: d.contentSignature || existing?.contentSignature || undefined,
          fileData: d.fileData || existing?.fileData || undefined,
          keyTakeaway: d.keyTakeaway || existing?.keyTakeaway
        });
      });
    }

    const finalDocs = Array.from(docMap.values());
    setDocuments(finalDocs);
    try {
      localStorage.setItem('audit_criteria_documents', JSON.stringify(stripFileDataFromDocs(finalDocs)));
    } catch (e) {}
    setIsLoading(false);
    setHasCompletedInitialDocsFetch(true);
  };

  // Real-time Duplicate Detection (AI Content Match + SHA-256 + Visual dHash + Manual Form Field Match across Vault & Pending)
  const duplicateWarning = useMemo(() => {
    if (!showAddModal) return null;

    if (aiDuplicateMatch && aiDuplicateMatch.isDuplicate) {
      return {
        reason: aiDuplicateMatch.reason || 'এআই ডকুমেন্টের ভেতরের বিষয়বস্তু পূর্ববর্তী নথির সাথে মিল পেয়েছে',
        location: aiDuplicateMatch.location || 'vault',
        matchedPageNumber: aiDuplicateMatch.matchedPageNumber,
        matchedDoc: {
          id: aiDuplicateMatch.matchedId || '',
          title: aiDuplicateMatch.matchedTitle,
          memoNo: aiDuplicateMatch.matchedMemoNo,
          docDate: aiDuplicateMatch.matchedDocDate
        }
      };
    }

    let pendingSaved: any[] = [];
    try {
      const rawPending = JSON.parse(localStorage.getItem('pending_audit_documents') || '[]');
      if (Array.isArray(rawPending)) pendingSaved = rawPending;
    } catch {}

    const dup = checkIsDuplicate(
      {
        title: (newDoc.title || '').trim(),
        archiveId: newDoc.archiveId || '',
        memoNo: (newDoc.memoNo || '').trim(),
        docDate: newDoc.docDate || '',
        fileHash: newDocFile?.fileHash || undefined,
        visualHash: newDocFile?.visualHash || undefined,
        pageVisualHashes: newDocFile?.pageVisualHashes,
        canonicalMemoDigits: extractCanonicalMemoDigits(newDoc.memoNo || '') || undefined,
        contentSignature: newDocFile?.contentSignature || undefined
      },
      documents,
      pendingSaved,
      editingDoc?.id
    );

    if (dup.isDuplicate && dup.matchedDoc) {
      return {
        reason: dup.reason || 'পূর্ববর্তী নথির সাথে মিল পাওয়া গেছে',
        location: dup.location || ('vault' as const),
        matchedPageNumber: dup.matchedPageNumber,
        matchedDoc: dup.matchedDoc
      };
    }

    return null;
  }, [
    showAddModal,
    aiDuplicateMatch,
    newDoc.archiveId,
    newDoc.memoNo,
    newDoc.docDate,
    newDoc.title,
    newDocFile?.fileHash,
    newDocFile?.visualHash,
    newDocFile?.pageVisualHashes,
    newDocFile?.contentSignature,
    documents,
    editingDoc
  ]);

  const handleAddDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPublishing) return;
    if (!effectiveAdmin) {
      alert("দুঃখিত, শুধুমাত্র অ্যাডমিন নতুন সার্কুলার যুক্ত করতে পারেন।");
      return;
    }

    const cleanId = extractCleanId(newDoc.archiveId);
    if (!cleanId) {
      alert("অনুগ্রহ করে একটি সঠিক Archive.org লিঙ্ক বা আইডি দিন!");
      return;
    }

    // Warn on duplicate unless Admin explicitly chose Ignore & Upload
    if (duplicateWarning && !ignoreDuplicateOverride) {
      alert(
        `⚠️ এই ডকুমেন্টটি পূর্বেই আপলোড করা হয়েছে!\n\nপূর্বের নথির শিরোনাম: "${duplicateWarning.matchedDoc.title}"\nকারণ: ${duplicateWarning.reason}\n\nযদি এটি আসলেই আলাদা কোনো নথি হয়ে থাকে, তবে ফর্মের উপরের হলুদ সতর্কবার্তায় "সতর্কবার্তা উপেক্ষা করে এটি আলাদা নথি হিসেবে আপলোড করুন" বাটনে ক্লিক করে তারপর আবার সেভ করুন।`
      );
      return;
    }

    const docId = editingDoc ? editingDoc.id : `doc_${Date.now()}`;
    const uploadedFileMeta = newDocFile;
    let confirmedArchiveId = cleanId;
    let confirmedFileName = editingDoc?.originalFileName;
    let confirmedDownloadUrl = editingDoc?.archiveDownloadUrl;

    setIsPublishing(true);
    try {
      let resolvedFileHash = uploadedFileMeta?.fileHash || editingDoc?.fileHash || '';
      let resolvedPageVisualHashes: string[] | undefined =
        Array.isArray(uploadedFileMeta?.pageVisualHashes) && uploadedFileMeta.pageVisualHashes.some(Boolean)
          ? uploadedFileMeta.pageVisualHashes
          : Array.isArray(editingDoc?.pageVisualHashes) && editingDoc.pageVisualHashes.some(Boolean)
          ? editingDoc.pageVisualHashes
          : undefined;
      let resolvedVisualHash =
        uploadedFileMeta?.visualHash ||
        resolvedPageVisualHashes?.find(Boolean) ||
        editingDoc?.visualHash ||
        '';
      if (uploadedFileMeta?.data) {
        if (!resolvedFileHash) {
          resolvedFileHash = await computeFileContentHash(uploadedFileMeta.data);
        }
        if (!resolvedPageVisualHashes) {
          const computedPages = await computeAllPdfPageVisualHashes(uploadedFileMeta.data, uploadedFileMeta.mimeType);
          if (Array.isArray(computedPages) && computedPages.some(Boolean)) {
            resolvedPageVisualHashes = computedPages;
          }
        }
        if (!resolvedVisualHash) {
          resolvedVisualHash = resolvedPageVisualHashes?.find(Boolean) || '';
        }
      }
      let resolvedPageCount: number | undefined =
        uploadedFileMeta?.pageCount ||
        (uploadedFileMeta?.data
          ? await getDocumentPageCount(uploadedFileMeta.data, uploadedFileMeta.mimeType)
          : undefined) ||
        (resolvedPageVisualHashes && resolvedPageVisualHashes.length > 0
          ? resolvedPageVisualHashes.length
          : undefined) ||
        editingDoc?.pageCount;
      const resolvedCanonMemo =
        extractCanonicalMemoDigits(newDoc.memoNo || '') || editingDoc?.canonicalMemoDigits || '';
      const resolvedSignature = uploadedFileMeta
        ? uploadedFileMeta.contentSignature || undefined
        : editingDoc?.contentSignature || undefined;

      if (!ignoreDuplicateOverride && (resolvedFileHash || resolvedVisualHash || resolvedPageVisualHashes || resolvedCanonMemo || newDoc.title.trim())) {
        let pendingSaved: any[] = [];
        try {
          const rawPending = JSON.parse(localStorage.getItem('pending_audit_documents') || '[]');
          if (Array.isArray(rawPending)) pendingSaved = rawPending;
        } catch {}
        const submitDupCheck = checkIsDuplicate(
          {
            title: newDoc.title.trim(),
            archiveId: cleanId,
            memoNo: newDoc.memoNo.trim(),
            docDate: newDoc.docDate,
            fileHash: resolvedFileHash || undefined,
            visualHash: resolvedVisualHash || undefined,
            pageVisualHashes: resolvedPageVisualHashes,
            canonicalMemoDigits: resolvedCanonMemo || undefined,
            contentSignature: resolvedSignature
          },
          documents,
          pendingSaved,
          editingDoc?.id
        );
        if (submitDupCheck.isDuplicate && submitDupCheck.matchedDoc) {
          setAiDuplicateMatch({
            isDuplicate: true,
            matchedId: submitDupCheck.matchedDoc.id,
            matchedTitle: submitDupCheck.matchedDoc.title || submitDupCheck.matchedDoc.memoNo || 'পূর্ববর্তী নথি',
            matchedMemoNo: submitDupCheck.matchedDoc.memoNo,
            matchedDocDate: submitDupCheck.matchedDoc.docDate,
            location: submitDupCheck.location || 'vault',
            similarityPercent: submitDupCheck.similarityPercent || 100,
            matchedPageNumber: submitDupCheck.matchedPageNumber,
            matchedTotalPages: submitDupCheck.matchedTotalPages,
            incomingPageNumber: submitDupCheck.incomingPageNumber,
            reason: submitDupCheck.reason || 'মূল ফাইল বা তথ্য পূর্ববর্তী নথির সাথে মিলে গেছে।'
          });
          setIgnoreDuplicateOverride(false);
          alert(
            `⚠️ এই ডকুমেন্টটি পূর্বেই আপলোড করা হয়েছে!\n\nপূর্বের নথির শিরোনাম: "${submitDupCheck.matchedDoc.title}"\nকারণ: ${submitDupCheck.reason}\n\nযদি এটি আসলেই আলাদা কোনো নথি হয়ে থাকে, তবে ফর্মের উপরের হলুদ সতর্কবার্তায় "সতর্কবার্তা উপেক্ষা করে এটি আলাদা নথি হিসেবে আপলোড করুন" বাটনে ক্লিক করে তারপর আবার সেভ করুন।`
          );
          return;
        }
      }

      // 1. If a file was chosen, upload it to Archive.org FIRST and verify success (no silent fallback to Supabase!)
      if (uploadedFileMeta) {
        const rawBase64 = uploadedFileMeta.data.includes(',')
          ? uploadedFileMeta.data.split(',')[1]
          : uploadedFileMeta.data;

        const uploadResult = await uploadToArchiveWithSmartRetry(
          {
            fileBase64: rawBase64,
            fileName: uploadedFileMeta.name,
            mimeType: uploadedFileMeta.mimeType,
            archiveId: cleanId,
            fileHash: resolvedFileHash || undefined,
            visualHash: resolvedVisualHash || undefined,
            pageVisualHashes: resolvedPageVisualHashes,
            pageCount: resolvedPageCount || undefined,
            canonicalMemoDigits: resolvedCanonMemo || undefined,
            contentSignature: resolvedSignature || undefined,
            title: newDoc.title,
            category: newDoc.category,
            authority: newDoc.authority,
            memoNo: newDoc.memoNo,
            docDate: newDoc.docDate,
            description: newDoc.description,
            source: 'Direct Admin Upload',
            senderName: 'এডমিন',
            autoAnalyze: false,
            existingDocs: ignoreDuplicateOverride ? undefined : buildExistingDocsPayload(),
            ignoreDuplicate: ignoreDuplicateOverride
          },
          { maxAttempts: 5 }
        );

        if (uploadResult.duplicateDetected && uploadResult.duplicateInfo) {
          setAiDuplicateMatch(uploadResult.duplicateInfo);
          setIgnoreDuplicateOverride(false);
          alert(
            `⚠️ এআই যাচাইয়ে দেখা গেছে এই ডকুমেন্টটি পূর্বেই আপলোড করা হয়েছে!\n\nপূর্বের শিরোনাম: "${uploadResult.duplicateInfo.matchedTitle}"\nকারণ: ${uploadResult.duplicateInfo.reason}\n\nআলাদা নথি হিসেবে আপলোড করতে চাইলে উপরের সতর্কবার্তায় "সতর্কবার্তা উপেক্ষা করে আপলোড করুন" বাটনে ক্লিক করে পুনরায় জমা দিন।`
          );
          return;
        }
        if (!uploadResult.success || !uploadResult.uploadedToArchive) {
          alert(
            `❌ Archive.org-এ ফাইল আপলোড ব্যর্থ হয়েছে:\n${uploadResult.error || 'Archive.org সার্ভার থেকে সাড়া পাওয়া যায়নি।'}\n\nআপনার নির্দেশনা অনুযায়ী Supabase-এ কোনো ফাইল সংরক্ষণ করা হয়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।`
          );
          return;
        }

        confirmedArchiveId = uploadResult.archiveId || cleanId;
        confirmedFileName = uploadResult.originalFileName || uploadedFileMeta.name;
        confirmedDownloadUrl =
          uploadResult.archiveDownloadUrl ||
          `https://archive.org/download/${confirmedArchiveId}/${encodeURIComponent(confirmedFileName)}`;

        // Keep data URL strictly in memory for instant preview in the current session while Archive.org finishes indexing
        setSessionPreviewMap(prev => ({ ...prev, [docId]: uploadedFileMeta.data }));
      }

      // Build lightweight metadata record with ZERO file bytes (fileData is never persisted to Supabase or localStorage)
      const payload: ExtendedArchiveDoc = {
        id: docId,
        title: newDoc.title,
        category: newDoc.category,
        archiveId: confirmedArchiveId,
        docDate: newDoc.docDate,
        description: newDoc.description,
        memoNo: newDoc.memoNo,
        authority: newDoc.authority,
        tags: newDoc.tags,
        originalFileName: confirmedFileName,
        archiveDownloadUrl: confirmedDownloadUrl,
        fileHash: resolvedFileHash || undefined,
        visualHash: resolvedVisualHash || undefined,
        pageVisualHashes: resolvedPageVisualHashes,
        pageCount: resolvedPageCount || undefined,
        canonicalMemoDigits: resolvedCanonMemo || undefined,
        contentSignature: resolvedSignature || undefined,
        status: 'approved',
        uploadedBy: 'Admin',
        createdAt: editingDoc ? editingDoc.createdAt : new Date().toISOString(),
        keyTakeaway: uploadedFileMeta ? undefined : editingDoc?.keyTakeaway
      };

      // 2. Update local state & localStorage (metadata only, zero fileData)
      setDocuments(prev => {
        const existingIdx = prev.findIndex(d => d.id === docId);
        let updated: ExtendedArchiveDoc[];
        if (existingIdx >= 0) {
          updated = [...prev];
          updated[existingIdx] = payload;
        } else {
          updated = [payload, ...prev];
        }
        try {
          localStorage.setItem('audit_criteria_documents', JSON.stringify(stripFileDataFromDocs(updated)));
        } catch (e) {}
        return updated;
      });

      if (selectedDoc && selectedDoc.id === docId) {
        setSelectedDoc(payload);
      }

      setShowAddModal(false);
      setEditingDoc(null);
      setIsAnalyzingAI(false);
      setAiSuccessMessage(null);
      setAiDuplicateMatch(null);
      setIgnoreDuplicateOverride(false);
      setNewDocFile(null);
      setNewDoc({
        title: '',
        category: 'সার্কুলার',
        archiveId: '',
        docDate: '',
        description: '',
        memoNo: '',
        authority: '',
        tags: ''
      });

      // 3. Save metadata pointer to Server API (no fileData)
      try {
        await fetch('/api/admin/documents', {
          method: 'POST',
          headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ doc: payload })
        });
      } catch (e) {}

      // 4. Save lightweight catalog pointer ONLY (no file bytes) to Supabase
      try {
        await supabase.from('settlement_entries').upsert({
          id: docId,
          content: JSON.stringify(payload),
          created_at: payload.createdAt
        });
      } catch (err) {
        console.error("Supabase upsert error:", err);
      }

      alert(
        uploadedFileMeta
          ? (editingDoc
              ? "✅ ফাইলটি Archive.org-এ আপলোড ও ডকুমেন্ট আপডেট হয়েছে!"
              : "✅ ডকুমেন্টটি সফলভাবে সরাসরি Archive.org-এ জমা ও প্রকাশিত হয়েছে!")
          : (editingDoc
              ? "ডকুমেন্ট সফলভাবে আপডেট হয়েছে!"
              : "নতুন ডকুমেন্ট সরাসরি প্রকাশিত হয়েছে!")
      );
    } catch (err: any) {
      alert('❌ আপলোড বা সংরক্ষণে ত্রুটি হয়েছে: ' + (err?.message || 'অজানা ত্রুটি'));
    } finally {
      setIsPublishing(false);
    }
  };

  const applyUpdatedDocumentDescription = async (
    doc: ExtendedArchiveDoc,
    newDescription: string,
    extraKeyTakeaway?: DocumentKeyTakeaway
  ) => {
    if (!effectiveAdmin) return;
    const trimmedDesc = newDescription.trim();
    const { fileData: _omitFileData, ...docWithoutFileData } = doc;
    const nextKeyTakeaway = extraKeyTakeaway || doc.keyTakeaway;
    const lightweightUpdatedDoc: ExtendedArchiveDoc = {
      ...docWithoutFileData,
      description: trimmedDesc,
      ...(nextKeyTakeaway ? { keyTakeaway: nextKeyTakeaway } : {})
    };

    setDocuments(prev => {
      const updatedList = prev.map(d =>
        d.id === doc.id
          ? {
              ...d,
              description: trimmedDesc,
              ...(nextKeyTakeaway ? { keyTakeaway: nextKeyTakeaway } : {})
            }
          : d
      );
      try {
        localStorage.setItem('audit_criteria_documents', JSON.stringify(stripFileDataFromDocs(updatedList)));
      } catch (e) {}
      return updatedList;
    });

    setSelectedDoc(prev =>
      prev && prev.id === doc.id
        ? {
            ...prev,
            description: trimmedDesc,
            ...(nextKeyTakeaway ? { keyTakeaway: nextKeyTakeaway } : {})
          }
        : prev
    );

    try {
      await fetch('/api/admin/documents', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ doc: lightweightUpdatedDoc })
      });
    } catch (e) {}

    try {
      await supabase.from('settlement_entries').upsert({
        id: lightweightUpdatedDoc.id,
        content: JSON.stringify(lightweightUpdatedDoc),
        created_at: lightweightUpdatedDoc.createdAt || new Date().toISOString()
      });
    } catch (e) {}
  };

  const handleSaveInlineDescription = async (doc: ExtendedArchiveDoc) => {
    if (!effectiveAdmin || isSavingDescriptionDocId === doc.id) return;
    setDescriptionActionError(null);
    setIsSavingDescriptionDocId(doc.id);
    try {
      await applyUpdatedDocumentDescription(doc, inlineDescriptionDraft);
      setIsEditingDescriptionInline(false);
    } catch (err: any) {
      setDescriptionActionError(err?.message || 'বিবরণ সংরক্ষণ করা যায়নি।');
    } finally {
      setIsSavingDescriptionDocId(prev => (prev === doc.id ? null : prev));
    }
  };

  const handleGenerateDescriptionWithAI = async (doc: ExtendedArchiveDoc) => {
    if (!effectiveAdmin || isGeneratingDescriptionDocId === doc.id) return;
    setDescriptionActionError(null);
    setIsGeneratingDescriptionDocId(doc.id);
    try {
      const cleanSelectedId = extractCleanId(doc.archiveId);
      const localDataUrl = sessionPreviewMap[doc.id] || doc.fileData || '';
      const canSendInlineBase64 =
        typeof localDataUrl === 'string' &&
        localDataUrl.startsWith('data:') &&
        localDataUrl.length < 3.5 * 1024 * 1024;

      const res = await summarizeDocumentWithAI({
        fileBase64: canSendInlineBase64 ? localDataUrl : undefined,
        archiveId: cleanSelectedId,
        fileName: doc.originalFileName,
        downloadUrl: doc.archiveDownloadUrl,
        title: doc.title,
        memoNo: doc.memoNo,
        authority: doc.authority
      });

      if (!res.success || !res.data) {
        setDescriptionActionError(res.error || 'এআই দিয়ে ডকুমেন্টটির বিবরণ তৈরি করা যায়নি। চাইলে ম্যানুয়ালি লিখতে পারেন।');
        return;
      }

      if (res.data.isUnclear) {
        setDescriptionActionError(
          res.data.unclearNote || 'ডকুমেন্টটির লেখা অস্পষ্ট হওয়ায় এআই নিশ্চিতভাবে বিবরণ তৈরি করতে পারেনি। অনুগ্রহ করে ম্যানুয়ালি লিখুন।'
        );
        setInlineDescriptionDraft(getCleanDocDescription(doc));
        setIsEditingDescriptionInline(true);
        return;
      }

      const generatedDesc = (res.data.summary || '').trim();
      if (!generatedDesc) {
        setDescriptionActionError('এআই বিবরণ তৈরি করতে পারেনি। অনুগ্রহ করে ম্যানুয়ালি লিখুন।');
        setInlineDescriptionDraft(getCleanDocDescription(doc));
        setIsEditingDescriptionInline(true);
        return;
      }

      await applyUpdatedDocumentDescription(doc, generatedDesc, doc.keyTakeaway || res.data);
      setIsEditingDescriptionInline(false);
    } catch (err: any) {
      setDescriptionActionError(err?.message || 'বিবরণ তৈরি করতে ত্রুটি হয়েছে। অনুগ্রহ করে ম্যানুয়ালি লিখুন।');
    } finally {
      setIsGeneratingDescriptionDocId(prev => (prev === doc.id ? null : prev));
    }
  };

  const isGarbledDocTitle = (rawTitle?: string): boolean => {
    const stripped = String(rawTitle || '')
      .replace(/\[অংশ\s*[০-৯0-9]+\s*\/\s*[০-৯0-9]+\]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!stripped) return true;

    if (/\.(?:jpe?g|png|webp|gif|pdf)$/i.test(stripped)) return true;

    const bnWords = stripped.match(/[\u0980-\u09FF]{2,}/g) || [];
    if (/^(?:img|dsc|vid|scan|camscanner|screenshot|whatsapp\s*image|fb_img|pxl|mvimg)[_\-\s\d]/i.test(stripped) && bnWords.length < 3) {
      return true;
    }

    // Long unbroken digit codes (>= 6 digits, e.g. camera timestamps / FB / WhatsApp IDs)
    if (/(?:\d{6,}|[০-৯]{6,})/.test(stripped) && bnWords.length < 3) {
      return true;
    }

    const genericSingleWords = new Set(['সার্কুলার', 'অফিস', 'আদেশ', 'গেজেট', 'নথি', 'ডকুমেন্ট', 'অন্যান্য', 'untitled', 'document']);
    if (genericSingleWords.has(stripped.toLowerCase())) {
      return true;
    }

    if (bnWords.length === 0) {
      if (/_/.test(stripped) || /^\d[\d\s\-_n.]*$/i.test(stripped)) return true;
      const readableEnWords = stripped
        .split(/\s+/)
        .filter(w => /[a-zA-Z]{3,}/.test(w) && !/^(?:img|dsc|vid|scan|copy|page)$/i.test(w));
      if (readableEnWords.length < 2) return true;
    }

    return false;
  };

  const findNextGarbledVaultDoc = (currentDocId: string, excludedIds: Set<string>): ExtendedArchiveDoc | null => {
    if (!Array.isArray(sortedAllDocs) || sortedAllDocs.length === 0) return null;
    const currentIdx = sortedAllDocs.findIndex(d => d.id === currentDocId);
    const startIdx = currentIdx >= 0 ? currentIdx + 1 : 0;

    for (let i = startIdx; i < sortedAllDocs.length; i++) {
      const candidate = sortedAllDocs[i];
      if (!excludedIds.has(candidate.id) && isGarbledDocTitle(candidate.title)) {
        return candidate;
      }
    }
    for (let i = 0; i < startIdx; i++) {
      const candidate = sortedAllDocs[i];
      if (!excludedIds.has(candidate.id) && isGarbledDocTitle(candidate.title)) {
        return candidate;
      }
    }
    return null;
  };

  const scheduleAutoAdvanceAfterFixedTitle = (completedDocId: string) => {
    clearAutoNextGarbledTimer();
    const nextGarbled = findNextGarbledVaultDoc(completedDocId, new Set([completedDocId]));
    if (!nextGarbled) {
      setFixTitleAutoNextNotice({
        docId: completedDocId,
        status: 'done',
        message: 'শিরোনাম সেভ হয়েছে! ভল্টে আর কোনো হিজিবিজি শিরোনামযুক্ত ডকুমেন্ট নেই।'
      });
      return;
    }

    setFixTitleAutoNextNotice({
      docId: completedDocId,
      status: 'advancing',
      message: 'শিরোনাম সেভ হয়েছে, পরবর্তী হিজিবিজি ডকুমেন্টে যাচ্ছে...',
      nextDocTitle: nextGarbled.title
    });

    autoNextGarbledTimerRef.current = setTimeout(() => {
      autoNextGarbledTimerRef.current = null;
      setFixTitleAutoNextNotice(null);
      setSelectedDoc(nextGarbled);
    }, 3000);
  };

  const applyFixedDocumentTitle = async (doc: ExtendedArchiveDoc, newTitle: string) => {
    const trimmedTitle = newTitle.trim();
    if (!trimmedTitle) return;

    const { fileData: _omitFileData, ...docWithoutFileData } = doc;
    const lightweightUpdatedDoc: ExtendedArchiveDoc = {
      ...docWithoutFileData,
      title: trimmedTitle
    };

    setDocuments(prev => {
      const updatedList = prev.map(d =>
        d.id === doc.id ? { ...d, title: trimmedTitle } : d
      );
      try {
        localStorage.setItem('audit_criteria_documents', JSON.stringify(stripFileDataFromDocs(updatedList)));
      } catch (e) {}
      return updatedList;
    });

    setSelectedDoc(prev =>
      prev && prev.id === doc.id ? { ...prev, title: trimmedTitle } : prev
    );

    try {
      await fetch('/api/admin/documents', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ doc: lightweightUpdatedDoc })
      });
    } catch (e) {}

    try {
      await supabase.from('settlement_entries').upsert({
        id: lightweightUpdatedDoc.id,
        content: JSON.stringify(lightweightUpdatedDoc),
        created_at: lightweightUpdatedDoc.createdAt || new Date().toISOString()
      });
    } catch (e) {}

    scheduleAutoAdvanceAfterFixedTitle(doc.id);
  };

  const handleFixDocumentTitle = async (doc: ExtendedArchiveDoc) => {
    if (!effectiveAdmin || isFixingTitleDocId === doc.id) return;
    clearAutoNextGarbledTimer();
    setFixTitleError(null);
    setFixTitleAutoNextNotice(null);
    setFixTitleDuplicateAlert(null);
    setConfirmDeleteDuplicateDocId(null);
    setFixTitleComparisonPair(null);
    setIsFixingTitleDocId(doc.id);

    try {
      const cleanSelectedId = extractCleanId(doc.archiveId);
      const localDataUrl = sessionPreviewMap[doc.id] || doc.fileData || '';
      const canSendInlineBase64 =
        typeof localDataUrl === 'string' &&
        localDataUrl.startsWith('data:') &&
        localDataUrl.length < 3.5 * 1024 * 1024;

      // Pre-select up to 35 strongest candidates before AI call (memo/date/category/recent)
      const docNormMemo = normalizeMemoForDupCheck(doc.memoNo);
      const docNormDate = normalizeDateForDupCheck(doc.docDate);
      const preScored = documents
        .filter(d => d.id !== doc.id && !hasConflictingPartTags(doc.title, d.title))
        .map(d => {
          let s = 0;
          const dMemo = normalizeMemoForDupCheck(d.memoNo);
          const dDate = normalizeDateForDupCheck(d.docDate);
          if (docNormMemo && dMemo && docNormMemo === dMemo) s += 5;
          if (docNormDate && dDate && docNormDate === dDate) s += 2;
          if (doc.category && d.category === doc.category) s += 0.5;
          s += computeFuzzyTitleScore(doc.title || '', d.title || '');
          return { d, s };
        })
        .sort((a, b) => b.s - a.s)
        .slice(0, 35)
        .map(({ d }): ExistingDocCheckItem => ({
          id: d.id,
          title: d.title,
          memoNo: d.memoNo,
          docDate: d.docDate,
          authority: d.authority,
          location: 'vault'
        }));

      const res = await fixDocumentTitleWithAI({
        fileBase64: canSendInlineBase64 ? localDataUrl : undefined,
        archiveId: cleanSelectedId,
        fileName: doc.originalFileName,
        downloadUrl: doc.archiveDownloadUrl,
        category: doc.category,
        memoNo: doc.memoNo,
        authority: doc.authority,
        currentTitle: doc.title,
        existingDocs: preScored
      });

      if (!res.success || !res.data?.title) {
        setFixTitleError(res.error || 'ডকুমেন্টটির শিরোনাম তৈরি করা যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
        return;
      }

      const suggestedTitle = res.data.title.trim();
      const extractedMemoNo = (res.data.memoNo || '').trim();
      const extractedDocDate = (res.data.docDate || '').trim();
      const effectiveMemoNo = (doc.memoNo || extractedMemoNo || '').trim();
      const effectiveDocDate = (doc.docDate || extractedDocDate || '').trim();
      const effNormMemo = normalizeMemoForDupCheck(effectiveMemoNo);
      const effNormDate = normalizeDateForDupCheck(effectiveDocDate);

      let confirmedMatch: { matchedDoc: ExtendedArchiveDoc; reason: string } | null = null;

      // Stage 1 check: duplicate identified during document read
      if (res.data.duplicateMatch?.isDuplicate) {
        const aiMatchDoc = documents.find(
          d =>
            d.id !== doc.id &&
            ((res.data?.duplicateMatch?.matchedId && d.id === res.data.duplicateMatch.matchedId) ||
              (res.data?.duplicateMatch?.matchedTitle && d.title === res.data.duplicateMatch.matchedTitle))
        );
        if (aiMatchDoc && !hasConflictingPartTags(doc.title, aiMatchDoc.title)) {
          confirmedMatch = {
            matchedDoc: aiMatchDoc,
            reason:
              res.data.duplicateMatch.reason ||
              'ডকুমেন্টটি ভল্টে পূর্বে সংরক্ষিত নথির সাথে মিল রয়েছে।'
          };
        }
      }

      // Stage 2 check: Whole-vault scan across 100% of documents using newly extracted title/memo/date
      if (!confirmedMatch) {
        const wholeVaultMatches = documents
          .filter(other => other.id !== doc.id && !hasConflictingPartTags(doc.title, other.title))
          .map(other => {
            const otherMemo = normalizeMemoForDupCheck(other.memoNo);
            const otherDate = normalizeDateForDupCheck(other.docDate);

            // Guard against clearly conflicting non-empty memos or dates
            const sameMemo = Boolean(effNormMemo && otherMemo && effNormMemo.length >= 5 && effNormMemo === otherMemo);
            const conflictingMemo = Boolean(
              effNormMemo && otherMemo && effNormMemo.length >= 6 && otherMemo.length >= 6 && effNormMemo !== otherMemo
            );
            const conflictingDate = Boolean(effNormDate && otherDate && effNormDate !== otherDate);

            if (conflictingMemo && !sameMemo) {
              return { other, score: 0, sameMemo: false, titleScore: 0 };
            }

            const titleScore = computeFuzzyTitleScore(suggestedTitle, other.title || '');
            let combinedScore = titleScore;
            if (sameMemo) {
              combinedScore = Math.max(combinedScore, 0.85) + 0.15;
            }
            if (conflictingDate && !sameMemo) {
              combinedScore *= 0.55;
            }
            return { other, score: combinedScore, sameMemo, titleScore };
          })
          .filter(item => item.score >= 0.42 || item.sameMemo)
          .sort((a, b) => b.score - a.score);

        const topCandidate = wholeVaultMatches[0];
        if (topCandidate) {
          if (
            topCandidate.titleScore >= 0.9 ||
            (topCandidate.sameMemo && topCandidate.titleScore >= 0.42)
          ) {
            confirmedMatch = {
              matchedDoc: topCandidate.other,
              reason: topCandidate.sameMemo
                ? 'স্মারক নম্বর ও বিষয়বস্তু ভল্টে পূর্বে সংরক্ষিত নথির সাথে হুবহু মিলে গেছে।'
                : 'তৈরিকৃত শিরোনাম ভল্টে পূর্বে সংরক্ষিত একটি নথির সাথে প্রায় হুবহু মিলে গেছে।'
            };
          } else {
            // Fast semantic verification across top fuzzy whole-vault candidates
            const verifyCandidates: ExistingDocCheckItem[] = wholeVaultMatches.slice(0, 12).map(({ other }) => ({
              id: other.id,
              title: other.title,
              memoNo: other.memoNo,
              docDate: other.docDate,
              authority: other.authority,
              location: 'vault'
            }));

            const verifyRes = await verifyFixedTitleDuplicateWithAI({
              suggestedTitle,
              currentTitle: doc.title,
              memoNo: effectiveMemoNo || undefined,
              docDate: effectiveDocDate || undefined,
              category: doc.category,
              authority: doc.authority,
              candidates: verifyCandidates
            });

            if (verifyRes.success && verifyRes.duplicateMatch?.isDuplicate) {
              const verifiedDoc = documents.find(
                d =>
                  d.id !== doc.id &&
                  ((verifyRes.duplicateMatch?.matchedId && d.id === verifyRes.duplicateMatch.matchedId) ||
                    (verifyRes.duplicateMatch?.matchedTitle && d.title === verifyRes.duplicateMatch.matchedTitle))
              );
              if (verifiedDoc && !hasConflictingPartTags(doc.title, verifiedDoc.title)) {
                confirmedMatch = {
                  matchedDoc: verifiedDoc,
                  reason:
                    verifyRes.duplicateMatch.reason ||
                    'নতুন শিরোনাম ও বিষয়বস্তু ভল্টে পূর্বে সংরক্ষিত নথির সাথে একই বলে শনাক্ত হয়েছে।'
                };
              }
            }
          }
        }
      }

      if (confirmedMatch) {
        setFixTitleDuplicateAlert({
          docId: doc.id,
          suggestedTitle,
          extractedMemoNo: extractedMemoNo || undefined,
          extractedDocDate: extractedDocDate || undefined,
          matchedDoc: confirmedMatch.matchedDoc,
          reason: confirmedMatch.reason
        });
        return;
      }

      await applyFixedDocumentTitle(doc, suggestedTitle);
    } catch (err: any) {
      setFixTitleError(err?.message || 'শিরোনাম ঠিক করতে অপ্রত্যাশিত ত্রুটি হয়েছে।');
    } finally {
      setIsFixingTitleDocId(prev => (prev === doc.id ? null : prev));
    }
  };

  const handleDelete = async (id: string, options?: { skipClearSelectedDoc?: boolean }) => {
    if (!effectiveAdmin) return;

    // 1. Update local state & localStorage
    setDocuments(prev => {
      const updated = prev.filter(d => d.id !== id);
      try {
        localStorage.setItem('audit_criteria_documents', JSON.stringify(stripFileDataFromDocs(updated)));
      } catch (e) {}
      return updated;
    });
    if (!options?.skipClearSelectedDoc && selectedDoc?.id === id) setSelectedDoc(null);

    // 2. Delete from Server API
    try {
      await fetch('/api/admin/documents', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ deleteId: id })
      });
    } catch (e) {}

    // 3. Delete from Supabase
    try {
      await supabase.from('settlement_entries').delete().eq('id', id);
    } catch (err) {
      console.error("Supabase delete error:", err);
    }
  };

  const handleDeleteAllVaultDocuments = async () => {
    if (!effectiveAdmin || !isVaultBulkDeleteEnabled || isDeletingAllVault) return;
    if (!deleteAllVaultAckChecked || deleteAllVaultConfirmText.trim().toUpperCase() !== 'DELETE') return;

    const PROTECTED_SETTLEMENT_IDS = new Set([
      'doc_whitelisted_emails',
      'doc_uploader_emails',
      'doc_audit_register_emails',
      'doc_bkash_payment_requests',
      'doc_user_subscriptions',
      'doc_bkash_payment_number',
      'doc_lock_settings',
      'doc_bulk_delete_settings'
    ]);

    setIsDeletingAllVault(true);
    setDeleteAllVaultError(null);

    try {
      if (vaultBackfillStatus.isRunning) {
        handleStopVaultBackfill();
      }

      const idsToDelete = new Set<string>();
      documents.forEach((doc) => {
        if (doc?.id && !DEMO_DOC_IDS.includes(doc.id) && !PROTECTED_SETTLEMENT_IDS.has(doc.id)) {
          idsToDelete.add(doc.id);
        }
      });

      // 1. Query Supabase for any paginated/orphan vault doc_* rows (never touching config/whitelist/subscription rows)
      if (isSupabaseConfigured) {
        const PAGE_SIZE = 1000;
        let from = 0;
        while (true) {
          const { data, error } = await supabase
            .from('settlement_entries')
            .select('id, content')
            .like('id', 'doc_%')
            .order('id', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);

          if (error) {
            throw new Error(`Supabase থেকে ভল্ট ডকুমেন্ট যাচাই করতে সমস্যা হয়েছে: ${error.message}`);
          }
          if (!Array.isArray(data) || data.length === 0) break;

          data.forEach((row: any) => {
            if (!row?.id || PROTECTED_SETTLEMENT_IDS.has(row.id) || DEMO_DOC_IDS.includes(row.id)) return;
            let parsedContent: any = row.content;
            if (typeof parsedContent === 'string') {
              try {
                parsedContent = JSON.parse(parsedContent);
              } catch {
                parsedContent = null;
              }
            }
            const looksLikeVaultDoc =
              parsedContent &&
              typeof parsedContent === 'object' &&
              !Array.isArray(parsedContent) &&
              ('title' in parsedContent || 'archiveId' in parsedContent || 'memoNo' in parsedContent || 'category' in parsedContent);
            if (looksLikeVaultDoc || /^doc_\d+/.test(String(row.id))) {
              idsToDelete.add(String(row.id));
            }
          });

          if (data.length < PAGE_SIZE) break;
          from += PAGE_SIZE;
        }

        const allIds = Array.from(idsToDelete);
        const CHUNK_SIZE = 100;
        for (let i = 0; i < allIds.length; i += CHUNK_SIZE) {
          const chunk = allIds.slice(i, i + CHUNK_SIZE);
          const { error: delErr } = await supabase
            .from('settlement_entries')
            .delete()
            .in('id', chunk);
          if (delErr) {
            throw new Error(`Supabase থেকে ডকুমেন্ট মুছতে ব্যর্থ হয়েছে: ${delErr.message}`);
          }
        }
      }

      // 2. Clear Server API document store
      try {
        const res = await fetch('/api/admin/documents', {
          method: 'POST',
          headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ documents: [] })
        });
        if (!res.ok) {
          console.warn('Server API clear vault documents returned status:', res.status);
        }
      } catch (serverErr) {
        console.warn('Server API clear vault documents error:', serverErr);
      }

      // 3. Clear React state & localStorage cache
      setDocuments([]);
      setSelectedDoc(null);
      setVisibleCount(INITIAL_VISIBLE_DOCS);
      try {
        localStorage.setItem('audit_criteria_documents', JSON.stringify([]));
      } catch (e) {}

      setShowDeleteAllVaultModal(false);
      setDeleteAllVaultAckChecked(false);
      setDeleteAllVaultConfirmText('');
      setIsVaultBulkDeleteEnabled(false);
      void saveVaultBulkDeleteStatus(false);
    } catch (err: any) {
      console.error('Bulk vault delete failed:', err);
      setDeleteAllVaultError(
        err?.message || 'সব ডকুমেন্ট মুছতে গিয়ে অপ্রত্যাশিত ত্রুটি হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
      );
    } finally {
      setIsDeletingAllVault(false);
    }
  };

  const handleAddWhitelistedEmail = async (email: string) => {
    const trimmed = email.trim().toLowerCase();
    if (!trimmed) return;
    if (!whitelistedEmails.some(e => e.toLowerCase() === trimmed)) {
      const updated = normalizeWhitelistArray([...whitelistedEmails, trimmed]);
      setWhitelistedEmails(updated);
      localStorage.setItem('audit_doc_whitelisted_emails', JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('whitelisted-emails-updated', { detail: updated }));
      await saveWhitelistedEmailsToDb(updated);
    }
  };

  const handleRemoveWhitelistedEmail = async (email: string) => {
    const trimmed = email.trim().toLowerCase();
    const updated = normalizeWhitelistArray(whitelistedEmails.filter(e => e.toLowerCase() !== trimmed));
    setWhitelistedEmails(updated);
    localStorage.setItem('audit_doc_whitelisted_emails', JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('whitelisted-emails-updated', { detail: updated }));
    await saveWhitelistedEmailsToDb(updated);

    if (uploaderEmails.some(e => e.toLowerCase() === trimmed)) {
      const updatedUploaders = normalizeWhitelistArray(uploaderEmails.filter(e => e.toLowerCase() !== trimmed));
      setUploaderEmails(updatedUploaders);
      localStorage.setItem('audit_doc_uploader_emails', JSON.stringify(updatedUploaders));
      await saveUploaderEmailsToDb(updatedUploaders);
    }

    if (auditRegisterEmails.some(e => e.toLowerCase() === trimmed)) {
      const updatedAuditReg = normalizeWhitelistArray(auditRegisterEmails.filter(e => e.toLowerCase() !== trimmed));
      setAuditRegisterEmails(updatedAuditReg);
      localStorage.setItem('audit_doc_audit_register_emails', JSON.stringify(updatedAuditReg));
      await saveAuditRegisterEmailsToDb(updatedAuditReg);
    }
  };

  const handleToggleUploaderEmail = async (email: string) => {
    const trimmed = email.trim().toLowerCase();
    if (!trimmed) return;
    if (!whitelistedEmails.some(e => e.toLowerCase() === trimmed)) return;
    const exists = uploaderEmails.some(e => e.toLowerCase() === trimmed);
    const updated = exists
      ? normalizeWhitelistArray(uploaderEmails.filter(e => e.toLowerCase() !== trimmed))
      : normalizeWhitelistArray([...uploaderEmails, trimmed]);
    setUploaderEmails(updated);
    localStorage.setItem('audit_doc_uploader_emails', JSON.stringify(updated));
    await saveUploaderEmailsToDb(updated);
  };

  const handleToggleAuditRegisterEmail = async (email: string) => {
    const trimmed = email.trim().toLowerCase();
    if (!trimmed) return;
    if (!whitelistedEmails.some(e => e.toLowerCase() === trimmed)) return;
    const exists = auditRegisterEmails.some(e => e.toLowerCase() === trimmed);
    const updated = exists
      ? normalizeWhitelistArray(auditRegisterEmails.filter(e => e.toLowerCase() !== trimmed))
      : normalizeWhitelistArray([...auditRegisterEmails, trimmed]);
    setAuditRegisterEmails(updated);
    localStorage.setItem('audit_doc_audit_register_emails', JSON.stringify(updated));
    await saveAuditRegisterEmailsToDb(updated);
  };

  const handleMarkUploaderDocReviewed = async (doc: ExtendedArchiveDoc) => {
    if (!effectiveAdmin || !doc?.id) return;
    const updatedDoc: ExtendedArchiveDoc = { ...doc, uploaderReviewedByAdmin: true };
    setDocuments(prev => {
      const next = prev.map(d => (d.id === doc.id ? updatedDoc : d));
      try {
        localStorage.setItem('audit_criteria_documents', JSON.stringify(stripFileDataFromDocs(next)));
      } catch (e) {}
      return next;
    });
    if (selectedDoc && selectedDoc.id === doc.id) {
      setSelectedDoc(updatedDoc);
    }
    const { fileData: _omit, ...docPayload } = updatedDoc;
    try {
      if (isSupabaseConfigured) {
        await supabase.from('settlement_entries').upsert({
          id: doc.id,
          content: JSON.stringify(docPayload),
          created_at: doc.createdAt || new Date().toISOString()
        });
      }
      await fetch('/api/admin/documents', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ doc: docPayload })
      });
    } catch (e) {}
  };

  const handleVerifyGmail = async (email: string): Promise<boolean> => {
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !sessionUserEmail || trimmed !== sessionUserEmail) return false;
    setCurrentUserEmail(sessionUserEmail);
    setSessionLockedNotice(null);
    registerActiveSession(sessionUserEmail);

    let isW = whitelistedEmails.some(e => e.toLowerCase() === sessionUserEmail);

    let resolvedFromSupabase = false;
    try {
      const { data, error } = await supabase
        .from('settlement_entries')
        .select('*')
        .eq('id', 'doc_whitelisted_emails')
        .maybeSingle();
      if (!error && data && data.content !== undefined && data.content !== null) {
        let parsedList = data.content;
        if (typeof parsedList === 'string') {
          try { parsedList = JSON.parse(parsedList); } catch (e) { parsedList = null; }
        }
        if (Array.isArray(parsedList)) {
          const latestList = normalizeWhitelistArray(parsedList);
          setWhitelistedEmails(latestList);
          localStorage.setItem('audit_doc_whitelisted_emails', JSON.stringify(latestList));
          isW = latestList.includes(sessionUserEmail);
          resolvedFromSupabase = true;
        }
      }
    } catch (e) {}

    if (!resolvedFromSupabase) {
      try {
        const res = await fetch('/api/admin/whitelisted-emails?t=' + Date.now(), {
          cache: 'no-store',
          headers: await getAuthHeaders()
        });
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.emails)) {
            const latestList = normalizeWhitelistArray(data.emails);
            setWhitelistedEmails(latestList);
            localStorage.setItem('audit_doc_whitelisted_emails', JSON.stringify(latestList));
            isW = latestList.includes(sessionUserEmail);
          }
        }
      } catch (e) {}
    }

    recordVisitorLog(sessionUserEmail, isW || Boolean(activeSubscription));
    return isW || Boolean(activeSubscription);
  };

  const handleApprovePayment = async (requestId: string) => {
    const target = paymentRequests.find(r => r.id === requestId);
    if (!target) return;

    const now = new Date();
    const updatedRequests: BkashPaymentRequest[] = paymentRequests.map(r =>
      r.id === requestId ? { ...r, status: 'approved', reviewedAt: now.toISOString() } : r
    );

    const targetEmail = target.email.trim().toLowerCase();
    const existingSub = userSubscriptions.find(s => s.email.trim().toLowerCase() === targetEmail);
    const baseTimeMs =
      existingSub && isSubscriptionActive(existingSub) && existingSub.expiresAt !== 'lifetime'
        ? Math.max(now.getTime(), new Date(existingSub.expiresAt).getTime())
        : now.getTime();
    const newExpiresAt = new Date(baseTimeMs + target.durationDays * 24 * 60 * 60 * 1000).toISOString();

    const matchedPlan = SUBSCRIPTION_PLANS.find(p => p.id === target.planId);
    const newSubRecord: UserSubscriptionRecord = {
      email: targetEmail,
      planId: target.planId,
      planName: target.planName,
      amount: target.amount,
      trxId: target.trxId,
      senderPhone: target.senderPhone,
      startsAt: existingSub && isSubscriptionActive(existingSub) ? existingSub.startsAt : now.toISOString(),
      expiresAt: newExpiresAt,
      approvedAt: now.toISOString(),
      status: 'active',
      downloadLimit: matchedPlan ? matchedPlan.downloadLimit : null,
      downloadsUsed: 0
    };

    const updatedSubs = [
      newSubRecord,
      ...userSubscriptions.filter(s => s.email.trim().toLowerCase() !== targetEmail)
    ];

    setPaymentRequests(updatedRequests);
    setUserSubscriptions(updatedSubs);
    await Promise.all([savePaymentRequests(updatedRequests), saveUserSubscriptions(updatedSubs)]);
  };

  const handleRejectPayment = async (requestId: string, reason?: string) => {
    const updatedRequests: BkashPaymentRequest[] = paymentRequests.map(r =>
      r.id === requestId
        ? { ...r, status: 'rejected', reviewedAt: new Date().toISOString(), rejectionReason: reason }
        : r
    );
    setPaymentRequests(updatedRequests);
    await savePaymentRequests(updatedRequests);
  };

  const handleExtendSubscription = async (email: string, extraDays: number) => {
    const cleanEmail = email.trim().toLowerCase();
    const nowMs = Date.now();
    const updatedSubs: UserSubscriptionRecord[] = userSubscriptions.map(sub => {
      if (sub.email.trim().toLowerCase() !== cleanEmail) return sub;
      const baseMs =
        isSubscriptionActive(sub) && sub.expiresAt !== 'lifetime'
          ? Math.max(nowMs, new Date(sub.expiresAt).getTime())
          : nowMs;
      return {
        ...sub,
        expiresAt: new Date(baseMs + extraDays * 24 * 60 * 60 * 1000).toISOString(),
        status: 'active'
      };
    });
    setUserSubscriptions(updatedSubs);
    await saveUserSubscriptions(updatedSubs);
  };

  const handleRevokeSubscription = async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    const updatedSubs: UserSubscriptionRecord[] = userSubscriptions.map(sub =>
      sub.email.trim().toLowerCase() === cleanEmail ? { ...sub, status: 'revoked' } : sub
    );
    setUserSubscriptions(updatedSubs);
    await saveUserSubscriptions(updatedSubs);
  };

  const handleArchiveGoogleSignIn = async () => {
    setIsGoogleAuthRedirecting(true);
    try {
      localStorage.setItem('audit_oauth_return_tab', 'archive');
    } catch (e) {}
    const res = await signInWithGoogle();
    if (res?.error) {
      setIsGoogleAuthRedirecting(false);
      try {
        localStorage.removeItem('audit_oauth_return_tab');
      } catch (e) {}
    }
  };

  const handleGoogleSignOut = async () => {
    localStorage.removeItem('audit_doc_logged_in_user_email');
    localStorage.removeItem('audit_doc_current_user_email');
    setCurrentUserEmail('');
    try {
      await supabase.auth.signOut();
    } catch (e) {}
  };

  const copyCitation = (doc: ExtendedArchiveDoc) => {
    const text = `স্মারক নং: ${doc.memoNo || 'N/A'}, তারিখ: ${formatPremiumDate(doc.docDate)}, বিষয়: ${doc.title} (${doc.authority || ''})`;
    navigator.clipboard.writeText(text);
    alert('অডিট সাইটেশন কপি করা হয়েছে:\n\n' + text);
  };

  const handleSendFeedback = (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackDoc || !feedbackMessage.trim()) return;

    const docInfo = `স্মারক: ${feedbackDoc.memoNo || 'N/A'}, শিরোনাম: ${feedbackDoc.title}`;
    const text = `হ্যালো এডমিন,\n\nআমি অডিট লাইব্রেরির নিচে উল্লেখিত ডকুমেন্ট/সার্কুলারটি সম্পর্কে মতামত জানাতে চাই:\n📌 ${docInfo}\n\n💬 আমার মতামত:\n${feedbackMessage.trim()}\n\nপ্রেরক: ${feedbackUserName || currentUserEmail || 'সাধারণ ব্যবহারকারী'}`;

    const waNum = paymentNumber.replace(/[^0-9]/g, '');
    const cleanNum = waNum.startsWith('88') ? waNum : '88' + waNum;
    const waUrl = `https://wa.me/${cleanNum}?text=${encodeURIComponent(text)}`;
    window.open(waUrl, '_blank');

    setFeedbackSubmitted(true);
    setTimeout(() => {
      setFeedbackSubmitted(false);
      setFeedbackDoc(null);
      setFeedbackMessage('');
    }, 2200);
  };

  const getDocUploadTimestamp = (doc: ExtendedArchiveDoc): number => {
    if (doc.createdAt) {
      const ts = Date.parse(doc.createdAt);
      if (!isNaN(ts)) return ts;
    }
    const idMatch = doc.id?.match(/(\d{10,13})/);
    if (idMatch) {
      const num = Number(idMatch[1]);
      if (!isNaN(num)) return num;
    }
    if (doc.docDate) {
      const dTs = Date.parse(doc.docDate);
      if (!isNaN(dTs)) return dTs;
    }
    return 0;
  };

  const getDocUploadDateStr = (doc: ExtendedArchiveDoc): string => {
    if (doc.createdAt) {
      const ts = Date.parse(doc.createdAt);
      if (!isNaN(ts)) {
        const d = new Date(ts);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}`;
      }
    }
    const idMatch = doc.id?.match(/(\d{13})/);
    if (idMatch) {
      const ts = Number(idMatch[1]);
      if (!isNaN(ts) && ts > 1500000000000) {
        const d = new Date(ts);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}`;
      }
    }
    return doc.docDate || '';
  };

  const getDocUploadDateTimeDisplay = (doc: ExtendedArchiveDoc): string => {
    if (doc.createdAt) {
      const ts = Date.parse(doc.createdAt);
      if (!isNaN(ts)) {
        return formatEnDhakaArrivalDateTime(new Date(ts).toISOString());
      }
    }
    const idMatch = doc.id?.match(/(\d{13})/);
    if (idMatch) {
      const ts = Number(idMatch[1]);
      if (!isNaN(ts) && ts > 1500000000000) {
        return formatEnDhakaArrivalDateTime(new Date(ts).toISOString());
      }
    }
    return formatEnDayMonthYear(doc.docDate);
  };

  const sortedAllDocs = useMemo(() => {
    const activeSort = effectiveAdmin ? sortOrder : 'newest';
    return [...documents].sort((a, b) => {
      const diff = getDocUploadTimestamp(b) - getDocUploadTimestamp(a);
      if (diff !== 0) return activeSort === 'newest' ? diff : -diff;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });
  }, [documents, sortOrder, effectiveAdmin]);

  // Global fixed top-5 newest documents remain free regardless of search, category filter, or sort order
  const freePreviewDocIds = useMemo(() => {
    const newestDocs = [...documents].sort((a, b) => {
      const diff = getDocUploadTimestamp(b) - getDocUploadTimestamp(a);
      if (diff !== 0) return diff;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });
    return new Set(newestDocs.slice(0, 5).map(d => d.id));
  }, [documents]);

  const isDocGloballyUnlocked = (doc: ExtendedArchiveDoc | null | undefined): boolean => {
    if (!doc) return false;
    if (!isDocumentLockEnabled || isFullyUnlocked) return true;
    if (freePreviewDocIds.has(doc.id)) return true;
    if ((lockMode === 'hybrid' || lockMode === 'free_subscribe') && isFreeSubscribed) return true;
    return false;
  };

  const isDocGloballyDownloadUnlocked = (doc: ExtendedArchiveDoc | null | undefined): boolean => {
    if (!doc) return false;
    if (isFullyUnlocked) return true;
    if (isDocumentLockEnabled && freePreviewDocIds.has(doc.id)) return true;
    if (lockMode === 'free_subscribe' && isFreeSubscribed) return true;
    return false;
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      'সকল': documents.length,
      'সার্কুলার': 0,
      'অফিস আদেশ': 0,
      'গেজেট': 0,
      'অন্যান্য': 0,
    };
    documents.forEach(doc => {
      const cat = (doc.category || 'অন্যান্য').trim();
      if (cat === 'সার্কুলার' || cat === 'অফিস আদেশ' || cat === 'গেজেট') {
        counts[cat] += 1;
      } else {
        counts['অন্যান্য'] += 1;
      }
    });
    return counts;
  }, [documents]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('archive-counts-changed', { detail: categoryCounts }));
  }, [categoryCounts]);

  const normalizeSearchText = (text?: string | null): string => {
    if (!text) return '';
    return text
      .normalize('NFC')
      .replace(/\u09AF\u09BC/g, '\u09DF')
      .replace(/\u09A1\u09BC/g, '\u09DC')
      .replace(/\u09A2\u09BC/g, '\u09DD')
      .replace(/\u09C7\u09BE/g, '\u09CB')
      .replace(/\u09C7\u09D7/g, '\u09CC')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/[০-৯]/g, ch => String('০১২৩৪৫৬৭৮৯'.indexOf(ch)))
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  };

  const BILINGUAL_SEARCH_GROUPS: string[][] = [
    ['draft', 'খসড়া', 'খসড়া'],
    ['policy', 'policies', 'নীতি', 'নীতিমালা', 'পলিসি'],
    ['circular', 'circulars', 'notice', 'notification', 'সার্কুলার', 'বিজ্ঞপ্তি', 'পরিপত্র', 'প্রজ্ঞাপন'],
    ['order', 'office order', 'আদেশ', 'অফিস আদেশ', 'নির্দেশ', 'নির্দেশনা'],
    ['gazette', 'গেজেট'],
    ['guideline', 'guidelines', 'নির্দেশিকা'],
    ['investment', 'investments', 'বিনিয়োগ', 'বিনিয়োগ'],
    ['product', 'products', 'পণ্য', 'পণ্যসমূহ'],
    ['bank', 'banking', 'banks', 'ব্যাংক', 'ব্যাংকিং', 'ব্যাংকসমূহ'],
    ['bangladesh bank', 'bb', 'বাংলাদেশ ব্যাংক', 'কেন্দ্রীয় ব্যাংক', 'কেন্দ্রীয় ব্যাংক'],
    ['islamic', 'islami', 'shariah', 'sharia', 'ইসলামী', 'ইসলামি', 'শরিয়াহ', 'শরিয়াহ'],
    ['salam', 'সালাম'],
    ['istisna', 'ইসতিসনা'],
    ['mudaraba', 'মুদারাবা'],
    ['musharaka', 'মুশারাকা'],
    ['murabaha', 'মুরাবাহা'],
    ['ijara', 'ইজারা'],
    ['wakala', 'ওয়াকালা'],
    ['sukuk', 'সুকুক'],
    ['loan', 'loans', 'credit', 'advance', 'ঋণ', 'অগ্রিম'],
    ['deposit', 'deposits', 'savings', 'আমানত', 'সঞ্চয়', 'সঞ্চয়'],
    ['interest', 'profit', 'rate', 'সুদ', 'মুনাফা', 'হার'],
    ['foreign', 'exchange', 'forex', 'fe', 'fepd', 'বৈদেশিক', 'মুদ্রা', 'রেমিট্যান্স', 'remittance'],
    ['import', 'export', 'আমদানি', 'রপ্তানি', 'রফতানি'],
    ['lc', 'letter of credit', 'এলসি', 'ঋণপত্র'],
    ['scheduled', 'তফসিলি'],
    ['finance', 'financial', 'অর্থ', 'আর্থিক', 'অর্থনীতি'],
    ['audit', 'auditor', 'cag', 'অডিট', 'নিরীক্ষা', 'আপত্তি', 'মীমাংসা'],
    ['pension', 'gratuity', 'retirement', 'prl', 'lpr', 'পেনশন', 'গ্র্যাচুইটি', 'অবসর', 'পিআরএল'],
    ['allowance', 'allowances', 'ta', 'da', 'tada', 'ভাতা', 'ভ্রমণ', 'মহার্ঘ'],
    ['salary', 'pay', 'scale', 'grade', 'increment', 'বেতন', 'স্কেল', 'গ্রেড', 'ইনক্রিমেন্ট'],
    ['tax', 'vat', 'ait', 'tds', 'nbr', 'কর', 'আয়কর', 'আয়কর', 'ভ্যাট', 'মূসক', 'উৎস'],
    ['leave', 'maternity', 'earned', 'ছুটি', 'অর্জিত', 'মাতৃত্ব'],
    ['tender', 'procurement', 'ppa', 'ppr', 'টেন্ডার', 'দরপত্র', 'ক্রয়', 'ক্রয়', 'সংগ্রহ'],
    ['budget', 'expenditure', 'fund', 'grant', 'বাজেট', 'ব্যয়', 'ব্যয়', 'তহবিল', 'বরাদ্দ', 'অনুদান'],
    ['amendment', 'revision', 'revised', 'update', 'সংশোধন', 'সংশোধিত', 'পরিবর্তন', 'হালনাগাদ'],
    ['extension', 'extended', 'deadline', 'মেয়াদ', 'মেয়াদ', 'বৃদ্ধি', 'সময়সীমা', 'সময়সীমা'],
    ['committee', 'meeting', 'কমিটি', 'সভা', 'বৈঠক'],
    ['report', 'return', 'statement', 'রিপোর্ট', 'প্রতিবেদন', 'রিটার্ন', 'বিবরণী'],
    ['insurance', 'বীমা', 'বিমা'],
    ['mobile', 'mfs', 'মোবাইল', 'বিকাশ'],
    ['digital', 'online', 'ডিজিটাল', 'অনলাইন'],
    ['agriculture', 'agricultural', 'krishi', 'কৃষি'],
    ['sme', 'cottage', 'micro', 'ক্ষুদ্র', 'মাঝারি', 'এসএমই'],
    ['green', 'sustainable', 'climate', 'সবুজ', 'টেকসই', 'জলবায়ু', 'জলবায়ু'],
    ['risk', 'compliance', 'ঝুঁকি', 'কমপ্লায়েন্স', 'পরিপালন'],
    ['treasury', 'bond', 'bill', 'ট্রেজারি', 'বন্ড', 'বিল'],
    ['public', 'government', 'govt', 'সরকারি', 'জনপ্রশাসন'],
    ['regulation', 'rule', 'rules', 'act', 'law', 'বিধি', 'বিধিমালা', 'আইন', 'প্রবিধান', 'প্রবিধি'],
    ['ministry', 'division', 'department', 'directorate', 'মন্ত্রণালয়', 'মন্ত্রণালয়', 'বিভাগ', 'অধিদপ্তর', 'পরিদপ্তর'],
    ['company', 'companies', 'institution', 'institutions', 'কোম্পানি', 'প্রতিষ্ঠান', 'সংস্থা'],
    ['card', 'cards', 'debit', 'credit card', 'কার্ড'],
    ['cash', 'incentive', 'subsidy', 'নগদ', 'প্রণোদনা', 'ভর্তুকি']
  ];

  const SEARCH_STOP_WORDS = new Set([
    'সংক্রান্ত', 'বিষয়ে', 'বিষয়ে', 'বিষয়ক', 'বিষয়ক', 'ব্যাপারে', 'সম্পর্কে', 'সমূহ',
    'এর', 'থেকে', 'জন্য', 'নিয়ে', 'নিয়ে', 'এবং', 'অথবা', 'ও', 'বা', 'কি', 'কী',
    'কোন', 'কোনো', 'একটি', 'একটা', 'যে', 'যা', 'তা', 'দিয়ে', 'দিয়ে', 'হলে', 'করে', 'করা',
    'the', 'and', 'for', 'with', 'from', 'about', 'of', 'in', 'on', 'to', 'a', 'an', 'is', 'are', 'regarding', 'related', 'concerning', 'by'
  ]);

  const stripBanglaSuffix = (token: string): string => {
    if (token.length <= 3) return token;
    const suffixes = ['সমূহের', 'সমূহ', 'গুলোর', 'গুলো', 'গুলির', 'গুলি', 'য়ের', 'ের', 'টির', 'টি', 'টা', 'কে', 'তে', 'য়ে', 'য়'];
    for (const suf of suffixes) {
      if (token.endsWith(suf) && token.length - suf.length >= 2) {
        return token.slice(0, -suf.length);
      }
    }
    return token;
  };

  const expandSearchToken = (token: string): string[] => {
    const out = new Set<string>([token]);
    const stem = stripBanglaSuffix(token);
    if (stem !== token && stem.length >= 2) {
      out.add(stem);
    }
    for (const group of BILINGUAL_SEARCH_GROUPS) {
      const matched = group.some((rawTerm) => {
        const term = normalizeSearchText(rawTerm);
        return (
          term === token ||
          term === stem ||
          (token.length >= 3 && (term.includes(token) || token.includes(term))) ||
          (stem.length >= 3 && (term.includes(stem) || stem.includes(term)))
        );
      });
      if (matched) {
        group.forEach((rawTerm) => out.add(normalizeSearchText(rawTerm)));
      }
    }
    return Array.from(out);
  };

  const isGenericPlaceholderDescription = (rawDesc?: string | null): boolean => {
    const norm = normalizeSearchText(rawDesc);
    if (!norm) return true;
    if (
      norm === normalizeSearchText('হোয়াটসঅ্যাপ/মোবাইল থেকে সংগৃহীত সার্কুলার।') ||
      norm === normalizeSearchText('হোয়াটসঅ্যাপ/মোবাইল থেকে সংগৃহীত সার্কুলার') ||
      norm === normalizeSearchText('অডিট ক্রাইটেরিয়া ভল্টে সংরক্ষিত সরকারি সার্কুলার।') ||
      norm === normalizeSearchText('অডিট ক্রাইটেরিয়া ভল্টে সংরক্ষিত সরকারি সার্কুলার') ||
      norm === normalizeSearchText('সংগৃহীত সরকারি সার্কুলার।') ||
      norm === normalizeSearchText('সংগৃহীত সরকারি সার্কুলার')
    ) {
      return true;
    }
    if (/^.+ থেকে সংগৃহীত সরকারি সার্কুলার[।.]?$/.test(norm)) {
      return true;
    }
    return false;
  };

  const getCleanDocDescription = (doc?: ExtendedArchiveDoc | null): string => {
    const raw = doc?.description ? String(doc.description).trim() : '';
    if (!raw || isGenericPlaceholderDescription(raw)) return '';
    return raw;
  };

  const SEARCH_WORD_SPLIT_REGEX = /[\s,.;:!?()[\]{}"'`~|/\\'"''""—–-]+/;
  const BANGLA_MATRA_OR_HASANTA_REGEX = /[\u09BC\u09BE-\u09CD\u09D7]/;

  const splitSearchWords = (normalizedText: string): string[] => {
    if (!normalizedText) return [];
    return normalizedText
      .split(SEARCH_WORD_SPLIT_REGEX)
      .map(w => w.trim())
      .filter(Boolean);
  };

  const tokenMatchesWordSafely = (word: string, token: string): boolean => {
    if (!word || !token) return false;
    const tokenStem = stripBanglaSuffix(token);
    const wordStem = stripBanglaSuffix(word);

    if (
      word === token ||
      word === tokenStem ||
      wordStem === token ||
      (tokenStem.length >= 2 && wordStem === tokenStem)
    ) {
      return true;
    }

    const prefixesToCheck =
      tokenStem !== token && tokenStem.length >= 3 ? [token, tokenStem] : [token];

    for (const pref of prefixesToCheck) {
      if (!word.startsWith(pref)) continue;
      if (word.length === pref.length) return true;
      const nextChar = word[pref.length];
      // Prevent false Bangla conjunct matches (e.g., 'কর' matching 'কর্মচারীদের' via 'র+্')
      if (nextChar === '\u09CD') continue;
      // Prevent 2-char tokens like 'কর' from matching unrelated vowel-inflected verbs like 'করা', 'করি', 'করে'
      if (pref.length <= 2 && BANGLA_MATRA_OR_HASANTA_REGEX.test(nextChar)) continue;
      return true;
    }

    return false;
  };

  const hasExactPhraseMatch = (rawText: string, normalizedQuery: string): boolean => {
    const haystack = normalizeSearchText(rawText);
    if (!haystack || !normalizedQuery) return false;

    const queryParts = splitSearchWords(normalizedQuery);
    const lastQueryToken = queryParts[queryParts.length - 1] || '';

    let searchFrom = 0;
    while (searchFrom <= haystack.length - normalizedQuery.length) {
      const idx = haystack.indexOf(normalizedQuery, searchFrom);
      if (idx === -1) break;

      const prevChar = idx > 0 ? haystack[idx - 1] : '';
      const hasValidStart = idx === 0 || SEARCH_WORD_SPLIT_REGEX.test(prevChar);

      if (hasValidStart) {
        const endIdx = idx + normalizedQuery.length;
        if (endIdx === haystack.length) return true;
        const nextChar = haystack[endIdx];
        if (SEARCH_WORD_SPLIT_REGEX.test(nextChar)) return true;

        // Allow valid inflected ending on the final word (e.g. "কর বিভাগের" for query "কর বিভাগ")
        if (nextChar !== '\u09CD') {
          let wordEnd = endIdx;
          while (wordEnd < haystack.length && !SEARCH_WORD_SPLIT_REGEX.test(haystack[wordEnd])) {
            wordEnd++;
          }
          const lastMatchedWordStart = Math.max(0, endIdx - lastQueryToken.length);
          const fullLastWord = haystack.slice(lastMatchedWordStart, wordEnd);
          if (tokenMatchesWordSafely(fullLastWord, lastQueryToken)) {
            return true;
          }
        }
      }

      searchFrom = idx + 1;
    }

    return false;
  };

  const searchTierResult = useMemo(() => {
    const normalizedQuery = normalizeSearchText(searchTerm);
    const rawTokens = normalizedQuery
      ? normalizedQuery
          .split(SEARCH_WORD_SPLIT_REGEX)
          .map(t => t.trim())
          .filter(t => t.length >= 2 && !SEARCH_STOP_WORDS.has(t))
      : [];
    const expandedQueryTokens = rawTokens.map(tk => expandSearchToken(tk));

    const baseMatchedDocs = sortedAllDocs.filter(doc => {
      if (effectiveAdmin && showOnlyUnreviewedUploaderDocs) {
        if (!(doc.uploadedByRole === 'uploader' && doc.uploaderReviewedByAdmin === false)) {
          return false;
        }
      }
      if (showBookmarkedOnly && !userBookmarkedDocIds.has(doc.id)) {
        return false;
      }
      const cat = (doc.category || 'অন্যান্য').trim();
      const matchesCategory =
        activeCategory === 'সকল' ||
        (activeCategory === 'অন্যান্য'
          ? cat !== 'সার্কুলার' && cat !== 'অফিস আদেশ' && cat !== 'গেজেট'
          : cat === activeCategory);
      return matchesCategory;
    });

    if (!normalizedQuery) {
      return {
        hasActiveSearch: false,
        titleMatches: baseMatchedDocs,
        relatedMatches: [] as ExtendedArchiveDoc[],
        allDocs: baseMatchedDocs
      };
    }

    const matchesDirectTokens = (rawText: string): boolean => {
      if (hasExactPhraseMatch(rawText, normalizedQuery)) return true;
      if (rawTokens.length === 0) return false;
      const words = splitSearchWords(normalizeSearchText(rawText));
      if (words.length === 0) return false;
      return rawTokens.every(token => words.some(word => tokenMatchesWordSafely(word, token)));
    };

    const matchesExpandedHaystack = (rawText: string): boolean => {
      if (hasExactPhraseMatch(rawText, normalizedQuery)) return true;
      if (expandedQueryTokens.length === 0) return false;
      const words = splitSearchWords(normalizeSearchText(rawText));
      if (words.length === 0) return false;

      let matchedTokenCount = 0;
      for (const variants of expandedQueryTokens) {
        if (
          variants.some(v => v.length >= 2 && words.some(word => tokenMatchesWordSafely(word, v)))
        ) {
          matchedTokenCount++;
        }
      }
      const requiredHits =
        expandedQueryTokens.length <= 2
          ? expandedQueryTokens.length
          : Math.max(2, Math.ceil(expandedQueryTokens.length * 0.75));
      return matchedTokenCount >= requiredHits;
    };

    const titleExactMatches: ExtendedArchiveDoc[] = [];
    const titleDirectWordMatches: ExtendedArchiveDoc[] = [];
    const relatedDirectMatches: ExtendedArchiveDoc[] = [];
    const relatedSynonymMatches: ExtendedArchiveDoc[] = [];

    for (const doc of baseMatchedDocs) {
      const title = doc.title || '';
      if (hasExactPhraseMatch(title, normalizedQuery)) {
        titleExactMatches.push(doc);
        continue;
      }
      if (matchesDirectTokens(title)) {
        titleDirectWordMatches.push(doc);
        continue;
      }

      const cleanDesc = getCleanDocDescription(doc);
      const secondaryText = `${cleanDesc} ${doc.keyTakeaway?.summary || ''} ${doc.keyTakeaway?.example || ''} ${doc.memoNo || ''} ${doc.authority || ''} ${doc.tags || ''}`;
      if (matchesDirectTokens(secondaryText)) {
        relatedDirectMatches.push(doc);
        continue;
      }
      if (matchesExpandedHaystack(`${title} ${secondaryText}`)) {
        relatedSynonymMatches.push(doc);
      }
    }

    const titleMatches = [...titleExactMatches, ...titleDirectWordMatches];
    const relatedMatches = [...relatedDirectMatches, ...relatedSynonymMatches];

    return {
      hasActiveSearch: true,
      titleMatches,
      relatedMatches,
      allDocs: [...titleMatches, ...relatedMatches]
    };
  }, [sortedAllDocs, activeCategory, searchTerm, effectiveAdmin, showOnlyUnreviewedUploaderDocs, showBookmarkedOnly, userBookmarkedDocIds]);

  const filteredDocs = searchTierResult.allDocs;
  const [isHeroCollapsedBySearch, setIsHeroCollapsedBySearch] = useState(false);

  useEffect(() => {
    const hasSearch = searchTerm.trim().length > 0;
    const hasMatch = filteredDocs.length > 0;

    if (!hasSearch || !hasMatch) {
      setIsHeroCollapsedBySearch(false);
      return;
    }

    const timer = setTimeout(() => {
      setIsHeroCollapsedBySearch(true);
    }, 380);

    return () => clearTimeout(timer);
  }, [searchTerm, filteredDocs.length]);

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_DOCS);
  }, [activeCategory, searchTerm, sortOrder, viewMode]);

  const visibleDocs = useMemo(() => {
    return filteredDocs.slice(0, visibleCount);
  }, [filteredDocs, visibleCount]);

  const visibleTitleDocs = useMemo(() => {
    if (!searchTierResult.hasActiveSearch) return visibleDocs;
    return visibleDocs.slice(0, Math.min(visibleDocs.length, searchTierResult.titleMatches.length));
  }, [visibleDocs, searchTierResult.hasActiveSearch, searchTierResult.titleMatches.length]);

  const visibleRelatedDocs = useMemo(() => {
    if (!searchTierResult.hasActiveSearch) return [] as ExtendedArchiveDoc[];
    if (visibleDocs.length <= searchTierResult.titleMatches.length) return [] as ExtendedArchiveDoc[];
    return visibleDocs.slice(searchTierResult.titleMatches.length);
  }, [visibleDocs, searchTierResult.hasActiveSearch, searchTierResult.titleMatches.length]);

  useEffect(() => {
    if (!isArchiveVisible || visibleCount >= filteredDocs.length) return;
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          setVisibleCount(prev => Math.min(filteredDocs.length, prev + DOCS_BATCH_STEP));
        }
      },
      { rootMargin: '450px 0px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [isArchiveVisible, visibleCount, filteredDocs.length, viewMode]);

  const handleAskAiDocuments = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = aiAskQuery.trim();
    if (!q || isAiAsking) return;

    setAiAskError(null);
    setAiAskQuotaExceeded(false);

    if (aiAskDailyLimit !== null && readAiAskDailyUsed(aiAskScopeKey) >= aiAskDailyLimit) {
      setAiAskQuotaExceeded(true);
      setAiAskError(
        aiAskTier === 'free'
          ? `আজকের জন্য আপনার ফ্রি এআই অনুসন্ধানের সীমা (${toBengaliDigits(String(AI_ASK_FREE_DAILY_LIMIT))}/${toBengaliDigits(String(AI_ASK_FREE_DAILY_LIMIT))}টি) সম্পন্ন হয়েছে। আগামীকাল আবার চেষ্টা করুন, অথবা মূল সার্চ বক্স ব্যবহার করুন / প্যাকেজ আনলক করে দৈনিক ${toBengaliDigits(String(AI_ASK_UNLOCKED_DAILY_LIMIT))}টি এআই সার্চ সুবিধা নিন।`
          : `আজকের জন্য আপনার দৈনিক এআই অনুসন্ধানের সীমা (${toBengaliDigits(String(AI_ASK_UNLOCKED_DAILY_LIMIT))}/${toBengaliDigits(String(AI_ASK_UNLOCKED_DAILY_LIMIT))}টি) সম্পন্ন হয়েছে। আগামীকাল আবার চেষ্টা করুন অথবা মূল সার্চ বক্স ব্যবহার করুন।`
      );
      return;
    }

    const normSessionKey = `${sortedAllDocs.length}:${sortedAllDocs[0]?.id || ''}::${q
      .replace(/[০-৯]/g, d => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
      .toLowerCase()
      .replace(/\s+/g, ' ')}`;
    const sessionCached = aiAskSessionCacheRef.current.get(normSessionKey);
    if (sessionCached) {
      setAiAskResult(sessionCached);
      return;
    }

    setIsAiAsking(true);
    try {
      const payloadDocs = sortedAllDocs.map(d => ({
        id: d.id,
        title: d.title,
        category: d.category,
        authority: d.authority,
        memoNo: d.memoNo,
        docDate: d.docDate,
        description: d.description,
        tags: d.tags,
        keyTakeaway: d.keyTakeaway
      }));

      const resp = await fetch('/api/agent/ask-documents', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          query: q,
          documents: payloadDocs,
          tier: aiAskTier,
          userEmail: activeSessionEmail || sessionUserEmail || '',
          clientId: getAiAskClientId()
        })
      });
      const data = await resp.json();
      if (data?.quotaExceeded) {
        if (aiAskDailyLimit !== null) {
          writeAiAskDailyUsed(aiAskScopeKey, aiAskDailyLimit);
          setAiAskQuotaTick(t => t + 1);
        }
        setAiAskQuotaExceeded(true);
        setAiAskError(data?.error || 'আজকের এআই অনুসন্ধানের সীমা সম্পন্ন হয়েছে।');
        return;
      }
      if (!resp.ok || !data.success) {
        throw new Error(data?.error || 'এআই অনুসন্ধান সম্পন্ন করা যায়নি।');
      }

      const cleanResult = {
        found: Boolean(data.found),
        reply: String(data.reply || ''),
        matches: Array.isArray(data.matches) ? data.matches : []
      };
      aiAskSessionCacheRef.current.set(normSessionKey, cleanResult);
      setAiAskResult(cleanResult);

      if (!data.cached && !data.fallbackUsed && aiAskDailyLimit !== null) {
        const nextUsed =
          typeof data.quota?.used === 'number'
            ? Math.max(readAiAskDailyUsed(aiAskScopeKey) + 1, data.quota.used)
            : readAiAskDailyUsed(aiAskScopeKey) + 1;
        writeAiAskDailyUsed(aiAskScopeKey, nextUsed);
        setAiAskQuotaTick(t => t + 1);
      }
    } catch (err: any) {
      const rawMsg = String(err?.message || '');
      const enQuery = q.replace(/[০-৯]/g, d => String('০১২৩৪৫৬৭৮৯'.indexOf(d))).toLowerCase();
      const tokens: string[] = Array.from(new Set<string>(enQuery.split(/[\s,.;:!?()[\]{}"'`~|/\\]+/).filter(t => t.length >= 2)));
      const localMatches = tokens.length > 0
        ? sortedAllDocs
            .map(d => {
              const hay = `${d.title || ''} ${d.memoNo || ''} ${d.authority || ''} ${d.tags || ''} ${d.description || ''} ${d.docDate || ''} ${d.category || ''}`
                .replace(/[০-৯]/g, ch => String('০১২৩৪৫৬৭৮৯'.indexOf(ch)))
                .toLowerCase();
              const hits = tokens.filter(t => hay.includes(t)).length;
              return { id: d.id, hits };
            })
            .filter(x => x.hits > 0)
            .sort((a, b) => b.hits - a.hits)
            .slice(0, 8)
            .map(x => ({ id: x.id, reason: 'শিরোনাম, স্মারক নম্বর বা বিবরণের শব্দের সাথে মিল পাওয়া গেছে।' }))
        : [];

      if (localMatches.length > 0) {
        setAiAskResult({
          found: true,
          reply: 'এআই সার্ভারের দৈনিক ফ্রি সীমা পূর্ণ থাকায় ডকুমেন্টের শিরোনাম, স্মারক নম্বর ও বিবরণ থেকে শব্দ-ভিত্তিক ম্যাচিংয়ের মাধ্যমে প্রাসঙ্গিক নথি দেখানো হয়েছে।',
          matches: localMatches
        });
        setAiAskError(null);
      } else if (/429|RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(rawMsg)) {
        setAiAskError('এই মুহূর্তে এআই সার্ভারের দৈনিক ফ্রি ব্যবহারের সীমা পূর্ণ হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন অথবা প্রধান সার্চ বক্সে সরাসরি কীওয়ার্ড লিখে খুঁজুন।');
      } else if (/503|UNAVAILABLE|high demand/i.test(rawMsg)) {
        setAiAskError('এআই সার্ভারে সাময়িক উচ্চ চাপ রয়েছে। অনুগ্রহ করে কয়েক সেকেন্ড পর আবার চেষ্টা করুন।');
      } else if (rawMsg.trim().startsWith('{')) {
        setAiAskError('সাময়িকভাবে এআই অনুসন্ধান সম্পন্ন করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন বা সার্চ বক্স ব্যবহার করুন।');
      } else {
        setAiAskError(rawMsg || 'এআই সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
      }
    } finally {
      setIsAiAsking(false);
    }
  };

  const handleDocClick = (doc: ExtendedArchiveDoc, isDocUnlocked: boolean = true) => {
    const effectiveUnlocked = isDocUnlocked && isDocGloballyUnlocked(doc);
    if (effectiveUnlocked) {
      recordTrafficDocView(activeTrafficIdentity, {
        id: doc.id,
        title: doc.title,
        category: doc.category
      });
      setSelectedDoc(doc);
    } else {
      recordTrafficLockedAttempt(activeTrafficIdentity, {
        id: doc.id,
        title: doc.title,
        category: doc.category
      });
      setUnlockContext('view');
      setModalInitialTab(lockMode === 'paid_bkash' ? 'payment' : 'free');
      setShowUnlockModal(true);
    }
  };

  const activeFullscreenNavList = useMemo(() => {
    if (!selectedDoc) return filteredDocs;
    return filteredDocs.some(d => d.id === selectedDoc.id) ? filteredDocs : sortedAllDocs;
  }, [filteredDocs, sortedAllDocs, selectedDoc]);

  const currentFullscreenIndex = useMemo(() => {
    if (!selectedDoc) return -1;
    return activeFullscreenNavList.findIndex(d => d.id === selectedDoc.id);
  }, [activeFullscreenNavList, selectedDoc]);

  const prevFullscreenDoc = currentFullscreenIndex > 0 ? activeFullscreenNavList[currentFullscreenIndex - 1] : null;
  const nextFullscreenDoc =
    currentFullscreenIndex >= 0 && currentFullscreenIndex < activeFullscreenNavList.length - 1
      ? activeFullscreenNavList[currentFullscreenIndex + 1]
      : null;

  const isFullscreenTargetUnlocked = (targetDoc: ExtendedArchiveDoc | null, _fallbackIndex: number): boolean => {
    return isDocGloballyUnlocked(targetDoc);
  };

  const navigateFullscreenByOffset = (offset: -1 | 1) => {
    if (currentFullscreenIndex < 0) return;
    const targetIdx = currentFullscreenIndex + offset;
    if (targetIdx < 0 || targetIdx >= activeFullscreenNavList.length) return;
    const targetDoc = activeFullscreenNavList[targetIdx];
    const unlocked = isFullscreenTargetUnlocked(targetDoc, targetIdx);

    if (!unlocked) {
      preserveFullscreenOnSwitchRef.current = false;
      setIsFullscreenPreview(false);
      setFullscreenZoom(1);
      handleDocClick(targetDoc, false);
      return;
    }

    preserveFullscreenOnSwitchRef.current = true;
    recordTrafficDocView(activeTrafficIdentity, {
      id: targetDoc.id,
      title: targetDoc.title,
      category: targetDoc.category
    });
    setSelectedDoc(targetDoc);
  };

  useEffect(() => {
    if (!isFullscreenPreview) {
      setFullscreenBaseWidth(null);
      setFullscreenHoverSide(null);
      return;
    }
    if (fullscreenZoom > 1) {
      setFullscreenHoverSide(null);
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = Boolean(
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      );
      if (e.key === 'Escape') {
        setIsFullscreenPreview(false);
        setFullscreenZoom(1);
      } else if (!isTyping && e.key === 'ArrowLeft') {
        if (prevFullscreenDoc) {
          e.preventDefault();
          navigateFullscreenByOffset(-1);
        }
      } else if (!isTyping && e.key === 'ArrowRight') {
        if (nextFullscreenDoc) {
          e.preventDefault();
          navigateFullscreenByOffset(1);
        }
      }
    };
    const handleResize = () => {
      if (fullscreenZoom === 1 && fullscreenImgRef.current) {
        const w = fullscreenImgRef.current.getBoundingClientRect().width;
        if (w > 0) setFullscreenBaseWidth(w);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [isFullscreenPreview, fullscreenZoom, currentFullscreenIndex, prevFullscreenDoc, nextFullscreenDoc, isFullyUnlocked, isDocumentLockEnabled, freePreviewDocIds]);

  const detectFullscreenEmptySide = (
    e: React.MouseEvent<HTMLDivElement>
  ): 'left' | 'right' | null => {
    if (fullscreenZoom !== 1 || activeFullscreenNavList.length <= 1) return null;
    const container = fullscreenScrollRef.current;
    const imgEl = fullscreenImgRef.current;
    if (!container || !imgEl) return null;
    if (e.target === imgEl) return null;

    const cRect = container.getBoundingClientRect();
    if (
      e.clientX > cRect.left + container.clientWidth ||
      e.clientY > cRect.top + container.clientHeight
    ) {
      return null;
    }

    const iRect = imgEl.getBoundingClientRect();
    if (e.clientX < iRect.left && prevFullscreenDoc) return 'left';
    if (e.clientX > iRect.right && nextFullscreenDoc) return 'right';
    return null;
  };

  const handleFullscreenBackdropMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const nextSide = detectFullscreenEmptySide(e);
    setFullscreenHoverSide(prev => (prev === nextSide ? prev : nextSide));
  };

  const handleFullscreenBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const side = detectFullscreenEmptySide(e);
    if (side === 'left') {
      navigateFullscreenByOffset(-1);
    } else if (side === 'right') {
      navigateFullscreenByOffset(1);
    }
  };

  const triggerBlobDownload = (blobUrl: string, fileName: string) => {
    const anchor = document.createElement('a');
    anchor.href = blobUrl;
    anchor.download = fileName;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleDownloadDocument = async (doc: ExtendedArchiveDoc, isDocUnlocked: boolean = true) => {
    if (!isDocumentLockEnabled && !isFullyUnlocked) {
      return;
    }
    const effectiveDownloadUnlocked = isDocUnlocked && isDocGloballyDownloadUnlocked(doc);
    if (!effectiveDownloadUnlocked) {
      recordTrafficLockedAttempt(activeTrafficIdentity, {
        id: doc.id,
        title: doc.title,
        category: doc.category
      });
      setUnlockContext('download');
      setModalInitialTab(lockMode === 'free_subscribe' ? 'free' : 'payment');
      setShowUnlockModal(true);
      return;
    }
    if (downloadingDocId === doc.id) return;

    // Enforce package-based download quota for paid subscribers (online viewing stays unlimited)
    const quotaManagedSub = !effectiveAdmin && !isWhitelisted && !isSubscribed ? activeSubscription : null;
    if (quotaManagedSub) {
      const subLimit = getEffectiveDownloadLimit(quotaManagedSub);
      const subUsed = Math.max(0, Number(quotaManagedSub.downloadsUsed || 0));
      if (subLimit !== null && subUsed >= subLimit) {
        setDownloadQuotaNotice({
          planName: quotaManagedSub.planName,
          limit: subLimit
        });
        return;
      }
    }

    const watermarkOwner = activeSessionEmail || sessionUserEmail || 'Subscriber';

    const recordCompletedDownload = async () => {
      recordTrafficDocDownload(activeTrafficIdentity, {
        id: doc.id,
        title: doc.title,
        category: doc.category
      });
      if (!quotaManagedSub || !activeSessionEmail) return;
      try {
        const latestSubs = await fetchUserSubscriptions().catch(() => userSubscriptions);
        const baseSubs = Array.isArray(latestSubs) && latestSubs.length > 0 ? latestSubs : userSubscriptions;
        const updatedSubs = await incrementSubscriptionDownloadCount(activeSessionEmail, baseSubs);
        setUserSubscriptions(updatedSubs);
      } catch {}
    };

    const cleanTitle = (doc.title || 'document')
      .replace(/[\\/:*?"<>|\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 90);

    const buildNameWithExt = (extHint: string) => {
      const cleanExt = extHint && extHint.startsWith('.') ? extHint : extHint ? `.${extHint}` : '.pdf';
      const base = cleanTitle || 'document';
      return base.toLowerCase().endsWith(cleanExt.toLowerCase()) ? base : `${base}${cleanExt}`;
    };

    const localDataUrl = sessionPreviewMap[doc.id] || doc.fileData || '';
    if (localDataUrl && localDataUrl.startsWith('data:')) {
      const rawBlob = dataUrlToBlob(localDataUrl);
      if (rawBlob && rawBlob.size > 0) {
        const mimeMatch = localDataUrl.match(/^data:([^;]+)/i);
        const mime = (mimeMatch ? mimeMatch[1] : rawBlob.type || '').toLowerCase();
        const origExtMatch = (doc.originalFileName || '').match(/\.[a-z0-9]{2,5}$/i);
        const ext =
          origExtMatch?.[0] ||
          (mime.includes('pdf')
            ? '.pdf'
            : mime.includes('png')
            ? '.png'
            : mime.includes('webp')
            ? '.webp'
            : mime.includes('jpeg') || mime.includes('jpg')
            ? '.jpg'
            : '.pdf');
        const finalBlob = effectiveAdmin
          ? rawBlob
          : await applyUserWatermarkToBlob(rawBlob, mime, watermarkOwner);
        const blobUrl = URL.createObjectURL(finalBlob);
        triggerBlobDownload(blobUrl, buildNameWithExt(ext));
        setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
        await recordCompletedDownload();
        return;
      }
    }

    const cleanId = extractCleanId(doc.archiveId || doc.archiveDownloadUrl || '');
    if (!cleanId && !doc.archiveDownloadUrl) {
      alert('এই ডকুমেন্টটির সাথে কোনো ডাউনলোডযোগ্য Archive.org ফাইল সংযুক্ত নেই।');
      return;
    }

    setDownloadingDocId(doc.id);
    try {
      const params = new URLSearchParams();
      if (cleanId) params.set('archiveId', cleanId);
      if (doc.originalFileName) params.set('fileName', doc.originalFileName);
      if (doc.archiveDownloadUrl) params.set('downloadUrl', doc.archiveDownloadUrl);
      if (cleanTitle) params.set('title', cleanTitle);

      const resp = await fetch(`/api/agent/download-document?${params.toString()}`);
      if (!resp.ok) {
        const errJson = await resp.json().catch(() => null);
        throw new Error(errJson?.error || `ডাউনলোড ব্যর্থ হয়েছে (HTTP ${resp.status})`);
      }

      const blob = await resp.blob();
      if (!blob || blob.size === 0) {
        throw new Error('ফাইলটি খালি পাওয়া গেছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।');
      }

      const disposition = resp.headers.get('content-disposition') || '';
      let finalFileName = '';
      const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
      if (utf8Match && utf8Match[1]) {
        try {
          finalFileName = decodeURIComponent(utf8Match[1].trim());
        } catch (e) {}
      }
      const blobMime = (blob.type || '').toLowerCase();
      if (!finalFileName) {
        const origExtMatch = (doc.originalFileName || '').match(/\.[a-z0-9]{2,5}$/i);
        const ext =
          origExtMatch?.[0] ||
          (blobMime.includes('pdf')
            ? '.pdf'
            : blobMime.includes('png')
            ? '.png'
            : blobMime.includes('webp')
            ? '.webp'
            : blobMime.includes('jpeg') || blobMime.includes('jpg')
            ? '.jpg'
            : '.pdf');
        finalFileName = buildNameWithExt(ext);
      }

      const mimeHint =
        blobMime ||
        (/\.pdf$/i.test(finalFileName)
          ? 'application/pdf'
          : /\.(jpg|jpeg)$/i.test(finalFileName)
          ? 'image/jpeg'
          : /\.png$/i.test(finalFileName)
          ? 'image/png'
          : /\.webp$/i.test(finalFileName)
          ? 'image/webp'
          : '');

      const finalBlob = effectiveAdmin
        ? blob
        : await applyUserWatermarkToBlob(blob, mimeHint, watermarkOwner);

      const blobUrl = URL.createObjectURL(finalBlob);
      triggerBlobDownload(blobUrl, finalFileName);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
      await recordCompletedDownload();
    } catch (err: any) {
      alert(`❌ ডকুমেন্ট ডাউনলোড করা যায়নি:\n${err?.message || 'Archive.org থেকে ফাইল আনা সম্ভব হয়নি।'}`);
    } finally {
      setDownloadingDocId(null);
    }
  };

  const getNormalizedCategoryFolder = (docCategory?: string): string => {
    const cat = (docCategory || 'অন্যান্য').trim();
    if (cat === 'সার্কুলার' || cat === 'অফিস আদেশ' || cat === 'গেজেট') {
      return cat;
    }
    return 'অন্যান্য';
  };

  const dataUrlToBlob = (dataUrl: string): Blob | null => {
    try {
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) return null;
      const header = dataUrl.slice(0, commaIdx);
      const body = dataUrl.slice(commaIdx + 1);
      const mimeMatch = header.match(/data:([^;]+)/i);
      const mimeType = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
      const isBase64 = /;base64/i.test(header);
      let byteArray: Uint8Array<ArrayBuffer>;
      if (isBase64) {
        const byteChars = atob(body.replace(/\s/g, ''));
        byteArray = new Uint8Array(new ArrayBuffer(byteChars.length));
        for (let i = 0; i < byteChars.length; i++) {
          byteArray[i] = byteChars.charCodeAt(i);
        }
      } else {
        const decoded = decodeURIComponent(body);
        const encoded = new TextEncoder().encode(decoded);
        byteArray = new Uint8Array(new ArrayBuffer(encoded.length));
        byteArray.set(encoded);
      }
      return new Blob([byteArray], { type: mimeType });
    } catch {
      return null;
    }
  };

  const fetchSingleDocForZip = async (
    doc: ExtendedArchiveDoc
  ): Promise<{ blob: Blob; fileName: string } | null> => {
    const cleanTitle = (doc.title || 'document')
      .replace(/[\\/:*?"<>|\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 90);

    const buildNameWithExt = (extHint: string) => {
      const cleanExt = extHint && extHint.startsWith('.') ? extHint : extHint ? `.${extHint}` : '.pdf';
      const base = cleanTitle || 'document';
      return base.toLowerCase().endsWith(cleanExt.toLowerCase()) ? base : `${base}${cleanExt}`;
    };

    const localDataUrl = sessionPreviewMap[doc.id] || doc.fileData || '';
    if (localDataUrl && localDataUrl.startsWith('data:')) {
      const localBlob = dataUrlToBlob(localDataUrl);
      if (localBlob && localBlob.size > 0) {
        const mimeMatch = localDataUrl.match(/^data:([^;]+)/i);
        const mime = (mimeMatch ? mimeMatch[1] : '').toLowerCase();
        const origExtMatch = (doc.originalFileName || '').match(/\.[a-z0-9]{2,5}$/i);
        const ext =
          origExtMatch?.[0] ||
          (mime.includes('pdf')
            ? '.pdf'
            : mime.includes('png')
            ? '.png'
            : mime.includes('webp')
            ? '.webp'
            : mime.includes('jpeg') || mime.includes('jpg')
            ? '.jpg'
            : '.pdf');
        return { blob: localBlob, fileName: buildNameWithExt(ext) };
      }
    }

    const cleanId = extractCleanId(doc.archiveId || doc.archiveDownloadUrl || '');
    if (!cleanId && !doc.archiveDownloadUrl) {
      return null;
    }

    const params = new URLSearchParams();
    if (cleanId) params.set('archiveId', cleanId);
    if (doc.originalFileName) params.set('fileName', doc.originalFileName);
    if (doc.archiveDownloadUrl) params.set('downloadUrl', doc.archiveDownloadUrl);
    if (cleanTitle) params.set('title', cleanTitle);

    const url = `/api/agent/download-document?${params.toString()}`;
    const maxAttempts = 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (bulkCancelRef.current) return null;
      try {
        const resp = await fetch(url);
        if (resp.ok) {
          const blob = await resp.blob();
          if (blob && blob.size > 0) {
            const disposition = resp.headers.get('content-disposition') || '';
            let finalFileName = '';
            const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
            if (utf8Match && utf8Match[1]) {
              try {
                finalFileName = decodeURIComponent(utf8Match[1].trim());
              } catch {}
            }
            if (!finalFileName) {
              const origExtMatch = (doc.originalFileName || '').match(/\.[a-z0-9]{2,5}$/i);
              const blobMime = (blob.type || '').toLowerCase();
              const ext =
                origExtMatch?.[0] ||
                (blobMime.includes('pdf')
                  ? '.pdf'
                  : blobMime.includes('png')
                  ? '.png'
                  : blobMime.includes('webp')
                  ? '.webp'
                  : blobMime.includes('jpeg') || blobMime.includes('jpg')
                  ? '.jpg'
                  : '.pdf');
              finalFileName = buildNameWithExt(ext);
            }
            return { blob, fileName: finalFileName };
          }
        } else if (![429, 502, 503, 504].includes(resp.status)) {
          return null;
        }
      } catch {
        // transient network error, retry once
      }
      if (attempt < maxAttempts && !bulkCancelRef.current) {
        await new Promise(resolve => setTimeout(resolve, 1400 * attempt));
      }
    }
    return null;
  };

  const handleCancelBulkDownload = () => {
    bulkCancelRef.current = true;
    setIsBulkDownloading(false);
    setBulkDownloadProgress(null);
  };

  const handleBulkDownloadZip = async (
    overrideCategory?: string,
    options?: { isAutoWeekly?: boolean }
  ) => {
    if (!effectiveAdmin || isBulkDownloading) return;

    const categoryLabel = typeof overrideCategory === 'string' ? overrideCategory : activeCategory;
    const isAutoWeekly = Boolean(options?.isAutoWeekly);
    const targetDocs = sortedAllDocs.filter(doc => {
      if (categoryLabel === 'সকল') return true;
      return getNormalizedCategoryFolder(doc.category) === categoryLabel;
    });

    if (targetDocs.length === 0) {
      if (!isAutoWeekly) {
        alert('এই ক্যাটাগরিতে ডাউনলোড করার মতো কোনো ডকুমেন্ট পাওয়া যায়নি।');
      }
      return;
    }

    bulkCancelRef.current = false;
    setIsBulkDownloading(true);
    setBulkDownloadProgress({
      total: targetDocs.length,
      completed: 0,
      succeeded: 0,
      failed: 0,
      categoryLabel,
      currentTitle: targetDocs[0]?.title || '',
      phase: 'fetching',
      failedTitles: [],
      isAutoWeekly
    });

    try {
      const zip = new JSZip();
      const useCategoryFolders = categoryLabel === 'সকল';
      const usedPaths = new Set<string>();

      const reserveUniquePath = (folderPrefix: string, rawName: string): string => {
        const lastDot = rawName.lastIndexOf('.');
        const base = lastDot > 0 ? rawName.slice(0, lastDot) : rawName;
        const ext = lastDot > 0 ? rawName.slice(lastDot) : '';
        let counter = 1;
        let candidate = folderPrefix ? `${folderPrefix}/${base}${ext}` : `${base}${ext}`;
        while (usedPaths.has(candidate.toLowerCase())) {
          counter += 1;
          candidate = folderPrefix ? `${folderPrefix}/${base} (${counter})${ext}` : `${base} (${counter})${ext}`;
        }
        usedPaths.add(candidate.toLowerCase());
        return candidate;
      };

      let nextIndex = 0;
      let completedCount = 0;
      let succeededCount = 0;
      let failedCount = 0;
      const failedTitles: string[] = [];

      const worker = async () => {
        while (!bulkCancelRef.current) {
          const currentIdx = nextIndex++;
          if (currentIdx >= targetDocs.length) break;
          const doc = targetDocs[currentIdx];

          setBulkDownloadProgress(prev =>
            prev
              ? {
                  ...prev,
                  currentTitle: doc.title || 'ডকুমেন্ট'
                }
              : null
          );

          const fetched = await fetchSingleDocForZip(doc);
          if (bulkCancelRef.current) break;

          if (fetched) {
            const folderPrefix = useCategoryFolders ? getNormalizedCategoryFolder(doc.category) : '';
            const zipPath = reserveUniquePath(folderPrefix, fetched.fileName);
            zip.file(zipPath, fetched.blob);
            succeededCount += 1;
          } else {
            failedCount += 1;
            failedTitles.push(doc.title || doc.memoNo || doc.id);
          }

          completedCount += 1;
          setBulkDownloadProgress({
            total: targetDocs.length,
            completed: completedCount,
            succeeded: succeededCount,
            failed: failedCount,
            categoryLabel,
            currentTitle: doc.title || '',
            phase: 'fetching',
            failedTitles: [...failedTitles],
            isAutoWeekly
          });

          await new Promise(resolve => setTimeout(resolve, 100));
        }
      };

      const concurrency = Math.min(2, targetDocs.length);
      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      if (bulkCancelRef.current) {
        return;
      }

      if (succeededCount === 0) {
        if (!isAutoWeekly) {
          alert('❌ কোনো ফাইলই Archive.org থেকে সংগ্রহ করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।');
        }
        setBulkDownloadProgress(null);
        return;
      }

      setBulkDownloadProgress(prev =>
        prev
          ? {
              ...prev,
              phase: 'zipping',
              currentTitle: 'ZIP ফাইল প্রস্তুত করা হচ্ছে...'
            }
          : null
      );

      const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      if (bulkCancelRef.current) return;

      const todayStr = new Date().toISOString().split('T')[0];
      const zipName =
        categoryLabel === 'সকল'
          ? `অডিট_ক্রাইটেরিয়া_সকল_ডকুমেন্ট_${todayStr}.zip`
          : `অডিট_ক্রাইটেরিয়া_${categoryLabel}_${todayStr}.zip`;

      const zipUrl = URL.createObjectURL(zipBlob);
      triggerBlobDownload(zipUrl, zipName);
      setTimeout(() => URL.revokeObjectURL(zipUrl), 10000);

      if (categoryLabel === 'সকল') {
        const completedAt = Date.now();
        setLastWeeklyZipAt(completedAt);
        try {
          localStorage.setItem('audit_last_weekly_zip_at', String(completedAt));
        } catch {}
      }

      setBulkDownloadProgress({
        total: targetDocs.length,
        completed: targetDocs.length,
        succeeded: succeededCount,
        failed: failedCount,
        categoryLabel,
        currentTitle: zipName,
        phase: 'done',
        failedTitles,
        isAutoWeekly
      });
    } catch (err: any) {
      if (!isAutoWeekly) {
        alert(`❌ ZIP তৈরি করতে সমস্যা হয়েছে:\n${err?.message || 'অজানা ত্রুটি'}`);
      }
      setBulkDownloadProgress(null);
    } finally {
      setIsBulkDownloading(false);
    }
  };

  const handleToggleWeeklyAuto = () => {
    setWeeklyAutoEnabled(prev => {
      const next = !prev;
      try {
        localStorage.setItem('audit_weekly_auto_download_enabled', next ? 'true' : 'false');
        if (next && !localStorage.getItem('audit_last_weekly_zip_at')) {
          const now = Date.now();
          localStorage.setItem('audit_last_weekly_zip_at', String(now));
          setLastWeeklyZipAt(now);
        }
      } catch {}
      return next;
    });
  };

  handleBulkDownloadZipRef.current = handleBulkDownloadZip;
  handleToggleWeeklyAutoRef.current = handleToggleWeeklyAuto;

  useEffect(() => {
    if (
      !effectiveAdmin ||
      !weeklyAutoEnabled ||
      !hasCompletedInitialDocsFetch ||
      isLoading ||
      isBulkDownloading ||
      weeklyAutoTriggeredRef.current ||
      documents.length === 0
    ) {
      return;
    }

    if (Date.now() - lastWeeklyZipAt >= WEEKLY_AUTO_DOWNLOAD_MS) {
      weeklyAutoTriggeredRef.current = true;
      void handleBulkDownloadZip('সকল', { isAutoWeekly: true });
    }
  }, [
    effectiveAdmin,
    weeklyAutoEnabled,
    hasCompletedInitialDocsFetch,
    isLoading,
    isBulkDownloading,
    documents.length,
    lastWeeklyZipAt
  ]);

  // Render AI Agent Circular Processor as a full-width page and keep it mounted when minimized so background uploads continue safely
  const shouldMountAgentModal = showAgentModal || isAgentUploadActive;
  const isAgentFullScreenOpen = showAgentModal && !isAgentModalMinimized && !showTrafficPage;
  const renderBodyPortal = (node: React.ReactNode) =>
    typeof document !== 'undefined' ? createPortal(node, document.body) : node;

  const renderRelatedTierBanner = () => {
    if (!searchTierResult.hasActiveSearch || visibleRelatedDocs.length === 0) return null;
    const onlyRelatedMatched = searchTierResult.titleMatches.length === 0;
    const cleanedTerm = searchTerm.trim();
    return (
      <div className={`${visibleTitleDocs.length > 0 ? 'mt-8 pt-6 border-t-2 border-dashed border-slate-200' : 'mb-4'} space-y-2.5`}>
        <div className="bg-gradient-to-r from-blue-50 via-slate-50 to-indigo-50 border-2 border-blue-200/90 p-4 shadow-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 bg-blue-700 text-white flex items-center justify-center shrink-0 shadow-xs">
                <FileSearch size={17} />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-black text-slate-900 leading-snug">
                  আপনার অনুসন্ধানের সাথে সম্পর্কিত অন্যান্য ডকুমেন্ট
                </h3>
                {!onlyRelatedMatched && (
                  <p className="text-[11px] font-bold text-slate-600 mt-0.5">
                    এই ডকুমেন্টগুলোর শিরোনামে সরাসরি শব্দটি না থাকলেও বিবরণ ও মূল তথ্যের সাথে আপনার অনুসন্ধানের মিল রয়েছে।
                  </p>
                )}
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-blue-200 text-blue-800 text-xs font-black shrink-0">
              <Sparkles size={13} className="text-blue-600" />
              <span>{toBengaliDigits(String(searchTierResult.relatedMatches.length))}টি প্রাসঙ্গিক নথি</span>
            </span>
          </div>

          {onlyRelatedMatched && (
            <div className="search-related-marquee-wrap overflow-hidden bg-slate-900 text-white border border-slate-800 px-3 py-2">
              <div className="animate-search-related-marquee items-center text-xs font-bold tracking-wide">
                <span className="inline-flex items-center gap-2 whitespace-nowrap pr-12">
                  <span className="inline-block w-2 h-2 bg-amber-400 shrink-0" />
                  “{cleanedTerm}” শব্দটি সরাসরি কোনো ডকুমেন্টের শিরোনামে পাওয়া যায়নি; তবে ডকুমেন্টগুলোর বিবরণ ও মূল তথ্যে আপনার অনুসন্ধানকৃত বিষয়ের সাথে প্রাসঙ্গিক তথ্য থাকায় নিচের ডকুমেন্টগুলো প্রদর্শিত হচ্ছে।
                </span>
                <span className="inline-flex items-center gap-2 whitespace-nowrap pr-12" aria-hidden="true">
                  <span className="inline-block w-2 h-2 bg-amber-400 shrink-0" />
                  “{cleanedTerm}” শব্দটি সরাসরি কোনো ডকুমেন্টের শিরোনামে পাওয়া যায়নি; তবে ডকুমেন্টগুলোর বিবরণ ও মূল তথ্যে আপনার অনুসন্ধানকৃত বিষয়ের সাথে প্রাসঙ্গিক তথ্য থাকায় নিচের ডকুমেন্টগুলো প্রদর্শিত হচ্ছে।
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderGridDocCard = (doc: ExtendedArchiveDoc, _idx: number) => {
    const cleanId = extractCleanId(doc.archiveId);
    const isDocUnlocked = isDocGloballyUnlocked(doc);
    const isDownloadUnlocked = isDocGloballyDownloadUnlocked(doc);
    const showCardDownloadButton = effectiveAdmin || isFullyUnlocked || isDocumentLockEnabled;
    const docPageCount = getDocumentPageCountValue(doc);
    return (
      <div
        key={doc.id}
        onClick={() => handleDocClick(doc, isDocUnlocked)}
        className="group bg-white border border-slate-200/80 transition-all duration-300 hover:border-blue-300 hover:shadow-[0_0_24px_rgba(59,130,246,0.22)] rounded-2xl flex flex-col h-full relative overflow-hidden cursor-pointer"
      >
        <div className="p-4 flex-1 space-y-4">
          <div className="aspect-[4/5] bg-slate-50 rounded-xl overflow-hidden relative border border-slate-100 group-hover:border-blue-200 transition-all">
            <DocumentCardThumbnail
              doc={doc}
              isDocUnlocked={isDocUnlocked}
              cleanId={cleanId}
              sessionPreviewUrl={sessionPreviewMap[doc.id]}
            />

            {!isDocUnlocked && (
              <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-[2px] flex flex-col items-center justify-center p-4 text-center z-10">
                <div className="w-10 h-10 bg-amber-500 text-slate-950 rounded-full flex items-center justify-center shadow-lg mb-2">
                  <Lock size={20} />
                </div>
                <span className="text-white text-xs font-black drop-shadow">ফাইল আনলক প্রয়োজন</span>
              </div>
            )}

            <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center gap-1.5 pointer-events-none">
              <span className="hidden group-hover:inline-flex items-center px-3 py-1 bg-white/90 backdrop-blur-md text-slate-900 text-[10px] font-black rounded-lg uppercase tracking-wider shadow-sm border border-white/50">
                {doc.category}
              </span>
              {docPageCount !== null && (
                <span className="inline-flex items-center px-2.5 py-1 bg-white/95 backdrop-blur-md text-slate-800 text-[10px] font-black rounded-lg tracking-wider shadow-sm border border-slate-200/90">
                  {toBengaliDigits(docPageCount)} টি পেজ
                </span>
              )}
            </div>
          </div>

          <div className="space-y-2.5 px-1">
            <h4 className="text-base font-black text-slate-900 leading-snug line-clamp-2 group-hover:text-blue-600 transition-colors">{doc.title}</h4>
            {doc.memoNo && (
              <div className="inline-flex items-center px-2.5 py-0.5 bg-blue-50 text-blue-700 text-[10px] font-black rounded border border-blue-100">
                স্মারক: {doc.memoNo}
              </div>
            )}
            {effectiveAdmin && doc.uploadedByRole === 'uploader' && doc.uploadedByEmail && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className="inline-flex items-center px-2 py-0.5 bg-indigo-50 text-indigo-700 text-[10px] font-black rounded border border-indigo-200 max-w-full truncate"
                  title={doc.uploadedByEmail}
                >
                  আপলোডার: {doc.uploadedByEmail}
                </span>
                {doc.uploaderReviewedByAdmin === false && (
                  <span className="inline-flex items-center px-2 py-0.5 bg-amber-100 text-amber-900 text-[10px] font-black rounded border border-amber-300">
                    নতুন (চেক করুন)
                  </span>
                )}
              </div>
            )}
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-400 pt-2 border-t border-slate-100">
              <div className="flex items-center gap-1 min-w-0 whitespace-nowrap">
                <Calendar size={12} className="text-slate-300 shrink-0" />
                <span>{getDocUploadDateTimeDisplay(doc)}</span>
              </div>
              {doc.authority && (
                <span className="truncate max-w-[120px] text-slate-500">{doc.authority}</span>
              )}
            </div>
          </div>
        </div>

        <div className="p-3 bg-slate-50/70 rounded-b-2xl border-t border-slate-100 flex items-center justify-between relative">
          {effectiveAdmin && confirmDeleteDocId === doc.id && (
            <div
              data-delete-confirm-area="true"
              onClick={e => e.stopPropagation()}
              className="absolute bottom-full left-0 right-0 mb-1 z-30 min-h-[134px] px-4 py-4 bg-rose-50/98 backdrop-blur-sm border-2 border-rose-200 rounded-2xl shadow-[0_12px_30px_rgba(244,63,94,0.18)] flex flex-col justify-between text-left animate-in zoom-in-95 fade-in duration-200"
            >
              <div className="absolute -bottom-1.5 right-4 w-3 h-3 bg-rose-50 border-r-2 border-b-2 border-rose-200 rotate-45" />
              <div className="flex items-start gap-2.5 pt-1">
                <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                <p className="text-[12px] font-bold text-rose-900 leading-relaxed">
                  আপনি কি নিশ্চিত যে এই ডকুমেন্টটি মুছে ফেলতে চান?
                </p>
              </div>
              <div className="flex items-center justify-end gap-2 mt-3 pt-2.5 border-t border-rose-200/70">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteDocId(null)}
                  className="px-3.5 py-1.5 text-[11px] font-extrabold text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-all cursor-pointer"
                >
                  না, বাতিল
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteDocId(null);
                    void handleDelete(doc.id);
                  }}
                  className="px-3.5 py-1.5 text-[11px] font-extrabold text-white bg-rose-600 hover:bg-rose-700 active:scale-95 rounded-lg shadow-xs transition-all flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 size={11} />
                  <span>হ্যাঁ, নিশ্চিত</span>
                </button>
              </div>
            </div>
          )}
          {showCardDownloadButton ? (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                handleDownloadDocument(doc, isDownloadUnlocked);
              }}
              disabled={downloadingDocId === doc.id}
              className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 disabled:opacity-60 ${
                isDownloadUnlocked
                  ? 'bg-blue-50 hover:bg-blue-100 text-blue-700 hover:text-blue-900 border border-blue-200 hover:border-blue-300 shadow-2xs'
                  : 'bg-amber-50 hover:bg-amber-100 text-amber-800 hover:text-amber-950 border border-amber-200 hover:border-amber-300 shadow-2xs'
              }`}
              title={isDownloadUnlocked ? 'ডকুমেন্ট ডাউনলোড করুন' : 'ডাউনলোড করতে আনলক করুন'}
            >
              {downloadingDocId === doc.id ? (
                <Loader2 size={15} className="animate-spin" />
              ) : isDownloadUnlocked ? (
                <Download size={15} />
              ) : (
                <Lock size={14} />
              )}
              <span>
                {downloadingDocId === doc.id
                  ? 'ডাউনলোড হচ্ছে...'
                  : isDownloadUnlocked
                  ? 'ডাউনলোড'
                  : 'আনলক করুন'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                handleDocClick(doc, true);
              }}
              className="px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 bg-blue-50 hover:bg-blue-100 text-blue-700 hover:text-blue-900 border border-blue-200 hover:border-blue-300 shadow-2xs"
              title="ডকুমেন্ট দেখুন ও জুম করে পড়ুন"
            >
              <Eye size={15} />
              <span>দেখুন</span>
            </button>
          )}

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                void handleToggleBookmark(doc.id);
              }}
              className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                userBookmarkedDocIds.has(doc.id)
                  ? 'text-emerald-600 bg-emerald-50 border border-emerald-200'
                  : 'text-slate-400 hover:text-emerald-600 hover:bg-emerald-50'
              }`}
              title={userBookmarkedDocIds.has(doc.id) ? 'বুকমার্ক সরান' : 'বুকমার্ক করুন'}
            >
              <Bookmark size={16} fill={userBookmarkedDocIds.has(doc.id) ? 'currentColor' : 'none'} />
            </button>
            <button
              onClick={e => {
                e.stopPropagation();
                copyCitation(doc);
              }}
              className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-all cursor-pointer"
              title="সাইটেশন কপি করুন"
            >
              <FileText size={16} />
            </button>
            {effectiveAdmin && (
              <>
                <button
                  onClick={e => {
                    e.stopPropagation();
                    setEditingDoc(doc);
                  }}
                  className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-all cursor-pointer"
                  title="এডিট"
                >
                  <Edit2 size={16} />
                </button>
                <button
                  type="button"
                  data-delete-confirm-area="true"
                  onClick={e => {
                    e.stopPropagation();
                    setConfirmDeleteDocId(prev => prev === doc.id ? null : doc.id);
                  }}
                  className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                    confirmDeleteDocId === doc.id
                      ? 'bg-rose-100 text-rose-600 ring-1 ring-rose-300'
                      : 'text-slate-400 hover:text-red-600 hover:bg-red-50'
                  }`}
                  title="মুছে ফেলুন"
                >
                  <Trash2 size={16} />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderListDocRow = (doc: ExtendedArchiveDoc, _idx: number) => {
    const cleanId = extractCleanId(doc.archiveId);
    const isDocUnlocked = isDocGloballyUnlocked(doc);
    return (
      <tr key={doc.id} className="hover:bg-slate-50 transition-colors">
        <td className="p-4 overflow-hidden align-top">
          <div className="flex items-start gap-3 min-w-0 w-full">
            <div className="w-10 h-10 bg-slate-100 rounded-lg overflow-hidden shrink-0 relative flex items-center justify-center border border-slate-200 mt-0.5">
              {(sessionPreviewMap[doc.id] || doc.fileData || '').startsWith('data:image/') ? (
                <img src={sessionPreviewMap[doc.id] || doc.fileData} loading="lazy" decoding="async" className={`w-full h-full object-cover z-10 ${!isDocUnlocked ? 'blur-[1px]' : ''}`} />
              ) : cleanId ? (
                <img
                  src={`https://archive.org/services/img/${cleanId}`}
                  loading="lazy"
                  decoding="async"
                  className={`w-full h-full object-cover z-10 ${!isDocUnlocked ? 'blur-[1px]' : ''}`}
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
              ) : null}
              <FileText size={18} className="text-slate-400 absolute" />
            </div>
            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="font-black text-slate-900 text-justify break-words [overflow-wrap:anywhere]">{doc.title}</div>
              <div className="text-[11px] font-bold text-slate-400 text-justify break-words [overflow-wrap:anywhere] mt-0.5">
                স্মারক/নং: {doc.memoNo || 'N/A'}
                {doc.docDate ? ` • তারিখ: ${formatPremiumDate(doc.docDate)}` : ''}
              </div>
            </div>
          </div>
        </td>
        <td className="py-4 px-2 text-center break-words [overflow-wrap:anywhere]">
          <span className="inline-block px-2 py-1 bg-slate-100 text-slate-700 font-black rounded-lg text-[10px] break-words">
            {doc.category}
          </span>
        </td>
        <td className="py-4 px-2 font-bold text-slate-600 text-center break-words [overflow-wrap:anywhere]">{doc.authority || 'N/A'}</td>
        <td className="py-4 px-2 font-bold text-slate-500 text-center break-words [overflow-wrap:anywhere]">{formatPremiumDate(getDocUploadDateStr(doc))}</td>
        <td className="py-4 px-2 text-center">
          {effectiveAdmin && confirmDeleteDocId === doc.id && (
            <div
              data-delete-confirm-area="true"
              className="mb-2.5 p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-left shadow-xs animate-in fade-in slide-in-from-bottom-1 duration-200"
            >
              <div className="flex items-start gap-1.5">
                <AlertTriangle size={13} className="text-rose-600 shrink-0 mt-0.5" />
                <p className="text-[10.5px] font-bold text-rose-900 leading-snug">
                  আপনি কি নিশ্চিত যে এই ডকুমেন্টটি মুছে ফেলতে চান?
                </p>
              </div>
              <div className="flex items-center justify-end gap-1.5 mt-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteDocId(null)}
                  className="px-2 py-1 text-[10px] font-extrabold text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200 rounded-md transition-all cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteDocId(null);
                    void handleDelete(doc.id);
                  }}
                  className="px-2 py-1 text-[10px] font-extrabold text-white bg-rose-600 hover:bg-rose-700 active:scale-95 rounded-md transition-all flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 size={10} />
                  <span>হ্যাঁ, নিশ্চিত</span>
                </button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <button
              onClick={() => handleDocClick(doc, isDocUnlocked)}
              className="p-2 bg-slate-100 hover:bg-blue-600 hover:text-white rounded-lg transition-all"
              title={isDocUnlocked ? "ওপেন করুন" : "আনলক করুন"}
            >
              {isDocUnlocked ? <Eye size={16} /> : <Lock size={16} className="text-amber-500" />}
            </button>
            <button
              onClick={() => setFeedbackDoc(doc)}
              className="p-2 bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border border-emerald-200/80 rounded-lg transition-all"
              title="এই ডকুমেন্ট সম্পর্কে মতামত জানান"
            >
              <MessageSquarePlus size={16} />
            </button>
            <button
              type="button"
              onClick={() => void handleToggleBookmark(doc.id)}
              className={`p-2 rounded-lg transition-all cursor-pointer ${
                userBookmarkedDocIds.has(doc.id)
                  ? 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                  : 'bg-slate-100 hover:bg-emerald-50 hover:text-emerald-600'
              }`}
              title={userBookmarkedDocIds.has(doc.id) ? 'বুকমার্ক সরান' : 'বুকমার্ক করুন'}
            >
              <Bookmark size={16} fill={userBookmarkedDocIds.has(doc.id) ? 'currentColor' : 'none'} />
            </button>
            <button
              onClick={() => copyCitation(doc)}
              className="p-2 bg-slate-100 hover:bg-amber-500 hover:text-white rounded-lg transition-all"
              title="সাইটেশন কপি"
            >
              <FileText size={16} />
            </button>
            {effectiveAdmin && (
              <button
                type="button"
                data-delete-confirm-area="true"
                onClick={() => setConfirmDeleteDocId(prev => prev === doc.id ? null : doc.id)}
                className={`p-2 rounded-lg transition-all cursor-pointer ${
                  confirmDeleteDocId === doc.id
                    ? 'bg-rose-100 text-rose-600 ring-1 ring-rose-300'
                    : 'bg-slate-100 hover:bg-red-600 hover:text-white'
                }`}
                title="মুছে ফেলুন"
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        </td>
      </tr>
    );
  };

  return (
    <>
      {shouldMountAgentModal && (
        <div
          className={
            isAgentFullScreenOpen
              ? '-mt-2 md:-mt-4 w-full space-y-4 pb-4 animate-in fade-in duration-200'
              : 'hidden'
          }
          aria-hidden={!isAgentFullScreenOpen}
        >
          <AgentApprovalModal
            isOpen={isAgentFullScreenOpen}
            isMinimized={isAgentModalMinimized}
            isHostTabVisible={isArchiveVisible}
            onMinimize={() => {
              setIsAgentModalMinimized(true);
            }}
            onExpand={() => {
              onRequestOpenArchive?.();
              setShowTrafficPage(false);
              setIsAgentModalMinimized(false);
              setShowAgentModal(true);
            }}
            onActiveUploadChange={setIsAgentUploadActive}
            onUploadOverlayChange={onAgentUploadOverlayChange}
            onClose={() => {
              if (isAgentUploadActiveRef.current) {
                setIsAgentModalMinimized(true);
              } else {
                setIsAgentModalMinimized(false);
                setShowAgentModal(false);
              }
            }}
            onDocumentApproved={handleAgentDocumentApproved}
            pendingCount={pendingAgentCount}
            onPendingCountChange={setPendingAgentCount}
            vaultDocuments={documents}
            isUploaderMode={!effectiveAdmin && isEffectiveUploader}
            uploaderEmail={activeSessionEmail}
          />
        </div>
      )}

      {!isAgentFullScreenOpen && (showTrafficPage && effectiveAdmin ? (
        <div className="-mt-2 md:-mt-4 w-full space-y-4 pb-6 animate-in fade-in duration-200">
          <TrafficAnalyticsModal
            isOpen={true}
            onClose={() => setShowTrafficPage(false)}
            whitelistedEmails={whitelistedEmails}
            userSubscriptions={userSubscriptions}
            adminEmail={sessionUserEmail || undefined}
            onQuickWhitelistEmail={handleAddWhitelistedEmail}
            onNewFreeTrafficCountChange={setNewFreeTrafficCount}
          />
        </div>
      ) : (
        <div className="-mt-2 md:-mt-5 space-y-3 pb-20">
      
      {/* Top Banner / Hero (Eye-friendly soft slate-mist frosted glass surface; smoothly glides upwards while searching when matches exist) */}
      <div
        className="grid overflow-hidden"
        style={{
          gridTemplateRows: isHeroCollapsedBySearch ? '0fr' : '1fr',
          marginBottom: isHeroCollapsedBySearch ? '-12px' : undefined,
          transition: 'grid-template-rows 950ms cubic-bezier(0.22, 1, 0.36, 1), margin-bottom 950ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        aria-hidden={isHeroCollapsedBySearch}
      >
        <div
          className={`min-h-0 overflow-hidden flex flex-col justify-end ${
            isHeroCollapsedBySearch ? 'pointer-events-none' : ''
          }`}
          style={{
            opacity: isHeroCollapsedBySearch ? 0.08 : 1,
            transition: isHeroCollapsedBySearch
              ? 'opacity 700ms ease-out 250ms'
              : 'opacity 550ms ease-out',
          }}
        >
      <div className="relative shrink-0 overflow-hidden bg-gradient-to-br from-[#f8fbff] via-[#eef4ff] to-[#e0ecff] backdrop-blur-xl rounded-2xl border border-blue-200/80 p-6 md:p-8 text-slate-900 shadow-sm">
        <div className="absolute top-0 right-0 -mt-12 -mr-12 w-96 h-96 bg-blue-500/[0.07] rounded-full blur-3xl pointer-events-none"></div>
        <div className="absolute bottom-0 left-1/3 -mb-12 w-80 h-80 bg-indigo-500/[0.06] rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-3 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-2 px-3 py-1 bg-blue-50/90 text-blue-700 border border-blue-200/80 rounded-full text-xs font-black tracking-wider uppercase">
                  <Library size={14} /> সরকারি অডিট সার্কুলার ও গেজেট ভল্ট
                </div>
                {effectiveAdmin && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-black border select-none ${
                      isDocumentLockEnabled
                        ? 'bg-amber-50 text-amber-800 border-amber-300'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                    }`}
                    title="অ্যাডমিন ড্যাশবোর্ডের কন্ট্রোল প্যানেল থেকে পরিবর্তনযোগ্য"
                  >
                    {isDocumentLockEnabled ? <Lock size={12} /> : <Unlock size={12} />}
                    <span>ডকুমেন্ট লক: {isDocumentLockEnabled ? 'ON' : 'OFF'}</span>
                  </span>
                )}
              </div>
              <h1 className="text-3xl md:text-5xl font-black tracking-tight text-slate-900 leading-tight">
                স্মার্ট অডিট ক্রাইটেরিয়া
              </h1>
              <p className="text-slate-600 font-medium text-sm md:text-base leading-relaxed">
                অর্থ মন্ত্রণালয়, সিএজি অফিস ও বিভিন্ন সরকারি দপ্তরের সকল গুরুতপূর্ণ সার্কুলার, অফিস আদেশ ও গেজেট এক জায়গায়। অডিট সাইটেশন ১-ক্লিকে কপি করুন।
              </p>
            </div>

            {/* Right Control Actions */}
            {effectiveAdmin ? (
              <div className="flex flex-col gap-3 shrink-0 w-full md:w-[276px]">
                <button
                  onClick={() => {
                    setIsAgentModalMinimized(false);
                    setShowAgentModal(true);
                  }}
                  className="w-full px-5 py-3.5 bg-gradient-to-r from-indigo-600 via-blue-600 to-indigo-700 hover:from-indigo-700 hover:to-blue-700 text-white rounded-xl font-black text-xs flex items-center justify-start gap-2.5 shadow-lg shadow-indigo-600/20 transition-all cursor-pointer border border-indigo-400/30 active:scale-95 whitespace-nowrap"
                >
                  <Plus size={18} className="shrink-0" />
                  <span>স্বয়ংক্রিয় ডকুমেন্ট আপলোড</span>
                  {pendingAgentCount > 0 && (
                    <span className="ml-auto px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500 text-white animate-bounce shadow-md">
                      {toBengaliDigits(pendingAgentCount)}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => {
                    setEditingDoc(null);
                    setShowAddModal(true);
                  }}
                  className="w-full px-5 py-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-black text-xs flex items-center justify-start gap-2.5 shadow-lg shadow-blue-600/20 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Plus size={18} className="shrink-0" />
                  <span>ম্যানুয়াল ডকুমেন্ট যুক্ত করুন</span>
                </button>
              </div>
            ) : isEffectiveUploader ? (
              <div className="flex flex-col gap-3 shrink-0">
                <button
                  onClick={() => {
                    setIsAgentModalMinimized(false);
                    setShowAgentModal(true);
                  }}
                  className="px-6 py-3.5 bg-gradient-to-r from-indigo-600 via-blue-600 to-indigo-700 hover:from-indigo-700 hover:to-blue-700 text-white rounded-xl font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/20 transition-all cursor-pointer border border-indigo-400/30 active:scale-95"
                >
                  <Upload size={16} className="text-amber-300" />
                  <span>📤 ডকুমেন্ট আপলোড করুন (আপলোডার)</span>
                </button>
              </div>
            ) : null}
          </div>

          {/* Quick Action Strip inside Hero Block */}
          <div className="pt-4 border-t border-slate-300/75 flex flex-wrap items-center justify-start md:justify-between gap-2.5 text-xs">
            {sessionUserEmail ? (
              isNavbarHidden && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="h-9 px-3 border border-slate-200 bg-white/90 text-emerald-700 rounded-xl text-xs font-mono font-bold inline-flex items-center gap-2 shadow-2xs">
                    <span>{sessionUserEmail}</span>
                    <button
                      type="button"
                      onClick={handleGoogleSignOut}
                      className="text-[10px] font-sans font-bold text-slate-500 hover:text-rose-600 underline cursor-pointer transition-colors"
                      title="লগআউট করে অন্য জিমেইল দিয়ে যাচাই করুন"
                    >
                      সাইন আউট
                    </button>
                  </div>
                </div>
              )
            ) : isNavbarHidden && isDocumentLockEnabled ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleArchiveGoogleSignIn}
                  disabled={isGoogleAuthRedirecting}
                  className="h-9 px-3 bg-white hover:bg-slate-50 disabled:opacity-80 text-slate-900 border border-slate-200 rounded-xl text-xs font-black inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-all active:scale-95 whitespace-nowrap"
                >
                  <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                  </svg>
                  <span>Gmail দিয়ে প্রবেশ করুন</span>
                </button>

                {(isGoogleAuthRedirecting || isAuthChecking) && (
                  <span className="h-9 inline-flex items-center gap-1.5 px-3 bg-indigo-50 text-indigo-700 font-bold rounded-xl text-xs border border-indigo-200 whitespace-nowrap">
                    <Loader2 size={13} className="animate-spin text-indigo-600 shrink-0" />
                    <span>যাচাই হচ্ছে...</span>
                  </span>
                )}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2.5 ml-auto w-full md:w-auto">
              <button
                type="button"
                onClick={() => {
                  setAiAskError(null);
                  setAiAskQuotaExceeded(false);
                  setShowAiAskModal(true);
                }}
                className="w-full md:w-[276px] h-10 px-5 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white rounded-xl text-xs font-black inline-flex items-center justify-center gap-2 shadow-sm shadow-indigo-600/20 border border-indigo-500/30 cursor-pointer transition-all active:scale-95 whitespace-nowrap"
              >
                <Sparkles size={14} className="text-amber-300 shrink-0" />
                <span>এআইকে জিজ্ঞেস করুন</span>
              </button>

              {(sessionUserEmail || userBookmarkedDocIds.size > 0) && (
                <button
                  type="button"
                  onClick={() => setShowBookmarkedOnly(prev => !prev)}
                  className={`h-9 px-3 md:hidden rounded-xl text-xs font-black inline-flex items-center gap-1.5 shadow-2xs border cursor-pointer transition-all active:scale-95 whitespace-nowrap ${
                    showBookmarkedOnly
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white/95 hover:bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}
                >
                  <Bookmark size={13} fill={showBookmarkedOnly ? 'currentColor' : 'none'} className="shrink-0" />
                  <span>সংরক্ষিত ({toBengaliDigits(String(userBookmarkedDocIds.size))})</span>
                </button>
              )}

              {isDocumentLockEnabled && !isWhitelisted && !effectiveAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setUnlockContext(isFreeSubscribed && lockMode === 'hybrid' ? 'download' : 'view');
                    setModalInitialTab(
                      lockMode === 'paid_bkash' || (isFreeSubscribed && lockMode === 'hybrid')
                        ? 'payment'
                        : 'free'
                    );
                    setShowUnlockModal(true);
                  }}
                  className="h-9 px-3.5 bg-white/95 hover:bg-emerald-50 border border-emerald-300/90 text-emerald-900 hover:text-emerald-950 font-black text-xs rounded-xl inline-flex items-center gap-1.5 shadow-2xs cursor-pointer transition-all active:scale-95 whitespace-nowrap"
                >
                  {lockMode !== 'paid_bkash' && !isFreeSubscribed ? (
                    <Gift size={14} className="text-emerald-700 shrink-0" />
                  ) : (
                    <CreditCard size={14} className="text-emerald-700 shrink-0" />
                  )}
                  <span>
                    {lockMode !== 'paid_bkash' && !isFreeSubscribed
                      ? 'ফ্রি সাবস্ক্রাইব ও আনলক'
                      : 'সাবস্ক্রাইব ও প্যাকেজ নির্দেশিকা'}
                  </span>
                  <ChevronRight size={14} className="text-emerald-700 shrink-0" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
        </div>
      </div>

      {/* Filter and Search Bar (Hidden on desktop when Navbar is visible, since replaced into top Navbar) */}
      <div
        ref={filterBarRef}
        className={`sticky ${!isNavbarHidden ? 'top-[45px] lg:hidden ' : 'top-0 '}z-30 -mx-2 md:-mx-4 px-2 md:px-4 ${
          isNavbarHidden ? 'pt-3.5 pb-2 border-t border-slate-200/80' : 'py-2'
        } bg-[#eef2f6] shadow-sm transition-all`}
      >
        <div className="bg-white px-3 py-3 md:px-4 md:py-3 rounded-2xl border border-slate-200/90 shadow-md">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
            {/* Category Tabs (Left) */}
            <div className="hidden md:flex flex-wrap items-center gap-1 shrink-0">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setActiveCategory(cat)}
                  className={`px-2.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer whitespace-nowrap ${activeCategory === cat ? 'bg-slate-900 text-white shadow-md' : 'bg-slate-50 text-slate-600 hover:bg-slate-100'}`}
                >
                  {cat} ({toBengaliDigits(String(categoryCounts[cat] ?? 0))}টি)
                </button>
              ))}

              {(sessionUserEmail || userBookmarkedDocIds.size > 0) && (
                <button
                  type="button"
                  onClick={() => setShowBookmarkedOnly(prev => !prev)}
                  className={`px-2.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
                    showBookmarkedOnly
                      ? 'bg-emerald-600 text-white shadow-md'
                      : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                  }`}
                >
                  <Bookmark size={12} fill={showBookmarkedOnly ? 'currentColor' : 'none'} />
                  <span>সংরক্ষিত ({toBengaliDigits(String(userBookmarkedDocIds.size))})</span>
                </button>
              )}

              {effectiveAdmin && (
                <>
                  <button
                    type="button"
                    onClick={() => handleBulkDownloadZip()}
                    disabled={isBulkDownloading || (categoryCounts[activeCategory] ?? 0) === 0}
                    className="ml-0.5 h-[34px] px-2.5 bg-slate-900 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl flex items-center justify-center shadow-md transition-all cursor-pointer active:scale-95 shrink-0"
                    title={
                      activeCategory === 'সকল'
                        ? `সকল ডকুমেন্ট ZIP ডাউনলোড (${toBengaliDigits(String(categoryCounts[activeCategory] ?? 0))}টি)`
                        : `${activeCategory} ক্যাটাগরির সকল ডকুমেন্ট ZIP ডাউনলোড (${toBengaliDigits(String(categoryCounts[activeCategory] ?? 0))}টি)`
                    }
                    aria-label="সিলেক্টেড ক্যাটাগরির সকল ডকুমেন্ট ZIP ডাউনলোড করুন"
                  >
                    {isBulkDownloading ? (
                      <Loader2 size={18} strokeWidth={2.75} className="animate-spin" />
                    ) : (
                      <Download size={18} strokeWidth={2.75} />
                    )}
                  </button>

                  <div className="relative shrink-0" ref={weeklyPopoverRef}>
                    <button
                      type="button"
                      onClick={() => setShowWeeklyBackupPopover(prev => !prev)}
                      className={`h-[34px] w-[34px] rounded-xl flex items-center justify-center transition-all cursor-pointer relative border ${
                        weeklyAutoEnabled
                          ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-500 border-slate-200'
                      }`}
                      title={
                        weeklyAutoEnabled
                          ? 'সাপ্তাহিক অটো-ডাউনলোড চালু (প্রতি ৭ দিনে)'
                          : 'সাপ্তাহিক অটো-ডাউনলোড বন্ধ'
                      }
                      aria-label="সাপ্তাহিক অটো-ডাউনলোড সেটিংস"
                    >
                      <Clock size={16} strokeWidth={2.4} />
                      {weeklyAutoEnabled && (
                        <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      )}
                    </button>

                    {showWeeklyBackupPopover && (
                      <div className="absolute left-0 top-full mt-2 w-[275px] bg-white border border-slate-200 rounded-2xl shadow-2xl p-3.5 z-50 space-y-2.5 text-left">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black text-slate-900">
                            সাপ্তাহিক অটো-ডাউনলোড
                          </span>
                          <button
                            type="button"
                            onClick={handleToggleWeeklyAuto}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer transition-colors ${
                              weeklyAutoEnabled
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                            }`}
                          >
                            {weeklyAutoEnabled ? 'চালু' : 'বন্ধ'}
                          </button>
                        </div>

                        <div className="bg-slate-50 border border-slate-100 rounded-xl p-2.5 space-y-1 text-[11px] font-bold text-slate-600">
                          <p>
                            সর্বশেষ হিসাব:{' '}
                            <span className="text-slate-900 font-black">
                              {formatPremiumDate(new Date(lastWeeklyZipAt).toISOString())}
                            </span>
                          </p>
                          <p>
                            পরবর্তী নির্ধারিত:{' '}
                            <span className="text-blue-700 font-black">
                              {formatPremiumDate(new Date(lastWeeklyZipAt + WEEKLY_AUTO_DOWNLOAD_MS).toISOString())}
                            </span>
                            {weeklyAutoEnabled && (
                              <span className="text-slate-500 ml-1">
                                ({(() => {
                                  const daysLeft = Math.max(
                                    0,
                                    Math.ceil((lastWeeklyZipAt + WEEKLY_AUTO_DOWNLOAD_MS - Date.now()) / (24 * 60 * 60 * 1000))
                                  );
                                  return daysLeft === 0
                                    ? 'আজকেই নির্ধারিত'
                                    : `আর ${toBengaliDigits(String(daysLeft))} দিন পর`;
                                })()})
                              </span>
                            )}
                          </p>
                        </div>

                        <p className="text-[10.5px] font-bold text-slate-500 leading-relaxed">
                          চালু থাকলে ৭ দিন পূর্ণ হওয়ার পর অ্যাপ ওপেন করামাত্রই সব ডকুমেন্ট স্বয়ংক্রিয়ভাবে ZIP হয়ে ডাউনলোড হবে।
                        </p>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowTrafficPage(true)}
                    className={`h-[34px] w-[34px] rounded-xl flex items-center justify-center transition-all cursor-pointer relative border ${
                      newFreeTrafficCount > 0
                        ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 shadow-xs'
                        : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                    }`}
                    title={
                      newFreeTrafficCount > 0
                        ? `ট্রাফিক (${toBengaliDigits(newFreeTrafficCount)}টি নতুন ফ্রি ট্রাফিক)`
                        : 'ট্রাফিক'
                    }
                    aria-label="ট্রাফিক"
                  >
                    <Activity size={16} strokeWidth={2.4} />
                    {newFreeTrafficCount > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white text-[9px] font-black flex items-center justify-center shadow-sm">
                        {toBengaliDigits(newFreeTrafficCount)}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowVaultDuplicateAuditModal(true)}
                    className={`h-[34px] w-[34px] rounded-xl flex items-center justify-center transition-all cursor-pointer relative border ${
                      vaultBackfillStatus.isRunning
                        ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-200'
                    }`}
                    title={
                      vaultBackfillStatus.isRunning
                        ? 'ভল্ট ফিঙ্গারপ্রিন্ট ব্যাকফিল চলছে...'
                        : 'পুরোনো ভল্ট ফিঙ্গারপ্রিন্ট ব্যাকফিল স্ক্যানার'
                    }
                    aria-label="পুরোনো ভল্ট ফিঙ্গারপ্রিন্ট ব্যাকফিল স্ক্যানার"
                  >
                    {vaultBackfillStatus.isRunning ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <ShieldAlert size={16} strokeWidth={2.4} />
                    )}
                  </button>

                  {(() => {
                    const realDocCount = documents.filter(d => d && d.id && !DEMO_DOC_IDS.includes(d.id)).length;
                    const isDeleteButtonActive = isVaultBulkDeleteEnabled && realDocCount > 0 && !isDeletingAllVault;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          if (!isVaultBulkDeleteEnabled || isDeletingAllVault || realDocCount === 0) return;
                          setDeleteAllVaultAckChecked(false);
                          setDeleteAllVaultConfirmText('');
                          setDeleteAllVaultError(null);
                          setShowDeleteAllVaultModal(true);
                        }}
                        disabled={!isDeleteButtonActive}
                        className={`h-[34px] w-[34px] rounded-xl flex items-center justify-center transition-all border ${
                          !isVaultBulkDeleteEnabled
                            ? 'bg-slate-100 text-slate-300 border-slate-200/80 opacity-60 cursor-not-allowed'
                            : isDeleteButtonActive
                            ? 'bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white border-rose-300 hover:border-rose-600 shadow-xs cursor-pointer active:scale-95'
                            : 'bg-rose-50 text-rose-400 border-rose-200 opacity-45 cursor-not-allowed'
                        }`}
                        title={
                          !isVaultBulkDeleteEnabled
                            ? 'সব ডকুমেন্ট ডিলিট বাটন বর্তমানে নিষ্ক্রিয় (অ্যাডমিন প্যানেল থেকে সুইচ ON করুন)'
                            : realDocCount > 0
                            ? `ভল্টের সকল ডকুমেন্ট (${toBengaliDigits(realDocCount)}টি) এক-ক্লিকে মুছুন`
                            : 'ভল্টে মুছার মতো কোনো ডকুমেন্ট নেই'
                        }
                        aria-label="ভল্টের সকল ডকুমেন্ট মুছুন"
                      >
                        {isDeletingAllVault ? (
                          <Loader2 size={15} className="animate-spin" />
                        ) : (
                          <Trash2 size={16} strokeWidth={2.4} />
                        )}
                      </button>
                    );
                  })()}
                </>
              )}
            </div>

            {/* Search Bar (Right-shifted, flexible so right controls never overflow) */}
            <div className="relative w-full lg:flex-1 lg:max-w-[235px] xl:max-w-[265px] min-w-0 lg:ml-auto">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input
                type="text"
                placeholder="শিরোনাম, স্মারক নং বা কিওয়ার্ড খুঁজুন..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white focus:border-blue-500 transition-colors"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="সার্চ মুছুন"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            {/* Sort Icon & Layout Toggles (Right) */}
            <div className="hidden md:flex items-center justify-end gap-1.5 shrink-0">
              {effectiveAdmin && (
                <button
                  type="button"
                  onClick={() => setSortOrder(prev => (prev === 'newest' ? 'oldest' : 'newest'))}
                  className="h-[38px] w-[38px] bg-slate-100 hover:bg-slate-200/80 text-slate-700 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  title={sortOrder === 'newest' ? 'বর্তমানে: রিসেন্ট আপলোড আগে (ক্লিক করলে পুরাতন আগে দেখাবে)' : 'বর্তমানে: পুরাতন আপলোড আগে (ক্লিক করলে রিসেন্ট আগে দেখাবে)'}
                  aria-label="ক্রম পরিবর্তন করুন"
                >
                  <ArrowUpDown size={17} className={sortOrder === 'newest' ? 'text-emerald-600 shrink-0' : 'text-amber-600 shrink-0'} />
                </button>
              )}

              {viewMode === 'list' && (
                <button
                  type="button"
                  onClick={() => setHideListHeader(prev => !prev)}
                  className={`h-[38px] w-[38px] xl:w-[108px] px-2 border rounded-xl inline-flex items-center justify-center gap-1 text-[11px] font-black transition-colors duration-200 cursor-pointer shrink-0 whitespace-nowrap select-none ${
                    hideListHeader
                      ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                      : 'bg-slate-100 hover:bg-slate-200/80 text-slate-700 border-transparent'
                  }`}
                  aria-label={hideListHeader ? 'টেবিল হেডার দেখান' : 'টেবিল হেডার লুকান'}
                >
                  {hideListHeader ? <Eye size={15} className="shrink-0" /> : <EyeOff size={15} className="shrink-0" />}
                  <span className="hidden xl:inline">{hideListHeader ? 'হেডার দেখান' : 'হেডার লুকান'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setViewMode(prev => (prev === 'grid' ? 'list' : 'grid'))}
                className="h-[38px] w-[38px] bg-slate-100 hover:bg-slate-200/80 text-slate-800 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title={viewMode === 'grid' ? 'বর্তমানে: গ্রিড ভিউ (ক্লিক করলে লিস্ট ভিউ দেখাবে)' : 'বর্তমানে: লিস্ট ভিউ (ক্লিক করলে গ্রিড ভিউ দেখাবে)'}
                aria-label={viewMode === 'grid' ? 'লিস্ট ভিউতে যান' : 'গ্রিড ভিউতে যান'}
              >
                {viewMode === 'grid' ? <List size={18} /> : <LayoutGrid size={18} />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Admin Review Strip for Newly Added Uploader Documents */}
      {effectiveAdmin && unreviewedUploaderDocsCount > 0 && (
        <div className="px-4 py-2.5 bg-indigo-50/90 border border-indigo-200 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs shadow-xs">
          <div className="flex items-center gap-2 text-indigo-950 font-black">
            <Upload size={15} className="text-indigo-600 shrink-0" />
            <span>
              আপলোডার কর্তৃক ভল্টে সরাসরি যুক্ত নতুন ডকুমেন্ট:{' '}
              <span className="text-indigo-700">{toBengaliDigits(unreviewedUploaderDocsCount)} টি</span> এডমিন যাচাইয়ের জন্য অপেক্ষমাণ
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowOnlyUnreviewedUploaderDocs(prev => !prev)}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-black transition-all cursor-pointer border ${
              showOnlyUnreviewedUploaderDocs
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                : 'bg-white hover:bg-indigo-100 text-indigo-700 border-indigo-200'
            }`}
          >
            {showOnlyUnreviewedUploaderDocs ? 'সব ডকুমেন্ট দেখুন' : 'নতুনগুলো ফিল্টার করে দেখুন'}
          </button>
        </div>
      )}

      {/* Document Grid / List Content */}
      {isLoading ? (
        <div className="py-32 flex flex-col items-center justify-center gap-4">
          <Loader2 className="w-12 h-12 text-blue-600 animate-spin" />
          <p className="font-black text-slate-500 tracking-widest uppercase text-xs">ডকুমেন্টগুলো লোড হচ্ছে...</p>
        </div>
      ) : filteredDocs.length > 0 ? (
        viewMode === 'grid' ? (
          <>
          {visibleTitleDocs.length > 0 && (() => {
            const chunks: ExtendedArchiveDoc[][] = [];
            for (let i = 0; i < visibleTitleDocs.length; i += 8) {
              chunks.push(visibleTitleDocs.slice(i, i + 8));
            }
            return (
              <div className="space-y-6">
                {chunks.map((chunk, chunkIdx) => (
                  <React.Fragment key={`grid-chunk-${chunkIdx}`}>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                      {chunk.map((doc, idx) => renderGridDocCard(doc, chunkIdx * 8 + idx))}
                    </div>
                    {shouldShowVaultAds && chunkIdx < chunks.length - 1 && (
                      <AdSenseSlot
                        enabled={shouldShowVaultAds}
                        clientId={adsenseSettings.clientId}
                        slotId={adsenseSettings.slotFeedId}
                        format="fluid"
                      />
                    )}
                  </React.Fragment>
                ))}
              </div>
            );
          })()}

          {visibleRelatedDocs.length > 0 && (
            <>
              {renderRelatedTierBanner()}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {visibleRelatedDocs.map((doc, relIdx) =>
                  renderGridDocCard(doc, searchTierResult.titleMatches.length + relIdx)
                )}
              </div>
            </>
          )}

          {visibleCount < filteredDocs.length && (
            <div ref={loadMoreSentinelRef} className="pt-6 pb-2 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount(prev => Math.min(filteredDocs.length, prev + DOCS_BATCH_STEP))}
                className="px-5 py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-black shadow-xs transition-all cursor-pointer"
              >
                আরও ডকুমেন্ট দেখুন ({toBengaliDigits(String(filteredDocs.length - visibleDocs.length))}টি বাকি)
              </button>
            </div>
          )}
          </>
        ) : (
          <div className="space-y-4">
            {visibleTitleDocs.length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-xl overflow-clip">
                <div className="w-full">
                  <div
                    className="sticky z-20"
                    style={{ top: `${filterBarHeight}px` }}
                    aria-hidden={hideListHeader}
                  >
                    <div
                      className="grid"
                      style={{
                        gridTemplateRows: hideListHeader ? '0fr' : '1fr',
                        transition: 'grid-template-rows 340ms cubic-bezier(0.4, 0, 0.2, 1)'
                      }}
                    >
                      <div className={`overflow-hidden min-h-0 flex flex-col justify-end ${hideListHeader ? 'pointer-events-none' : ''}`}>
                        <div className="shrink-0">
                          <table className="w-full table-fixed text-left border-collapse">
                            <colgroup>
                              <col className="w-[41%]" />
                              <col className="w-[10%]" />
                              <col className="w-[20%]" />
                              <col className="w-[14%]" />
                              <col className="w-[15%]" />
                            </colgroup>
                            <thead>
                              <tr className="bg-slate-900 text-white text-xs font-black h-9">
                                <th className="h-9 py-0 px-3 uppercase tracking-wider bg-slate-900 text-center align-middle leading-tight">ডকুমেন্ট শিরোনাম ও স্মারক</th>
                                <th className="h-9 py-0 px-2 uppercase tracking-wider bg-slate-900 text-center align-middle leading-tight">ক্যাটাগরি</th>
                                <th className="h-9 py-0 px-2 uppercase tracking-wider bg-slate-900 text-center align-middle leading-tight">কর্তৃপক্ষ</th>
                                <th className="h-9 py-0 px-1.5 uppercase tracking-wide text-center align-middle bg-slate-900 leading-tight whitespace-nowrap">আপলোডের তারিখ</th>
                                <th className="h-9 py-0 px-2 uppercase tracking-wider text-center align-middle bg-slate-900 leading-tight">অ্যাকশন</th>
                              </tr>
                              {/* ক্রমিক রো (Sequence Row) */}
                              <tr className="bg-slate-800 text-slate-300 text-[11px] font-mono font-bold text-center h-9">
                                <th className="h-9 py-0 px-3 bg-slate-800 text-center align-middle font-mono font-bold">১</th>
                                <th className="h-9 py-0 px-2 bg-slate-800 text-center align-middle font-mono font-bold">২</th>
                                <th className="h-9 py-0 px-2 bg-slate-800 text-center align-middle font-mono font-bold">৩</th>
                                <th className="h-9 py-0 px-2 bg-slate-800 text-center align-middle font-mono font-bold">৪</th>
                                <th className="h-9 py-0 px-2 bg-slate-800 text-center align-middle font-mono font-bold">৫</th>
                              </tr>
                            </thead>
                          </table>
                        </div>
                      </div>
                    </div>
                    <div className="h-px w-full bg-[#94a3b8]" />
                  </div>
                  <div className="relative">
                    <table className="w-full table-fixed text-left border-collapse">
                      <colgroup>
                        <col className="w-[41%]" />
                        <col className="w-[10%]" />
                        <col className="w-[20%]" />
                        <col className="w-[14%]" />
                        <col className="w-[15%]" />
                      </colgroup>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {visibleTitleDocs.map((doc, idx) => renderListDocRow(doc, idx))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {visibleRelatedDocs.length > 0 && (
              <>
                {renderRelatedTierBanner()}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xl overflow-clip">
                  <div className="w-full">
                    <table className="w-full table-fixed text-left border-collapse">
                      <colgroup>
                        <col className="w-[41%]" />
                        <col className="w-[10%]" />
                        <col className="w-[20%]" />
                        <col className="w-[14%]" />
                        <col className="w-[15%]" />
                      </colgroup>
                      <thead>
                        <tr className="bg-slate-900 text-white text-xs font-black">
                          <th className="py-2 px-3 uppercase tracking-wider bg-slate-900 text-center leading-tight">ডকুমেন্ট শিরোনাম ও স্মারক</th>
                          <th className="py-2 px-2 uppercase tracking-wider bg-slate-900 text-center leading-tight">ক্যাটাগরি</th>
                          <th className="py-2 px-2 uppercase tracking-wider bg-slate-900 text-center leading-tight">কর্তৃপক্ষ</th>
                          <th className="py-2 px-1.5 uppercase tracking-wide text-center bg-slate-900 leading-tight whitespace-nowrap">আপলোডের তারিখ</th>
                          <th className="py-2 px-2 uppercase tracking-wider text-center bg-slate-900 leading-tight">অ্যাকশন</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {visibleRelatedDocs.map((doc, relIdx) =>
                          renderListDocRow(doc, searchTierResult.titleMatches.length + relIdx)
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {visibleCount < filteredDocs.length && (
              <div ref={loadMoreSentinelRef} className="py-4 border border-slate-200 flex justify-center bg-white shadow-xs">
                <button
                  type="button"
                  onClick={() => setVisibleCount(prev => Math.min(filteredDocs.length, prev + DOCS_BATCH_STEP))}
                  className="px-5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-black shadow-2xs transition-all cursor-pointer"
                >
                  আরও ডকুমেন্ট দেখুন ({toBengaliDigits(String(filteredDocs.length - visibleDocs.length))}টি বাকি)
                </button>
              </div>
            )}
          </div>
        )
      ) : (
        <div className="py-24 bg-white rounded-2xl border-2 border-dashed border-slate-200 text-center space-y-3">
          <Search size={36} className="mx-auto text-slate-300" />
          <h3 className="text-lg font-black text-slate-800">কোনো ফাইল পাওয়া যায়নি</h3>
          <p className="text-xs font-bold text-slate-400">
            {documents.length === 0
              ? 'বর্তমানে কোনো আপলোডকৃত ডকুমেন্ট নেই। আপনি যে ডকুমেন্টগুলো আপলোড করবেন শুধুমাত্র সেগুলোই এখানে প্রদর্শিত হবে।'
              : 'আপনার অনুসন্ধানের সাথে মেলে এমন কোনো ডকুমেন্ট লাইব্রেরিতে নেই।'}
          </p>
          {effectiveAdmin && documents.length === 0 && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => {
                  setEditingDoc(null);
                  setShowAddModal(true);
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black transition-all shadow-md active:scale-95 cursor-pointer"
              >
                <Plus size={16} /> নতুন ডকুমেন্ট আপলোড করুন
              </button>
            </div>
          )}
        </div>
      )}

      {/* Public Archive Footer (AdSense Policy Compliance: About, Privacy, Terms, DMCA, Contact) */}
      <footer className="mt-6 rounded-2xl border border-slate-200/90 bg-white/90 px-4 py-4 md:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 shadow-2xs">
        <div className="font-bold text-slate-600 text-center sm:text-left">
          © সরকারি অডিট সার্কুলার ও গেজেট ডিজিটাল আর্কাইভ • জনস্বার্থে রেফারেন্স সংগ্রহশালা
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 font-black text-slate-600">
          <button
            type="button"
            onClick={() => setLegalModalSection('about')}
            className="hover:text-blue-700 cursor-pointer transition-colors"
          >
            আমাদের সম্পর্কে
          </button>
          <button
            type="button"
            onClick={() => setLegalModalSection('privacy')}
            className="hover:text-blue-700 cursor-pointer transition-colors"
          >
            প্রাইভেসি পলিসি
          </button>
          <button
            type="button"
            onClick={() => setLegalModalSection('terms')}
            className="hover:text-blue-700 cursor-pointer transition-colors"
          >
            শর্তাবলী
          </button>
          <button
            type="button"
            onClick={() => setLegalModalSection('dmca')}
            className="hover:text-blue-700 cursor-pointer transition-colors"
          >
            কপিরাইট / DMCA
          </button>
          <button
            type="button"
            onClick={() => setLegalModalSection('contact')}
            className="hover:text-emerald-700 cursor-pointer transition-colors"
          >
            যোগাযোগ
          </button>
        </div>
      </footer>

      {/* Selected Document Full View Modal */}
      {selectedDoc && renderBodyPortal(
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-300 overflow-y-auto font-bengali">
          <div className="w-full max-w-5xl bg-white rounded-2xl overflow-hidden shadow-2xl border border-slate-100 relative animate-in zoom-in-95 duration-300 my-auto">
            <button 
              onClick={() => setSelectedDoc(null)}
              className="absolute top-6 right-6 z-30 p-2.5 bg-slate-900/80 hover:bg-black text-white rounded-full transition-all cursor-pointer border border-white/10 shadow-lg"
              title="বন্ধ করুন"
            >
              <X size={20} />
            </button>

            <div className="grid grid-cols-1 md:grid-cols-2">
              <div className="bg-slate-950 p-4 md:p-6 text-white flex flex-col justify-between items-center text-center relative overflow-hidden min-h-[420px]">
                {(() => {
                  const activePreviewData = sessionPreviewMap[selectedDoc.id] || selectedDoc.fileData || '';
                  const cleanSelectedId = extractCleanId(selectedDoc.archiveId);
                  const isOriginalImg = Boolean(selectedDoc.originalFileName && /\.(jpg|jpeg|png|webp|gif)$/i.test(selectedDoc.originalFileName));
                  const archiveDirectUrl =
                    selectedDoc.archiveDownloadUrl ||
                    (cleanSelectedId && selectedDoc.originalFileName
                      ? `https://archive.org/download/${cleanSelectedId}/${encodeURIComponent(selectedDoc.originalFileName)}`
                      : '');
                  const viewInNewTabHref =
                    selectedDocBlobUrl ||
                    (activePreviewData && !activePreviewData.startsWith('data:')
                      ? activePreviewData
                      : archiveDirectUrl || `https://archive.org/details/${cleanSelectedId}`);

                  const isSelectedViewUnlocked = isDocGloballyUnlocked(selectedDoc);

                  if (!isSelectedViewUnlocked) {
                    const thumbSrc =
                      (sessionPreviewMap[selectedDoc.id] || selectedDoc.fileData || '').startsWith('data:image/')
                        ? (sessionPreviewMap[selectedDoc.id] || selectedDoc.fileData)
                        : cleanSelectedId
                        ? `https://archive.org/services/img/${cleanSelectedId}`
                        : '';
                    return (
                      <div className="w-full h-[360px] md:h-[420px] bg-slate-900 rounded-xl overflow-hidden border border-slate-800 relative flex flex-col items-center justify-center p-6 text-center">
                        {thumbSrc && (
                          <img
                            src={thumbSrc}
                            alt={selectedDoc.title}
                            className="absolute inset-0 w-full h-full object-cover opacity-20 blur-sm pointer-events-none"
                          />
                        )}
                        <div className="relative z-10 max-w-sm space-y-4 bg-slate-950/85 backdrop-blur-md p-6 rounded-2xl border border-white/10 shadow-2xl">
                          <div className="w-12 h-12 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center mx-auto shadow-lg">
                            <Lock size={24} />
                          </div>
                          <div className="space-y-1.5">
                            <h4 className="text-base font-black text-white">
                              মূল PDF ও পূর্ণাঙ্গ স্ক্যান লক করা আছে
                            </h4>
                            <p className="text-xs text-slate-300 font-medium leading-relaxed">
                              {lockMode === 'paid_bkash'
                                ? 'সম্পূর্ণ নথিটি পড়তে ও ডাউনলোড করতে আপনার বিকাশ সাবস্ক্রিপশন সক্রিয় করুন।'
                                : '১-ক্লিকে বিনামূল্যে Google দিয়ে সাবস্ক্রাইব করলেই ভল্টের সকল নথি ও PDF অনলাইনে সম্পূর্ণ পড়তে পারবেন।'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setUnlockContext('view');
                              setModalInitialTab(lockMode === 'paid_bkash' ? 'payment' : 'free');
                              setShowUnlockModal(true);
                            }}
                            className="w-full py-3 px-4 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs rounded-xl shadow-lg transition-all cursor-pointer flex items-center justify-center gap-2"
                          >
                            {lockMode === 'paid_bkash' ? <Unlock size={15} /> : <Gift size={15} />}
                            <span>
                              {lockMode === 'paid_bkash'
                                ? 'সাবস্ক্রিপশন আনলক করুন'
                                : 'বিনামূল্যে সাবস্ক্রাইব করে সম্পূর্ণ পড়ুন'}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <>
                      <div className="w-full h-[360px] md:h-[420px] bg-slate-900 rounded-xl overflow-hidden border border-slate-800 shadow-inner relative flex items-center justify-center">
                        {activePreviewData && activePreviewData.startsWith('data:image/') ? (
                          <img 
                            src={activePreviewData} 
                            alt={selectedDoc.title} 
                            draggable={effectiveAdmin}
                            onContextMenu={(e) => { if (!effectiveAdmin) e.preventDefault(); }}
                            onClick={() => {
                              setFullscreenZoom(1);
                              setIsFullscreenPreview(true);
                            }}
                            title="বড় করে পড়তে ক্লিক করুন"
                            className="max-h-full max-w-full object-contain mx-auto cursor-zoom-in" 
                          />
                        ) : activePreviewData ? (
                          <iframe
                            src={selectedDocBlobUrl || activePreviewData}
                            className="w-full h-full border-0"
                            title={selectedDoc.title}
                            allowFullScreen={effectiveAdmin}
                          />
                        ) : isOriginalImg && archiveDirectUrl && !archiveImgError ? (
                          <img
                            src={archiveDirectUrl}
                            alt={selectedDoc.title}
                            draggable={effectiveAdmin}
                            onContextMenu={(e) => { if (!effectiveAdmin) e.preventDefault(); }}
                            onClick={() => {
                              setFullscreenZoom(1);
                              setIsFullscreenPreview(true);
                            }}
                            title="বড় করে পড়তে ক্লিক করুন"
                            className="max-h-full max-w-full object-contain mx-auto cursor-zoom-in"
                            onError={() => setArchiveImgError(true)}
                          />
                        ) : (
                          <div className="w-full h-full relative">
                            <iframe
                              src={`https://archive.org/embed/${cleanSelectedId}`}
                              className="w-full h-full border-0"
                              title={selectedDoc.title}
                              allowFullScreen={effectiveAdmin}
                            />
                            <div className="absolute bottom-8 left-2 right-2 p-2 bg-slate-950/85 backdrop-blur-xs border border-slate-700/60 rounded-xl text-center text-[10px] text-amber-300 font-bold pointer-events-none">
                              🌐 Archive.org থেকে লোড হচ্ছে (নতুন আপলোড হলে ইনডেক্স হতে ১–৩ মিনিট সময় লাগতে পারে)
                            </div>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setFullscreenZoom(1);
                            setIsFullscreenPreview(true);
                          }}
                          title="পুরো স্ক্রিনে দেখুন"
                          aria-label="পুরো স্ক্রিনে দেখুন"
                          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 p-3 bg-slate-900/60 hover:bg-blue-600 text-white rounded-2xl border border-white/25 backdrop-blur-xs shadow-xl transition-all cursor-pointer hover:scale-110 active:scale-95"
                        >
                          <Maximize2 size={20} />
                        </button>
                        {!effectiveAdmin && (
                          <>
                            <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-20 px-2.5 py-1 bg-slate-950/65 backdrop-blur-xs text-[10px] font-mono font-bold text-slate-200/90 rounded-lg border border-white/10 pointer-events-none select-none whitespace-nowrap">
                              licensed to ledger.dapathshala.com
                            </div>
                            <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none select-none overflow-hidden">
                              <span className="-rotate-24 text-slate-800/18 font-mono font-black text-xs sm:text-base tracking-wider whitespace-nowrap px-4 text-center">
                                {buildUserWatermarkText(activeSessionEmail || sessionUserEmail || 'Subscriber')}
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                      <div className="w-full pt-3 flex flex-wrap items-center justify-center gap-2">
                        {effectiveAdmin && (
                          <a 
                            href={viewInNewTabHref}
                            target="_blank"
                            rel={selectedDocBlobUrl?.startsWith('blob:') ? 'noopener' : 'noopener noreferrer'}
                            className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-black text-[11px] transition-all shadow-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Eye size={13} /> নতুন ট্যাবে ভিউ করুন
                          </a>
                        )}
                        {(effectiveAdmin || isFullyUnlocked || isDocumentLockEnabled) && (
                          <button
                            type="button"
                            onClick={() => handleDownloadDocument(selectedDoc, isDocGloballyDownloadUnlocked(selectedDoc))}
                            disabled={downloadingDocId === selectedDoc.id}
                            title={downloadingDocId === selectedDoc.id ? 'ডাউনলোড হচ্ছে...' : 'ডাউনলোড করুন'}
                            aria-label={downloadingDocId === selectedDoc.id ? 'ডাউনলোড হচ্ছে...' : 'ডাউনলোড করুন'}
                            className="w-9 h-8.5 bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 rounded-xl font-black transition-all shadow-lg flex items-center justify-center cursor-pointer disabled:opacity-60 shrink-0"
                          >
                            {downloadingDocId === selectedDoc.id ? (
                              <Loader2 size={15} className="animate-spin" />
                            ) : (
                              <Download size={15} />
                            )}
                          </button>
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>

              <div className="p-8 space-y-6 bg-white overflow-y-auto max-h-[80vh]">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 pr-12">
                    <span className="px-3 py-1 bg-blue-50 text-blue-700 text-xs font-black rounded-lg uppercase border border-blue-100">
                      {selectedDoc.category}
                    </span>
                    {effectiveAdmin && (
                      <button
                        type="button"
                        onClick={() => handleFixDocumentTitle(selectedDoc)}
                        disabled={isFixingTitleDocId === selectedDoc.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white text-xs font-black rounded-lg shadow-sm transition-all active:scale-95 cursor-pointer disabled:opacity-65"
                        title="এআই দিয়ে মূল ডকুমেন্ট পড়ে সামঞ্জস্যপূর্ণ শিরোনাম তৈরি করুন"
                      >
                        {isFixingTitleDocId === selectedDoc.id ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Sparkles size={12} className="text-amber-300" />
                        )}
                        <span>
                          {isFixingTitleDocId === selectedDoc.id ? 'শিরোনাম ঠিক হচ্ছে...' : 'শিরোনাম ঠিক কর'}
                        </span>
                      </button>
                    )}
                  </div>
                  <h3 className="text-2xl font-black text-slate-900 leading-tight break-words">{selectedDoc.title}</h3>
                  {effectiveAdmin && fixTitleAutoNextNotice && fixTitleAutoNextNotice.docId === selectedDoc.id && (
                    <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-between gap-2 animate-in fade-in duration-200">
                      <div className="flex items-start gap-2 min-w-0">
                        <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-600" />
                        <span className="break-words min-w-0 flex-1">{fixTitleAutoNextNotice.message}</span>
                      </div>
                      {fixTitleAutoNextNotice.status === 'advancing' && (
                        <button
                          type="button"
                          onClick={() => {
                            clearAutoNextGarbledTimer();
                            setFixTitleAutoNextNotice(null);
                          }}
                          className="px-2 py-1 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-md text-[10px] font-black shrink-0 transition-colors cursor-pointer"
                        >
                          থামুন
                        </button>
                      )}
                    </div>
                  )}
                  {effectiveAdmin && fixTitleError && (
                    <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-start gap-2">
                      <AlertCircle size={14} className="shrink-0 mt-0.5" />
                      <span className="break-words min-w-0 flex-1">{fixTitleError}</span>
                    </div>
                  )}
                  {effectiveAdmin && fixTitleDuplicateAlert && fixTitleDuplicateAlert.docId === selectedDoc.id && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 space-y-2.5 shadow-sm">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-xs font-black text-amber-900">
                              সম্ভাব্য ডুপ্লিকেট ডকুমেন্ট শনাক্ত হয়েছে
                            </p>
                            <p className="text-[11px] font-bold text-amber-800/90 mt-0.5 leading-snug">
                              {fixTitleDuplicateAlert.reason}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setFixTitleDuplicateAlert(null);
                            setConfirmDeleteDuplicateDocId(null);
                            setFixTitleComparisonPair(null);
                          }}
                          className="p-1 text-amber-700 hover:bg-amber-100 rounded-md transition-colors shrink-0 cursor-pointer"
                          title="সতর্কতা বন্ধ করুন"
                        >
                          <X size={14} />
                        </button>
                      </div>

                      <div className="space-y-1.5 bg-white/85 rounded-lg p-2.5 border border-amber-200/80 text-[11px]">
                        <div>
                          <span className="font-bold text-slate-500">নতুন প্রস্তাবিত শিরোনাম: </span>
                          <span className="font-black text-slate-800 break-words">
                            {fixTitleDuplicateAlert.suggestedTitle}
                          </span>
                        </div>
                        <div className="pt-1 border-t border-amber-100">
                          <span className="font-bold text-amber-800">ভল্টে পূর্বেই রয়েছে: </span>
                          <span className="font-black text-slate-900 break-words">
                            {fixTitleDuplicateAlert.matchedDoc.title}
                          </span>
                          {(fixTitleDuplicateAlert.matchedDoc.memoNo || fixTitleDuplicateAlert.matchedDoc.docDate) && (
                            <div className="mt-1 flex flex-wrap gap-2 text-[10px] font-bold text-slate-600">
                              {fixTitleDuplicateAlert.matchedDoc.memoNo && (
                                <span className="px-1.5 py-0.5 bg-slate-100 rounded font-mono">
                                  স্মারক: {fixTitleDuplicateAlert.matchedDoc.memoNo}
                                </span>
                              )}
                              {fixTitleDuplicateAlert.matchedDoc.docDate && (
                                <span className="px-1.5 py-0.5 bg-slate-100 rounded">
                                  তারিখ: {formatDateBN(fixTitleDuplicateAlert.matchedDoc.docDate)}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setFixTitleComparisonPair({
                              previousDoc: fixTitleDuplicateAlert.matchedDoc,
                              currentDoc: selectedDoc,
                              suggestedTitle: fixTitleDuplicateAlert.suggestedTitle,
                              extractedMemoNo: fixTitleDuplicateAlert.extractedMemoNo,
                              extractedDocDate: fixTitleDuplicateAlert.extractedDocDate,
                              reason: fixTitleDuplicateAlert.reason
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-[10.5px] sm:text-[11px] font-black rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Eye size={12} />
                          <span>পূর্বেরটি দেখুন</span>
                        </button>

                        {confirmDeleteDuplicateDocId === selectedDoc.id ? (
                          <div className="inline-flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                const targetId = selectedDoc.id;
                                const nextGarbled = findNextGarbledVaultDoc(targetId, new Set([targetId]));
                                clearAutoNextGarbledTimer();
                                setConfirmDeleteDuplicateDocId(null);
                                setFixTitleDuplicateAlert(null);
                                setFixTitleComparisonPair(null);
                                await handleDelete(targetId, { skipClearSelectedDoc: Boolean(nextGarbled) });
                                if (nextGarbled) {
                                  setFixTitleAutoNextNotice({
                                    docId: nextGarbled.id,
                                    status: 'done',
                                    message: 'ডুপ্লিকেটটি মুছে ফেলা হয়েছে — পরবর্তী হিজিবিজি ডকুমেন্ট আনা হয়েছে।'
                                  });
                                  setSelectedDoc(nextGarbled);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-[10.5px] sm:text-[11px] font-black rounded-lg shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Trash2 size={12} />
                              <span>নিশ্চিতভাবে মুছুন</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDuplicateDocId(null)}
                              className="px-2 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10.5px] sm:text-[11px] font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                            >
                              বাতিল
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDuplicateDocId(selectedDoc.id)}
                            className="inline-flex items-center gap-1 px-2 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-[10.5px] sm:text-[11px] font-black rounded-lg shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Trash2 size={12} />
                            <span>ডুপ্লিকেট মুছে ফেলুন</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={async () => {
                            const titleToSave = fixTitleDuplicateAlert.suggestedTitle;
                            setFixTitleDuplicateAlert(null);
                            setConfirmDeleteDuplicateDocId(null);
                            setFixTitleComparisonPair(null);
                            await applyFixedDocumentTitle(selectedDoc, titleToSave);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] sm:text-[11px] font-black rounded-lg shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <CheckCircle2 size={12} />
                          <span>ডুপ্লিকেট নয়, সেভ</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-100 text-xs font-bold text-slate-700">
                  <div className="flex justify-between py-1 border-b border-slate-50">
                    <span className="text-slate-400">আপলোডের তারিখ:</span>
                    <span>{formatDateBN(getDocUploadDateStr(selectedDoc))}</span>
                  </div>
                  {selectedDoc.docDate && (
                    <div className="flex justify-between py-1 border-b border-slate-50">
                      <span className="text-slate-400">নথির জারির তারিখ:</span>
                      <span>{formatDateBN(selectedDoc.docDate)}</span>
                    </div>
                  )}
                  {selectedDoc.memoNo && (
                    <div className="flex justify-between py-1 border-b border-slate-50">
                      <span className="text-slate-400">স্মারক নম্বর:</span>
                      <span className="font-mono text-blue-700">{selectedDoc.memoNo}</span>
                    </div>
                  )}
                  {selectedDoc.authority && (
                    <div className="flex justify-between py-1 border-b border-slate-50">
                      <span className="text-slate-400">ইস্যুকারী কর্তৃপক্ষ:</span>
                      <span>{selectedDoc.authority}</span>
                    </div>
                  )}
                  {(() => {
                    const docUploaderEmail = (
                      selectedDoc.uploadedByEmail ||
                      (selectedDoc.uploadedBy && selectedDoc.uploadedBy.includes('@') ? selectedDoc.uploadedBy : '')
                    )
                      .trim()
                      .toLowerCase();
                    const canSeeUploaderEmail = Boolean(
                      docUploaderEmail &&
                      (effectiveAdmin || (activeSessionEmail && docUploaderEmail === activeSessionEmail))
                    );
                    if (!canSeeUploaderEmail) return null;
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 py-1.5 border-b border-slate-50">
                        <span className="text-slate-400">আপলোডকারী (জিমেইল):</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-indigo-700 font-black">{docUploaderEmail}</span>
                          {effectiveAdmin && selectedDoc.uploadedByRole === 'uploader' && (
                            selectedDoc.uploaderReviewedByAdmin === false ? (
                              <button
                                type="button"
                                onClick={() => void handleMarkUploaderDocReviewed(selectedDoc)}
                                className="px-2 py-0.5 rounded-lg bg-amber-100 hover:bg-emerald-600 text-amber-900 hover:text-white border border-amber-300 hover:border-emerald-600 text-[10px] font-black transition-all cursor-pointer"
                                title="ডকুমেন্টটি যাচাই সম্পন্ন হিসেবে চিহ্নিত করুন"
                              >
                                চেক সম্পন্ন চিহ্নিত করুন
                              </button>
                            ) : (
                              <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-black">
                                এডমিন যাচাইকৃত
                              </span>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {(() => {
                  const cleanDescription = getCleanDocDescription(selectedDoc);
                  const displaySummaryText = cleanDescription || selectedDoc.keyTakeaway?.summary || '';
                  const isBusyAiDesc = isGeneratingDescriptionDocId === selectedDoc.id;
                  const isBusySaveDesc = isSavingDescriptionDocId === selectedDoc.id;
                  return (
                    <div className="space-y-2.5 pt-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 pr-12">
                        <span className="text-xs font-black text-slate-500 uppercase tracking-wider">বিবরণ ও মূল তথ্য:</span>
                        {effectiveAdmin && !isEditingDescriptionInline && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleGenerateDescriptionWithAI(selectedDoc)}
                              disabled={isBusyAiDesc}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-black transition-all cursor-pointer disabled:opacity-60"
                              title="এআই দিয়ে মূল ডকুমেন্ট পড়ে সংক্ষিপ্ত বিবরণ তৈরি করুন"
                            >
                              {isBusyAiDesc ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                              <span>{isBusyAiDesc ? 'এআই লিখছে...' : displaySummaryText ? 'এআই আপডেট' : 'এআই দিয়ে বিবরণ লিখুন'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDescriptionActionError(null);
                                setInlineDescriptionDraft(cleanDescription || selectedDoc.keyTakeaway?.summary || '');
                                setIsEditingDescriptionInline(true);
                              }}
                              disabled={isBusyAiDesc}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-[11px] font-black transition-all cursor-pointer disabled:opacity-60"
                              title="ম্যানুয়ালি ডকুমেন্টের বিবরণ লিখুন বা সংশোধন করুন"
                            >
                              <Edit2 size={12} />
                              <span>{displaySummaryText ? 'এডিট' : 'ম্যানুয়ালি লিখুন'}</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {effectiveAdmin && descriptionActionError && (
                        <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold flex items-start gap-2 text-justify">
                          <AlertCircle size={14} className="shrink-0 mt-0.5" />
                          <span>{descriptionActionError}</span>
                        </div>
                      )}

                      {isBusyAiDesc ? (
                        <div className="py-5 bg-slate-50 border border-indigo-200 flex flex-col items-center justify-center text-center gap-2">
                          <Loader2 size={20} className="text-indigo-600 animate-spin" />
                          <p className="text-xs font-bold text-slate-700">এআই ডকুমেন্টটি পড়ে সংক্ষেপে মূল তথ্য লিখছে...</p>
                          <p className="text-[11px] text-slate-400 font-medium">অনুগ্রহ করে কয়েক সেকেন্ড অপেক্ষা করুন</p>
                        </div>
                      ) : effectiveAdmin && isEditingDescriptionInline ? (
                        <div className="space-y-2 bg-slate-50 p-3 border border-blue-200">
                          <textarea
                            value={inlineDescriptionDraft}
                            onChange={e => setInlineDescriptionDraft(e.target.value)}
                            placeholder="ডকুমেন্টটি কী বিষয়ে, মূল সিদ্ধান্ত বা অডিট প্রাসঙ্গিক তথ্য সংক্ষেপে লিখুন..."
                            rows={4}
                            className="w-full p-2.5 bg-white border border-slate-200 text-xs font-medium text-slate-800 leading-relaxed text-justify outline-none focus:border-blue-500"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setIsEditingDescriptionInline(false);
                                setDescriptionActionError(null);
                              }}
                              disabled={isBusySaveDesc}
                              className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-black cursor-pointer disabled:opacity-60"
                            >
                              বাতিল
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSaveInlineDescription(selectedDoc)}
                              disabled={isBusySaveDesc}
                              className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-black cursor-pointer disabled:opacity-60"
                            >
                              {isBusySaveDesc && <Loader2 size={12} className="animate-spin" />}
                              <span>{isBusySaveDesc ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
                            </button>
                          </div>
                        </div>
                      ) : displaySummaryText ? (
                        <div className="space-y-2.5">
                          {selectedDoc.keyTakeaway?.isUnclear && (
                            <div className="p-2.5 bg-amber-50 border border-amber-200 text-amber-800 flex items-start gap-2 text-xs font-bold text-justify">
                              <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-600" />
                              <span>
                                {selectedDoc.keyTakeaway.unclearNote || 'ডকুমেন্টটির লেখা অস্পষ্ট হওয়ায় অনুমান ছাড়া নিশ্চিতভাবে পড়া সম্ভব হচ্ছে না।'}
                              </span>
                            </div>
                          )}

                          <p className="text-xs text-slate-700 leading-relaxed text-justify bg-slate-50 p-3.5 rounded-xl border border-slate-200 whitespace-pre-line">
                            {displaySummaryText}
                          </p>

                          {selectedDoc.keyTakeaway?.example && selectedDoc.keyTakeaway.example.trim() !== '' && (
                            <div className="p-3 bg-emerald-50/70 border border-emerald-200/80 space-y-1">
                              <span className="text-[11px] font-black text-emerald-800 block">সহজ উদাহরণ:</span>
                              <p className="text-xs text-emerald-900 font-medium leading-relaxed text-justify whitespace-pre-line">
                                {selectedDoc.keyTakeaway.example}
                              </p>
                            </div>
                          )}

                          {selectedDoc.keyTakeaway?.summary && (
                            <div className="flex items-start gap-1.5 text-[11px] font-bold text-amber-700 bg-amber-50/70 px-2.5 py-2 border border-amber-200/70 text-justify">
                              <AlertTriangle size={13} className="shrink-0 mt-0.5 text-amber-600" />
                              <span>সতর্কতা: এআই ভুল করতে পারে। গুরুত্বপূর্ণ দাপ্তরিক বা অডিট সিদ্ধান্তের আগে অনুগ্রহ করে মূল ডকুমেন্টটি যাচাই করে নিন।</span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400 font-medium leading-relaxed text-justify bg-slate-50 p-3 rounded-xl border border-dashed border-slate-200">
                          {effectiveAdmin
                            ? 'এই ডকুমেন্টে এখনো সংক্ষিপ্ত বিবরণ যুক্ত করা হয়নি। উপরের “এআই দিয়ে বিবরণ লিখুন” অথবা “ম্যানুয়ালি লিখুন” বাটন ব্যবহার করে যুক্ত করুন।'
                            : 'এই ডকুমেন্টের সংক্ষিপ্ত বিবরণ এখনো যুক্ত করা হয়নি।'}
                        </p>
                      )}
                    </div>
                  );
                })()}

                <div className="pt-4 flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleToggleBookmark(selectedDoc.id)}
                    title={userBookmarkedDocIds.has(selectedDoc.id) ? 'বুকমার্ক সরান' : 'বুকমার্ক করুন'}
                    aria-label={userBookmarkedDocIds.has(selectedDoc.id) ? 'বুকমার্ক সরান' : 'বুকমার্ক করুন'}
                    className={`w-10 h-10 rounded-xl font-black transition-all flex items-center justify-center shrink-0 cursor-pointer border ${
                      userBookmarkedDocIds.has(selectedDoc.id)
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300 shadow-xs'
                        : 'bg-slate-100 hover:bg-emerald-50 text-slate-600 hover:text-emerald-700 border-slate-200'
                    }`}
                  >
                    <Bookmark size={16} fill={userBookmarkedDocIds.has(selectedDoc.id) ? 'currentColor' : 'none'} />
                  </button>
                  <button 
                    onClick={() => {
                      const target = selectedDoc;
                      setSelectedDoc(null);
                      setFeedbackDoc(target);
                    }}
                    className="flex-1 min-w-fit py-2.5 px-3 bg-emerald-600 text-white rounded-xl font-black text-[11px] sm:text-xs hover:bg-emerald-700 transition-all flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shadow-md"
                  >
                    <MessageSquarePlus size={15} className="shrink-0" /> এডমিনকে মতামত জানান
                  </button>
                  <button 
                    onClick={() => copyCitation(selectedDoc)}
                    className="flex-1 min-w-fit py-2.5 px-3 bg-amber-500 text-white rounded-xl font-black text-[11px] sm:text-xs hover:bg-amber-600 transition-all flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <FileText size={15} className="shrink-0" /> রেফারেন্স কপি করুন
                  </button>
                  {effectiveAdmin && (
                    <button 
                      onClick={() => {
                        const target = selectedDoc;
                        setSelectedDoc(null);
                        setEditingDoc(target);
                      }}
                      title="এডিট করুন"
                      aria-label="এডিট করুন"
                      className="w-10 h-10 bg-blue-600 text-white rounded-xl font-black hover:bg-blue-700 transition-all flex items-center justify-center shrink-0 cursor-pointer shadow-md"
                    >
                      <Edit2 size={16} />
                    </button>
                  )}
                </div>

                {shouldShowVaultAds && (
                  <div className="pt-2">
                    <AdSenseSlot
                      enabled={shouldShowVaultAds}
                      clientId={adsenseSettings.clientId}
                      slotId={adsenseSettings.slotDetailId || adsenseSettings.slotFeedId}
                      format="auto"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Safe In-App Fullscreen Document Preview Modal */}
      {selectedDoc && isFullscreenPreview && renderBodyPortal((() => {
        const activePreviewData = sessionPreviewMap[selectedDoc.id] || selectedDoc.fileData || '';
        const cleanSelectedId = extractCleanId(selectedDoc.archiveId);
        const isOriginalImg = Boolean(selectedDoc.originalFileName && /\.(jpg|jpeg|png|webp|gif)$/i.test(selectedDoc.originalFileName));
        const archiveDirectUrl =
          selectedDoc.archiveDownloadUrl ||
          (cleanSelectedId && selectedDoc.originalFileName
            ? `https://archive.org/download/${cleanSelectedId}/${encodeURIComponent(selectedDoc.originalFileName)}`
            : '');
        const isDataImage = Boolean(activePreviewData && activePreviewData.startsWith('data:image/'));
        const isArchiveImage = Boolean(!activePreviewData && isOriginalImg && archiveDirectUrl && !archiveImgError);
        const isImagePreview = isDataImage || isArchiveImage;
        const watermarkLabel = buildUserWatermarkText(activeSessionEmail || sessionUserEmail || 'Subscriber');

        return (
          <div
            onContextMenu={(e) => { if (!effectiveAdmin) e.preventDefault(); }}
            className="fixed inset-0 z-[100005] bg-slate-950/95 backdrop-blur-md flex flex-col animate-in fade-in duration-200 select-none font-bengali"
          >
            {/* Top Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-5 py-2.5 bg-slate-900/95 border-b border-slate-800 text-white shrink-0">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="px-2 py-0.5 bg-blue-600/20 text-blue-300 border border-blue-500/30 rounded-md text-[10px] font-black shrink-0">
                  {selectedDoc.category}
                </span>
                <h4 className="text-xs sm:text-sm font-black text-white truncate">
                  {selectedDoc.title}
                </h4>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {isImagePreview && (
                  <div className="flex items-center gap-1 bg-slate-800 border border-slate-700 rounded-xl p-1">
                    <button
                      type="button"
                      onClick={() => setFullscreenZoom(z => Math.max(1, Number((z - 0.1).toFixed(2))))}
                      disabled={fullscreenZoom <= 1}
                      title="জুম কমান"
                      className="p-1.5 hover:bg-slate-700 text-slate-200 rounded-lg transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <ZoomOut size={14} />
                    </button>
                    <span className="px-1.5 text-[11px] font-black text-slate-200 min-w-[44px] text-center">
                      {toBengaliDigits(Math.round(fullscreenZoom * 100))}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setFullscreenZoom(z => Math.min(3, Number((z + 0.1).toFixed(2))))}
                      disabled={fullscreenZoom >= 3}
                      title="জুম বাড়ান"
                      className="p-1.5 hover:bg-slate-700 text-slate-200 rounded-lg transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <ZoomIn size={14} />
                    </button>
                    {fullscreenZoom > 1 && (
                      <button
                        type="button"
                        onClick={() => setFullscreenZoom(1)}
                        title="আসল আকার"
                        className="p-1.5 hover:bg-slate-700 text-amber-300 rounded-lg transition-all cursor-pointer"
                      >
                        <RotateCcw size={13} />
                      </button>
                    )}
                  </div>
                )}

                {(effectiveAdmin || isFullyUnlocked || isDocumentLockEnabled) && (
                  <button
                    type="button"
                    onClick={() => handleDownloadDocument(selectedDoc, isDocGloballyDownloadUnlocked(selectedDoc))}
                    disabled={downloadingDocId === selectedDoc.id}
                    className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 rounded-xl text-[11px] font-black flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-60"
                    title="ডাউনলোড করুন"
                  >
                    {downloadingDocId === selectedDoc.id ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Download size={13} />
                    )}
                    <span className="hidden sm:inline">ডাউনলোড</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setIsFullscreenPreview(false);
                    setFullscreenZoom(1);
                  }}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-[11px] font-black flex items-center gap-1.5 transition-all cursor-pointer shadow-md"
                  title="ফুলস্ক্রিন বন্ধ করুন (Esc)"
                >
                  <Minimize2 size={14} />
                  <span>বন্ধ করুন</span>
                </button>
              </div>
            </div>

            {/* Fullscreen Viewer Body */}
            <div className="flex-1 relative overflow-hidden p-2 sm:p-4">
              {isImagePreview ? (
                <div
                  ref={fullscreenScrollRef}
                  onMouseMove={handleFullscreenBackdropMouseMove}
                  onMouseLeave={() => setFullscreenHoverSide(null)}
                  onClick={handleFullscreenBackdropClick}
                  title={
                    fullscreenHoverSide === 'left' && prevFullscreenDoc
                      ? `পূর্ববর্তী: ${prevFullscreenDoc.title} (←)`
                      : fullscreenHoverSide === 'right' && nextFullscreenDoc
                      ? isFullscreenTargetUnlocked(nextFullscreenDoc, currentFullscreenIndex + 1)
                        ? `পরবর্তী: ${nextFullscreenDoc.title} (→)`
                        : 'পরবর্তী ডকুমেন্ট আনলক প্রয়োজন (→)'
                      : undefined
                  }
                  className={`w-full h-full overflow-auto rounded-xl bg-slate-900 border border-slate-800 ${
                    fullscreenZoom === 1 ? 'flex items-center justify-center p-2' : 'p-3'
                  } ${fullscreenHoverSide ? 'cursor-pointer' : ''}`}
                >
                  <img
                    ref={fullscreenImgRef}
                    src={isDataImage ? activePreviewData : archiveDirectUrl}
                    alt={selectedDoc.title}
                    draggable={effectiveAdmin}
                    onContextMenu={(e) => { if (!effectiveAdmin) e.preventDefault(); }}
                    onLoad={(e) => {
                      if (fullscreenZoom === 1) {
                        const w = e.currentTarget.getBoundingClientRect().width;
                        if (w > 0) setFullscreenBaseWidth(w);
                      }
                    }}
                    onClick={handleFullscreenImageClick}
                    onError={() => {
                      if (isArchiveImage) setArchiveImgError(true);
                    }}
                    title={fullscreenZoom > 1 ? 'আগের আকারে ফিরতে ক্লিক করুন' : 'পড়ার জন্য বড় করে জুম করতে ক্লিক করুন'}
                    style={
                      fullscreenZoom > 1
                        ? {
                            width: fullscreenBaseWidth
                              ? `${Math.round(fullscreenBaseWidth * fullscreenZoom)}px`
                              : `${Math.round(fullscreenZoom * 100)}%`,
                            maxWidth: 'none',
                            height: 'auto'
                          }
                        : undefined
                    }
                    className={
                      fullscreenZoom === 1
                        ? 'max-h-full max-w-full object-contain mx-auto cursor-zoom-in'
                        : 'mx-auto block h-auto rounded-lg cursor-zoom-out'
                    }
                  />
                </div>
              ) : activePreviewData ? (
                <iframe
                  src={selectedDocBlobUrl || activePreviewData}
                  className="w-full h-full border-0 rounded-xl bg-white"
                  title={selectedDoc.title}
                  allowFullScreen={effectiveAdmin}
                />
              ) : (
                <div className="w-full h-full relative rounded-xl overflow-hidden border border-slate-800 bg-slate-900">
                  <iframe
                    src={`https://archive.org/embed/${cleanSelectedId}`}
                    className="w-full h-full border-0"
                    title={selectedDoc.title}
                    allowFullScreen={effectiveAdmin}
                  />
                  <div className="absolute bottom-9 left-1/2 -translate-x-1/2 px-3 py-1.5 bg-slate-950/85 backdrop-blur-xs border border-slate-700/60 rounded-xl text-center text-[10px] text-amber-300 font-bold pointer-events-none whitespace-nowrap max-w-[92vw] truncate">
                    🌐 Archive.org থেকে লোড হচ্ছে (নতুন আপলোড হলে ইনডেক্স হতে ১–৩ মিনিট সময় লাগতে পারে)
                  </div>
                </div>
              )}

              {/* Persistent Watermark Overlay for Non-Admin Viewers */}
              {!effectiveAdmin && (
                <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none select-none overflow-hidden">
                  <span className="-rotate-24 text-slate-800/18 font-mono font-black text-base sm:text-2xl tracking-wider whitespace-nowrap px-6 text-center">
                    {watermarkLabel}
                  </span>
                </div>
              )}

              {/* Previous / Next Document Navigation Arrows */}
              {activeFullscreenNavList.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigateFullscreenByOffset(-1);
                    }}
                    disabled={!prevFullscreenDoc}
                    title={prevFullscreenDoc ? `পূর্ববর্তী: ${prevFullscreenDoc.title} (←)` : 'এটি প্রথম ডকুমেন্ট'}
                    aria-label="পূর্ববর্তী ডকুমেন্ট"
                    className={`absolute left-3 sm:left-6 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-12 sm:h-12 rounded-full text-white border border-white/20 backdrop-blur-md shadow-xl flex items-center justify-center transition-all cursor-pointer active:scale-95 disabled:opacity-25 disabled:cursor-not-allowed disabled:hover:bg-slate-900/75 ${
                      fullscreenHoverSide === 'left' && prevFullscreenDoc
                        ? 'bg-blue-600 scale-105 ring-2 ring-blue-300/60'
                        : 'bg-slate-900/75 hover:bg-blue-600'
                    }`}
                  >
                    <ChevronLeft size={22} />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigateFullscreenByOffset(1);
                    }}
                    disabled={!nextFullscreenDoc}
                    title={
                      nextFullscreenDoc
                        ? isFullscreenTargetUnlocked(nextFullscreenDoc, currentFullscreenIndex + 1)
                          ? `পরবর্তী: ${nextFullscreenDoc.title} (→)`
                          : 'পরবর্তী ডকুমেন্ট আনলক প্রয়োজন (→)'
                        : 'এটি শেষ ডকুমেন্ট'
                    }
                    aria-label="পরবর্তী ডকুমেন্ট"
                    className={`absolute right-3 sm:right-6 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-12 sm:h-12 rounded-full text-white border border-white/20 backdrop-blur-md shadow-xl flex items-center justify-center transition-all cursor-pointer active:scale-95 disabled:opacity-25 disabled:cursor-not-allowed disabled:hover:bg-slate-900/75 ${
                      fullscreenHoverSide === 'right' && nextFullscreenDoc
                        ? 'bg-blue-600 scale-105 ring-2 ring-blue-300/60'
                        : 'bg-slate-900/75 hover:bg-blue-600'
                    }`}
                  >
                    <ChevronRight size={22} />
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })())}

      {/* Side-by-Side Duplicate Comparison Modal */}
      {effectiveAdmin && fixTitleComparisonPair && renderBodyPortal((() => {
        const renderComparisonPane = (
          paneDoc: ExtendedArchiveDoc,
          role: 'previous' | 'current'
        ) => {
          const activeData = sessionPreviewMap[paneDoc.id] || paneDoc.fileData || '';
          const cleanId = extractCleanId(paneDoc.archiveId);
          const isImgFile = Boolean(
            paneDoc.originalFileName && /\.(jpg|jpeg|png|webp|gif)$/i.test(paneDoc.originalFileName)
          );
          const directUrl =
            paneDoc.archiveDownloadUrl ||
            (cleanId && paneDoc.originalFileName
              ? `https://archive.org/download/${cleanId}/${encodeURIComponent(paneDoc.originalFileName)}`
              : '');
          const imgFailed = role === 'previous' ? comparisonArchiveImgError.previous : comparisonArchiveImgError.current;
          const displayMemo =
            role === 'current'
              ? paneDoc.memoNo || fixTitleComparisonPair.extractedMemoNo
              : paneDoc.memoNo;
          const displayDate =
            role === 'current'
              ? paneDoc.docDate || fixTitleComparisonPair.extractedDocDate
              : paneDoc.docDate;

          const displayTitle =
            role === 'current'
              ? fixTitleComparisonPair.suggestedTitle || paneDoc.title
              : paneDoc.title;

          return (
            <div className="flex flex-col min-h-0 h-full bg-white">
              <div
                className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out shrink-0 ${
                  showComparisonDetails ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                }`}
              >
                <div className="min-h-0 overflow-hidden">
                  <div
                    className={`px-4 py-2.5 border-b border-slate-200 space-y-1.5 ${
                      role === 'previous' ? 'bg-blue-50/75' : 'bg-amber-50/75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span
                        className={`text-[11px] font-black uppercase tracking-wide whitespace-nowrap shrink-0 ${
                          role === 'previous' ? 'text-blue-800' : 'text-amber-900'
                        }`}
                      >
                        {role === 'previous' ? 'পূর্বের ডকুমেন্ট (ভল্টে সংরক্ষিত)' : 'বর্তমান ডকুমেন্ট (যাচাইকৃত)'}
                      </span>
                      <span className="text-[11px] font-bold text-slate-500 whitespace-nowrap shrink-0">
                        {paneDoc.category} · আপলোড: {formatDateBN(getDocUploadDateStr(paneDoc))}
                      </span>
                    </div>

                    <h4
                      className="text-sm font-black text-slate-900 leading-snug truncate"
                      onMouseEnter={(e) => {
                        const el = e.currentTarget;
                        el.title = displayTitle && el.scrollWidth > el.clientWidth ? displayTitle : '';
                      }}
                    >
                      {displayTitle}
                    </h4>

                    <div className="flex items-center gap-3 min-h-[20px] min-w-0 text-[11px] font-bold text-slate-600">
                      {displayMemo && (
                        <span className="font-mono text-blue-700 whitespace-nowrap shrink-0">
                          স্মারক: {displayMemo}
                        </span>
                      )}
                      {displayDate && (
                        <span className="whitespace-nowrap shrink-0">
                          তারিখ: {formatDateBN(displayDate)}
                        </span>
                      )}
                      {role === 'current' && paneDoc.title && paneDoc.title !== displayTitle && (
                        <span
                          className="block text-[11px] font-bold text-slate-500 truncate min-w-0 flex-1"
                          onMouseEnter={(e) => {
                            const el = e.currentTarget;
                            el.title = el.scrollWidth > el.clientWidth ? `মূল শিরোনাম: ${paneDoc.title}` : '';
                          }}
                        >
                          · মূল: {paneDoc.title}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex-1 min-h-[260px] bg-slate-900 p-2 sm:p-3 flex items-center justify-center overflow-auto">
                {activeData && activeData.startsWith('data:image/') ? (
                  <img
                    src={activeData}
                    alt={paneDoc.title}
                    className="max-h-full max-w-full object-contain mx-auto bg-white rounded shadow-md"
                  />
                ) : activeData ? (
                  <iframe
                    src={role === 'current' && comparisonLocalBlobUrl ? comparisonLocalBlobUrl : activeData}
                    title={paneDoc.title}
                    className="w-full h-full border-0 rounded bg-white"
                  />
                ) : isImgFile && directUrl && !imgFailed ? (
                  <img
                    src={directUrl}
                    alt={paneDoc.title}
                    className="max-h-full max-w-full object-contain mx-auto bg-white rounded shadow-md"
                    onError={() =>
                      setComparisonArchiveImgError(prev => ({
                        ...prev,
                        [role]: true
                      }))
                    }
                  />
                ) : cleanId ? (
                  <iframe
                    src={`https://archive.org/embed/${cleanId}`}
                    title={paneDoc.title}
                    className="w-full h-full border-0 rounded bg-slate-950"
                  />
                ) : (
                  <div className="text-center text-slate-400 text-xs font-bold px-6">
                    ডকুমেন্ট প্রিভিউ লিংক পাওয়া যায়নি।
                  </div>
                )}
              </div>
            </div>
          );
        };

        return (
          <div
            onClick={() => setFixTitleComparisonPair(null)}
            className="fixed inset-0 z-[100050] flex items-center justify-center p-3 sm:p-6 bg-slate-950/85 backdrop-blur-md cursor-pointer animate-in fade-in duration-200 font-bengali"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-7xl h-[90vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden cursor-default animate-in zoom-in-95 duration-200"
            >
              <div className="px-4 sm:px-5 py-2.5 bg-slate-900 text-white border-b border-slate-800 shrink-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
                    <h3 className="text-sm sm:text-base font-black text-white whitespace-nowrap">
                      পাশাপাশি ডকুমেন্ট তুলনা
                    </h3>
                    <span className="text-[11px] font-bold text-slate-300 truncate">
                      (বামে: পূর্বের ভল্ট নথি · ডানে: বর্তমান নথি)
                    </span>
                  </div>
                  <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
                    <span className="hidden lg:inline text-[11px] font-bold text-slate-400">
                      পপ-আপের বাইরে ক্লিক করলে বন্ধ হবে
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowComparisonDetails(prev => !prev)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 text-[11px] font-black rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {showComparisonDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      <span>{showComparisonDetails ? 'বিস্তারিত লুকান' : 'বিস্তারিত দেখুন'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFixTitleComparisonPair(null)}
                      className="p-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-full transition-colors cursor-pointer"
                      title="বন্ধ করুন (Esc)"
                    >
                      <X size={17} />
                    </button>
                  </div>
                </div>
                <div
                  className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${
                    showComparisonDetails ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="min-h-0 overflow-hidden">
                    <p
                      className="text-[11px] font-bold text-amber-300 truncate pt-1"
                      onMouseEnter={(e) => {
                        const el = e.currentTarget;
                        el.title =
                          fixTitleComparisonPair.reason && el.scrollWidth > el.clientWidth
                            ? fixTitleComparisonPair.reason
                            : '';
                      }}
                    >
                      {fixTitleComparisonPair.reason}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-y-auto lg:overflow-hidden">
                {renderComparisonPane(fixTitleComparisonPair.previousDoc, 'previous')}
                {renderComparisonPane(fixTitleComparisonPair.currentDoc, 'current')}
              </div>
            </div>
          </div>
        );
      })())}

      {/* Document Feedback / Opinion Modal */}
      {feedbackDoc && renderBodyPortal(
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-300 overflow-y-auto font-bengali">
          <div className="w-full max-w-lg bg-white rounded-2xl p-6 md:p-8 shadow-2xl border border-slate-100 space-y-5 animate-in zoom-in-95 duration-300 my-auto">
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center font-black shrink-0">
                  <MessageSquarePlus size={22} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">ডকুমেন্ট সম্পর্কে মতামত প্রদান</h3>
                  <p className="text-xs text-slate-500 font-bold">এডমিনকে আপনার মতামত বা সার্কুলার সম্পর্কিত তথ্য জানান</p>
                </div>
              </div>
              <button 
                onClick={() => { setFeedbackDoc(null); setFeedbackSubmitted(false); }}
                className="p-2 text-slate-400 hover:text-slate-900 rounded-full hover:bg-slate-100 transition-all cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            {/* Target Document Info Box */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/80 space-y-1">
              <span className="text-[10px] font-black uppercase text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                {feedbackDoc.category}
              </span>
              <h4 className="font-black text-slate-900 text-xs md:text-sm leading-snug">{feedbackDoc.title}</h4>
              {feedbackDoc.memoNo && (
                <p className="text-[11px] font-bold text-slate-500">স্মারক নং: {feedbackDoc.memoNo}</p>
              )}
            </div>

            {feedbackSubmitted ? (
              <div className="p-6 bg-emerald-50 border border-emerald-200 rounded-xl text-center space-y-2">
                <CheckCircle2 size={36} className="mx-auto text-emerald-600" />
                <h4 className="font-black text-emerald-900 text-sm">আপনার মতামত সফলভাবে পাঠানো হয়েছে!</h4>
                <p className="text-xs text-emerald-700 font-bold">WhatsApp বার্তার মাধ্যমে এডমিনকে অবহিত করা হয়েছে। ধন্যবাদ।</p>
              </div>
            ) : (
              <form onSubmit={handleSendFeedback} className="space-y-4 text-xs font-bold">
                <div className="space-y-1">
                  <label className="text-slate-700 font-black">আপনার নাম / জিমেইল (ঐচ্ছিক):</label>
                  <input 
                    type="text"
                    placeholder="যেমন: জহিরুল ইসলাম / user@gmail.com"
                    value={feedbackUserName}
                    onChange={e => setFeedbackUserName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-slate-700 font-black">আপনার মতামত বা প্রশ্ন:*</label>
                  <textarea 
                    required
                    rows={4}
                    placeholder="এই সার্কুলার বা নির্দেশিকা সম্পর্কে আপনার মতামত লিখুন..."
                    value={feedbackMessage}
                    onChange={e => setFeedbackMessage(e.target.value)}
                    className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-emerald-500 min-h-[100px]"
                  ></textarea>
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button 
                    type="button"
                    onClick={() => setFeedbackDoc(null)}
                    className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-black text-xs transition-all cursor-pointer"
                  >
                    বাতিল
                  </button>
                  <button 
                    type="submit"
                    className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs transition-all flex items-center gap-2 shadow-md cursor-pointer"
                  >
                    <Send size={15} /> WhatsApp-এ এডমিনকে মতামত জানান
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Admin-Only Document Addition Modal */}
      {showAddModal && effectiveAdmin && renderBodyPortal(
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-300 overflow-y-auto font-bengali">
          <div className="w-full max-w-2xl bg-white rounded-2xl p-6 md:p-8 shadow-2xl border border-slate-100 space-y-6 animate-in slide-in-from-bottom-6 duration-300 my-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center font-black">
                  {editingDoc ? <Edit2 size={20} /> : <Plus size={20} />}
                </div>
                <div>
                  <h3 className="text-xl font-black text-slate-900">
                    {editingDoc ? 'রেফারেন্স এডিট করুন' : 'নতুন অডিট সার্কুলার / গেজেট যুক্ত করুন'}
                  </h3>
                  <p className="text-xs text-slate-400 font-bold">অ্যাডমিন মোড: সরাসরি ভল্টে প্রকাশিত হবে</p>
                </div>
              </div>
              <button 
                onClick={() => {
                  if (aiAbortRef.current) {
                    aiAbortRef.current.abort();
                    aiAbortRef.current = null;
                  }
                  aiRetrySkipRef.current = null;
                  setShowAddModal(false);
                  setEditingDoc(null);
                  setNewDocFile(null);
                  setIsAnalyzingAI(false);
                  setAiRetryNotice(null);
                  setAiSuccessMessage(null);
                  setAiWarningMessage(null);
                  setAiDuplicateMatch(null);
                  setIgnoreDuplicateOverride(false);
                }}
                className="p-2 text-slate-400 hover:text-slate-900 rounded-full hover:bg-slate-100 transition-all"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleAddDocument} className="space-y-4 text-xs font-bold">
              {/* Real-time AI + Field Duplicate Warning Banner with Admin Ignore Override */}
              {duplicateWarning && (
                <div className={`p-4 rounded-2xl border-2 space-y-2.5 animate-in fade-in duration-200 ${
                  ignoreDuplicateOverride
                    ? 'bg-sky-50 border-sky-300 text-sky-950'
                    : 'bg-amber-50 border-amber-400 text-amber-950'
                }`}>
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle size={19} className={`${ignoreDuplicateOverride ? 'text-sky-600' : 'text-amber-600'} shrink-0 mt-0.5`} />
                    <div className="text-xs leading-relaxed space-y-1 flex-1">
                      <p className="font-black">
                        {ignoreDuplicateOverride
                          ? '✓ সতর্কবার্তা উপেক্ষা করা হয়েছে — এটিকে আলাদা নথি হিসেবে আপলোডের অনুমতি দেওয়া হয়েছে'
                          : '⚠️ সতর্কতা: এই ডকুমেন্টটি পূর্বেই আপলোড করা হয়েছে!'}
                      </p>
                      <div className="p-2 rounded-xl bg-white/80 border border-amber-200/80 space-y-0.5">
                        <p className="font-black text-slate-900">
                          পূর্বের নথির শিরোনাম: &ldquo;{duplicateWarning.matchedDoc.title}&rdquo;
                        </p>
                        <p className="text-[11px] text-slate-600">
                          অবস্থান: {duplicateWarning.location === 'pending' ? 'অপেক্ষমাণ তালিকা' : 'মূল ভল্ট'}
                          {duplicateWarning.matchedPageNumber ? ` • পূর্বের পেজ #${toBengaliDigits(duplicateWarning.matchedPageNumber)}` : ''}
                          {duplicateWarning.matchedDoc.memoNo ? ` • স্মারক: ${duplicateWarning.matchedDoc.memoNo}` : ''}
                          {duplicateWarning.matchedDoc.docDate ? ` • তারিখ: ${duplicateWarning.matchedDoc.docDate}` : ''}
                        </p>
                        <p className="text-[11px] text-amber-900 font-medium">
                          কারণ: {duplicateWarning.reason}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const mDoc = duplicateWarning.matchedDoc;
                        let pendingList: any[] = [];
                        if (duplicateWarning.location === 'pending') {
                          try {
                            pendingList = JSON.parse(localStorage.getItem('pending_audit_documents') || '[]');
                          } catch (e) {}
                        }
                        const pool = duplicateWarning.location === 'pending' ? [...pendingList, ...documents] : documents;
                        const resolvedPrev: ExtendedArchiveDoc =
                          pool.find((d: any) => d && mDoc?.id && d.id === mDoc.id) ||
                          pool.find((d: any) => d && mDoc?.title && String(d.title || '').trim() === String(mDoc.title).trim()) ||
                          {
                            id: mDoc?.id || '__dup_prev__',
                            title: mDoc?.title || 'পূর্ববর্তী নথি',
                            category: mDoc?.category || 'সার্কুলার',
                            archiveId: mDoc?.archiveId || mDoc?.archiveUrl || '',
                            archiveDownloadUrl: mDoc?.archiveDownloadUrl,
                            originalFileName: mDoc?.originalFileName,
                            docDate: mDoc?.docDate || '',
                            memoNo: mDoc?.memoNo || '',
                            authority: mDoc?.authority || '',
                            description: mDoc?.description || '',
                            tags: '',
                            createdAt: mDoc?.createdAt || ''
                          };
                        const candidateTitle = newDoc.title?.trim() || newDocFile?.name || 'নতুন ডকুমেন্ট';
                        const currentPreviewDoc: ExtendedArchiveDoc = {
                          id: editingDoc?.id || '__upload_candidate__',
                          title: newDocFile?.name || candidateTitle,
                          category: newDoc.category || 'সার্কুলার',
                          archiveId: newDocFile?.data ? '' : (newDoc.archiveId || editingDoc?.archiveId || ''),
                          archiveDownloadUrl: editingDoc?.archiveDownloadUrl,
                          originalFileName: newDocFile?.name || editingDoc?.originalFileName,
                          docDate: newDoc.docDate || '',
                          memoNo: newDoc.memoNo || '',
                          authority: newDoc.authority || '',
                          description: newDoc.description || '',
                          tags: '',
                          fileData: newDocFile?.data || editingDoc?.fileData || '',
                          createdAt: new Date().toISOString()
                        };
                        setFixTitleComparisonPair({
                          previousDoc: resolvedPrev,
                          currentDoc: currentPreviewDoc,
                          suggestedTitle: candidateTitle,
                          extractedMemoNo: newDoc.memoNo,
                          extractedDocDate: newDoc.docDate,
                          reason: duplicateWarning.reason
                        });
                      }}
                      className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl text-[11px] font-black shadow-xs transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                      title="পূর্বের নথি ও বর্তমান ফাইল পাশাপাশি মিলিয়ে দেখুন"
                    >
                      <Eye size={13} />
                      <span>পাশাপাশি দেখুন</span>
                    </button>
                    {!ignoreDuplicateOverride ? (
                      <button
                        type="button"
                        onClick={() => setIgnoreDuplicateOverride(true)}
                        className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[11px] font-black shadow-xs transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                      >
                        <CheckCircle2 size={13} />
                        <span>সতর্কবার্তা উপেক্ষা করে এটি আলাদা নথি হিসেবে আপলোড করুন</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setIgnoreDuplicateOverride(false)}
                        className="px-3 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-[11px] font-black transition-all cursor-pointer"
                      >
                        পূর্বাবস্থায় ফিরুন
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* 1-Click Direct File Upload Section */}
              <div className="p-4 bg-gradient-to-r from-emerald-50 to-teal-50 border-2 border-dashed border-emerald-300 rounded-2xl space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm shrink-0">
                      <FileText size={20} />
                    </div>
                    <div>
                      <h4 className="text-xs font-black text-slate-800">সরাসরি ফাইল সিলেক্ট করুন (স্বয়ংক্রিয় আপলোড)</h4>
                      <p className="text-[11px] text-slate-500 font-bold">PDF বা ছবি বাছলে স্বয়ংক্রিয়ভাবে Archive.org আইডি তৈরি হবে ও তাৎক্ষণিক প্রিভিউ লোড হবে</p>
                    </div>
                  </div>
                  <div>
                    <input
                      type="file"
                      id="admin-doc-direct-file-input"
                      accept=".pdf,image/*"
                      className="hidden"
                      onChange={handleDirectFileChange}
                    />
                    <label
                      htmlFor="admin-doc-direct-file-input"
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-sm transition-all cursor-pointer active:scale-95 shrink-0"
                    >
                      <Upload size={14} /> ফাইল নির্বাচন করুন
                    </label>
                  </div>
                </div>

                {/* AI Analysis Loader & Status */}
                {isAnalyzingAI && (
                  <div className="p-3 bg-blue-50/90 border border-blue-300 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs font-black text-blue-800">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin shrink-0"></div>
                      <span>
                        {aiRetryNotice
                          ? `⏳ জেমিনি সার্ভারে উচ্চ চাপ রয়েছে — ${toBengaliDigits(aiRetryNotice.remainingSec)} সেকেন্ড পর স্বয়ংক্রিয়ভাবে পুনরায় চেষ্টা করা হবে (চেষ্টা ${toBengaliDigits(aiRetryNotice.attempt)}/${toBengaliDigits(aiRetryNotice.maxAttempts)})...`
                          : '🤖 এআই ডকুমেন্টটি পড়ছে ও তথ্য উদ্ধার করছে...'}
                      </span>
                    </div>
                    {aiRetryNotice && (
                      <button
                        type="button"
                        onClick={() => aiRetrySkipRef.current?.()}
                        className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-black transition-all cursor-pointer flex items-center gap-1 shadow-xs shrink-0"
                      >
                        <RefreshCw size={12} />
                        <span>এখনই চেষ্টা করুন</span>
                      </button>
                    )}
                  </div>
                )}

                {aiSuccessMessage && !isAnalyzingAI && (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-300 rounded-xl flex items-center gap-2 text-xs font-black text-emerald-800 animate-in fade-in">
                    <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                    <span>{aiSuccessMessage}</span>
                  </div>
                )}

                {aiWarningMessage && !isAnalyzingAI && (
                  <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl flex flex-wrap items-start justify-between gap-2 text-xs font-bold text-amber-900 animate-in fade-in shadow-xs">
                    <div className="flex items-start gap-2 flex-1 min-w-0">
                      <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p>{aiWarningMessage}</p>
                        {aiWarningMessage.includes('GEMINI_API_KEY') && (
                          <p className="text-[11px] text-amber-700 font-normal">
                            📌 Vercel ড্যাশবোর্ডে <strong>Settings &gt; Environment Variables</strong>-এ <strong>GEMINI_API_KEY</strong> যুক্ত করলেই এআই ফাইল প্রসেসিং কার্যকর হবে।
                          </p>
                        )}
                      </div>
                    </div>
                    {newDocFile?.data && !aiWarningMessage.includes('GEMINI_API_KEY') && (
                      <button
                        type="button"
                        onClick={() => void handleRetryDirectAiAnalysis()}
                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[11px] font-black transition-all cursor-pointer flex items-center gap-1 shadow-xs shrink-0 active:scale-95"
                      >
                        <RefreshCw size={12} />
                        <span>আবার স্বয়ংক্রিয় চেষ্টা শুরু করুন</span>
                      </button>
                    )}
                  </div>
                )}

                {newDocFile && (
                  <div className="p-2.5 bg-white border border-emerald-200 rounded-xl flex items-center justify-between text-xs animate-in fade-in">
                    <span className="font-bold text-emerald-800 truncate flex items-center gap-1.5">
                      <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                      {newDocFile.name} ({newDocFile.size})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (aiAbortRef.current) {
                          aiAbortRef.current.abort();
                          aiAbortRef.current = null;
                        }
                        aiRetrySkipRef.current = null;
                        setIsAnalyzingAI(false);
                        setAiRetryNotice(null);
                        setNewDocFile(null);
                        setAiSuccessMessage(null);
                        setAiWarningMessage(null);
                        setAiDuplicateMatch(null);
                        setIgnoreDuplicateOverride(false);
                      }}
                      className="text-red-500 hover:text-red-700 font-bold text-[11px] ml-2 cursor-pointer"
                    >
                      মুছুন
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 bg-blue-50 p-4 rounded-xl border border-blue-100">
                <label className="text-blue-900 font-black uppercase tracking-wider flex items-center gap-1">
                  Archive.org লিঙ্ক বা আইডি
                </label>
                <div className="flex gap-2">
                  <input 
                    type="text"
                    required
                    placeholder="https://archive.org/details/your_file_id"
                    value={newDoc.archiveId}
                    onChange={e => setNewDoc({ ...newDoc, archiveId: e.target.value })}
                    className="flex-1 px-4 py-2.5 bg-white border border-blue-200 rounded-xl font-mono text-xs outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-slate-600 font-black">ডকুমেন্ট শিরোনাম</label>
                <input 
                  type="text"
                  required
                  placeholder="যেমন: সরকারি চাকুরিজীবীদের বাড়ি ভাড়া ভাতা বৃদ্ধি সার্কুলার"
                  value={newDoc.title}
                  onChange={e => setNewDoc({ ...newDoc, title: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-bold outline-none focus:bg-white focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-slate-600 font-black">ক্যাটাগরি</label>
                  <select 
                    value={newDoc.category}
                    onChange={e => setNewDoc({ ...newDoc, category: e.target.value as any })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-bold outline-none focus:bg-white focus:border-blue-500"
                  >
                    {categories.filter(c => c !== 'সকল').map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-slate-600 font-black">জারির তারিখ (ঐচ্ছিক)</label>
                  <input 
                    type="date"
                    value={newDoc.docDate}
                    onChange={e => setNewDoc({ ...newDoc, docDate: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-bold outline-none focus:bg-white focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-slate-600 font-black">স্মারক নম্বর</label>
                  <input 
                    type="text"
                    placeholder="যেমন: ০৭.০০.০০০০.১৬১.৩৮.০০১"
                    value={newDoc.memoNo}
                    onChange={e => setNewDoc({ ...newDoc, memoNo: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-bold outline-none focus:bg-white focus:border-blue-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-slate-600 font-black">কর্তৃপক্ষ</label>
                  <input 
                    type="text"
                    placeholder="যেমন: অর্থ বিভাগ / সিএজি অফিস"
                    value={newDoc.authority}
                    onChange={e => setNewDoc({ ...newDoc, authority: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-bold outline-none focus:bg-white focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-slate-600 font-black">বিবরণ</label>
                <textarea 
                  placeholder="ডকুমেন্টের প্রয়োজনীয় বিবরণ লিখুন..."
                  value={newDoc.description}
                  onChange={e => setNewDoc({ ...newDoc, description: e.target.value })}
                  className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl font-bold outline-none focus:bg-white focus:border-blue-500 min-h-[80px]"
                ></textarea>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  disabled={isPublishing}
                  onClick={() => setShowAddModal(false)}
                  className="flex-1 py-3 bg-slate-100 text-slate-600 rounded-xl font-black hover:bg-slate-200 transition-all disabled:opacity-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isPublishing}
                  className="flex-[2] py-3 bg-blue-600 text-white rounded-xl font-black hover:bg-blue-700 transition-all shadow-lg shadow-blue-500/20 disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isPublishing && <Loader2 size={15} className="animate-spin" />}
                  <span>
                    {isPublishing
                      ? (newDocFile ? 'Archive.org-এ আপলোড হচ্ছে...' : 'সংরক্ষণ হচ্ছে...')
                      : (editingDoc ? 'আপডেট করুন' : 'সরাসরি প্রকাশ করুন')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Access & Subscription Modal */}
      <UnlockStatusModal
        isOpen={showUnlockModal}
        onClose={() => setShowUnlockModal(false)}
        isSubscribed={isSubscribed}
        isAdmin={effectiveAdmin}
        whitelistedEmails={whitelistedEmails}
        currentUserEmail={currentUserEmail}
        sessionUserEmail={sessionUserEmail}
        activeSubscription={activeSubscription}
        pendingPaymentRequest={pendingPaymentRequest}
        lastRejectedRequest={lastRejectedRequest}
        onRefreshPaymentStatus={refreshSubscriptionData}
        onPaymentSubmitted={(reqs) => setPaymentRequests(reqs)}
        whatsappNumber={paymentNumber}
        paymentNumber={paymentNumber}
        onUpdatePaymentNumber={handleUpdatePaymentNumber}
        onVerifyGmail={handleVerifyGmail}
        onActivateSubscription={(trxId, phone) => {
          setIsSubscribed(true);
        }}
        initialTab={modalInitialTab}
        lockMode={lockMode}
        isFreeSubscriber={isFreeSubscribed}
        unlockContext={unlockContext}
        onFreeSubscribeActivated={handleActivateFreeSubscription}
        onSetDemoState={(state) => {
          setIsSubscribed(state.isSubscribed);
          setDemoAdmin(state.isAdmin);
          if (state.demoEmail !== undefined) {
            setCurrentUserEmail(state.demoEmail);
          }
        }}
      />

      {/* Public Legal & Policy Modal */}
      {legalModalSection && renderBodyPortal(
        <PublicLegalModal
          section={legalModalSection}
          onClose={() => setLegalModalSection(null)}
          onSelectSection={setLegalModalSection}
          contactLink={contactLink}
        />
      )}

      {/* Gmail Access & Payment Approval Modal (Admin) */}
      <PendingDocsModal
        isOpen={showPendingModal}
        onClose={() => setShowPendingModal(false)}
        isAdmin={effectiveAdmin}
        whitelistedEmails={whitelistedEmails}
        onAddWhitelistedEmail={handleAddWhitelistedEmail}
        onRemoveWhitelistedEmail={handleRemoveWhitelistedEmail}
        uploaderEmails={uploaderEmails}
        onToggleUploaderEmail={handleToggleUploaderEmail}
        auditRegisterEmails={auditRegisterEmails}
        onToggleAuditRegisterEmail={handleToggleAuditRegisterEmail}
        whatsappNumber={paymentNumber}
        onUpdateWhatsappNumber={handleUpdatePaymentNumber}
        paymentRequests={paymentRequests}
        userSubscriptions={userSubscriptions}
        onApprovePayment={handleApprovePayment}
        onRejectPayment={handleRejectPayment}
        onExtendSubscription={handleExtendSubscription}
        onRevokeSubscription={handleRevokeSubscription}
      />

      {/* Active Session Lock Notice Modal */}
      {sessionLockedNotice && renderBodyPortal(
        <div className="fixed inset-0 z-[9999] bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 font-bengali">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 text-center shadow-2xl border border-red-200">
            <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4 text-red-600 shadow-inner">
              <Lock size={28} />
            </div>
            <h3 className="text-xl font-black text-slate-900 mb-2">সক্রিয় সেশন স্থগিত করা হয়েছে</h3>
            <p className="text-sm text-slate-600 leading-relaxed mb-6 font-medium">
              {sessionLockedNotice}
            </p>
            <button
              onClick={() => setSessionLockedNotice(null)}
              className="w-full py-3 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl shadow-lg transition-colors cursor-pointer"
            >
              ঠিক আছে (বন্ধ করুন)
            </button>
          </div>
        </div>
      )}

      {/* Package Download Quota Reached Modal */}
      {downloadQuotaNotice && renderBodyPortal(
        <div className="fixed inset-0 z-[99999] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200 font-bengali">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 text-center shadow-2xl border border-amber-200 space-y-4">
            <div className="w-14 h-14 bg-amber-100 rounded-full flex items-center justify-center mx-auto text-amber-600 shadow-inner">
              <Download size={26} />
            </div>
            <div className="space-y-2">
              <h3 className="text-lg font-black text-slate-900">প্যাকেজের ডাউনলোড লিমিট পূর্ণ হয়েছে</h3>
              <p className="text-xs text-slate-600 leading-relaxed font-medium">
                আপনার <strong>{downloadQuotaNotice.planName}</strong> প্যাকেজের নির্ধারিত{' '}
                <strong>{toBengaliDigits(downloadQuotaNotice.limit)}টি</strong> ডাউনলোড কোটা সম্পন্ন হয়েছে।
                তবে মেয়াদ থাকা পর্যন্ত আপনি অনলাইনে সকল সার্কুলার আনলিমিটেড পড়তে ও সাইটেশন কপি করতে পারবেন।
              </p>
              <p className="text-[11px] text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
                আনলিমিটেড বা আরও বেশি ডাউনলোড পেতে ৬ মাস (৬০টি) অথবা ১ বছর (আনলিমিটেড) প্যাকেজে আপগ্রেড করুন।
              </p>
            </div>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setDownloadQuotaNotice(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs rounded-xl transition-all cursor-pointer"
              >
                বন্ধ করুন
              </button>
              <button
                type="button"
                onClick={() => {
                  setDownloadQuotaNotice(null);
                  setUnlockContext('download');
                  setModalInitialTab('payment');
                  setShowUnlockModal(true);
                }}
                className="flex-[1.5] py-2.5 bg-pink-600 hover:bg-pink-700 text-white font-black text-xs rounded-xl shadow-md transition-all cursor-pointer"
              >
                প্যাকেজ আপগ্রেড করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AI Ask Document Search Modal */}
      {showAiAskModal && renderBodyPortal(
        <div className="fixed inset-0 z-[99999] bg-slate-950/75 backdrop-blur-sm flex items-start justify-center p-4 pt-6 md:pt-12 overflow-y-auto animate-in fade-in duration-200 font-bengali">
          <div className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl border border-slate-200 overflow-hidden my-auto">
            <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-6 md:p-8 text-white flex items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-indigo-500/20 text-indigo-200 border border-indigo-400/30 rounded-full text-[11px] font-black">
                  <Sparkles size={12} className="text-amber-300" /> স্মার্ট এআই অনুসন্ধান
                </div>
                <h3 className="text-lg md:text-xl font-black tracking-tight">এআইকে জিজ্ঞেস করুন</h3>
                <p className="text-xs text-slate-300 font-medium leading-relaxed">
                  ডকুমেন্টের পুরো নাম বা স্মারক মনে না থাকলে যতটুকু মনে আছে (বিষয়, সাল, মন্ত্রণালয় বা নিয়মের অংশ) লিখে জিজ্ঞেস করুন।
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAiAskModal(false)}
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer shrink-0"
                title="বন্ধ করুন"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 md:p-8 space-y-5">
              <form onSubmit={handleAskAiDocuments} className="space-y-4">
                <div className="relative">
                  <textarea
                    value={aiAskQuery}
                    onChange={e => setAiAskQuery(e.target.value)}
                    aria-label="ডকুমেন্টের নাম বা স্মারক নম্বর মনে না থাকলে যতটুকু মনে আছে সাধারণ ভাষায় লিখুন"
                    rows={8}
                    className="w-full min-h-[285px] sm:min-h-[240px] md:min-h-[215px] p-4 md:p-5 bg-slate-50 border border-slate-200 rounded-xl text-xs md:text-sm font-bold text-slate-800 leading-relaxed outline-none focus:bg-white focus:border-indigo-500 transition-colors resize-none"
                  />
                  {!aiAskQuery && (
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 p-4 md:p-5 pointer-events-none select-none text-xs md:text-sm leading-relaxed overflow-hidden"
                    >
                      <p className="font-semibold text-slate-500 text-justify mb-2.5">
                        ডকুমেন্টের নাম বা স্মারক নম্বর মনে না থাকলেও চিন্তা নেই—যতটুকু মনে আছে সাধারণ ভাষায় লিখুন। যেমন:
                      </p>
                      <div className="space-y-2">
                        <div className="flex items-start gap-2">
                          <span className="text-indigo-400 font-black shrink-0">•</span>
                          <p className="flex-1 min-w-0 text-justify font-medium text-slate-400">
                            <span className="font-bold text-slate-500">বিষয় ও সাল দিয়ে:</span> ‘২০১৫ বা ২০১৬ সালের দিকে সরকারি চাকরিজীবীদের ভ্রমণ ভাতা (TA/DA) বৃদ্ধির অর্থ মন্ত্রণালয়ের সার্কুলার’
                          </p>
                        </div>
                        <div className="flex items-start gap-2">
                          <span className="text-indigo-400 font-black shrink-0">•</span>
                          <p className="flex-1 min-w-0 text-justify font-medium text-slate-400">
                            <span className="font-bold text-slate-500">নিয়ম বা অডিট বিষয় দিয়ে:</span> ‘আউটসোর্সিং প্রক্রিয়ায় জনবল নিয়োগ ও বেতন সংক্রান্ত নীতিমালা’ অথবা ‘পেনশন ও গ্র্যাচুইটি হিসাবের বিএসআর নিয়ম’
                          </p>
                        </div>
                        <div className="flex items-start gap-2">
                          <span className="text-indigo-400 font-black shrink-0">•</span>
                          <p className="flex-1 min-w-0 text-justify font-medium text-slate-400">
                            <span className="font-bold text-slate-500">দপ্তর বা ধরন দিয়ে:</span> ‘সিএজি (CAG) অফিসের অডিট আপত্তি নিষ্পত্তি সংক্রান্ত প্রজ্ঞাপন বা গেজেট’
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-400">
                    <span>
                      মোট {toBengaliDigits(String(documents.length))}টি ডকুমেন্ট যাচাইযোগ্য
                    </span>
                    <span className="text-slate-300">•</span>
                    {aiAskDailyLimit === null ? (
                      <span className="text-indigo-600 font-black">আনলিমিটেড এআই সার্চ</span>
                    ) : (
                      <span
                        className={
                          aiAskRemainingToday === 0
                            ? 'text-rose-600 font-black'
                            : 'text-slate-600 font-bold'
                        }
                      >
                        আজকের বাকি সার্চ: {toBengaliDigits(String(aiAskRemainingToday))}/
                        {toBengaliDigits(String(aiAskDailyLimit))}টি
                      </span>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={isAiAsking || !aiAskQuery.trim()}
                    className="px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-black flex items-center gap-2 shadow-md cursor-pointer transition-all active:scale-95"
                  >
                    {isAiAsking ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} className="text-amber-300" />}
                    <span>{isAiAsking ? 'যাচাই করা হচ্ছে...' : 'এআই দিয়ে খুঁজুন'}</span>
                  </button>
                </div>
              </form>

              {aiAskError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-start gap-2.5">
                  <AlertCircle size={16} className="shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="break-words leading-relaxed">{aiAskError}</p>
                    {aiAskQuotaExceeded && aiAskTier === 'free' && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowAiAskModal(false);
                          setModalInitialTab('payment');
                          setShowUnlockModal(true);
                        }}
                        className="px-3.5 py-1.5 bg-pink-600 hover:bg-pink-700 text-white rounded-lg text-[11px] font-black shadow-sm transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <span>সাবস্ক্রিপশন প্যাকেজ ও আনলক দেখুন</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {aiAskResult && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div className={`p-3.5 rounded-xl border text-xs font-bold leading-relaxed ${
                    aiAskResult.found
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}>
                    {aiAskResult.reply}
                  </div>

                  {aiAskResult.found && aiAskResult.matches.length > 0 && (
                    <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                      {aiAskResult.matches.map((match) => {
                        const matchedDoc = sortedAllDocs.find(d => d.id === match.id) || null;
                        if (!matchedDoc) return null;
                        const isDocUnlocked = isDocGloballyUnlocked(matchedDoc);

                        return (
                          <div
                            key={matchedDoc.id}
                            onClick={() => {
                              setShowAiAskModal(false);
                              handleDocClick(matchedDoc, isDocUnlocked);
                            }}
                            className="p-3.5 rounded-xl border border-slate-200 hover:border-indigo-400 bg-slate-50/70 hover:bg-indigo-50/40 transition-all cursor-pointer space-y-1.5 group"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-2 py-0.5 bg-white border border-slate-200 text-slate-700 text-[10px] font-black rounded-md">
                                  {matchedDoc.category}
                                </span>
                                {matchedDoc.memoNo && (
                                  <span className="px-2 py-0.5 bg-blue-50 border border-blue-100 text-blue-700 text-[10px] font-black rounded-md">
                                    স্মারক: {matchedDoc.memoNo}
                                  </span>
                                )}
                                {!isDocUnlocked && (
                                  <span className="px-2 py-0.5 bg-amber-100 border border-amber-200 text-amber-800 text-[10px] font-black rounded-md inline-flex items-center gap-1">
                                    <Lock size={10} /> লকড
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] font-black text-indigo-600 group-hover:underline shrink-0 flex items-center gap-1">
                                {isDocUnlocked ? <Eye size={12} /> : <Lock size={12} />}
                                {isDocUnlocked ? 'ওপেন করুন' : 'আনলক অপশন'}
                              </span>
                            </div>

                            <h4 className="text-sm font-black text-slate-900 group-hover:text-indigo-700 transition-colors leading-snug">
                              {matchedDoc.title}
                            </h4>

                            <p className="text-[11px] font-bold text-indigo-700 bg-indigo-50/80 px-2.5 py-1 rounded-lg border border-indigo-100">
                              মিলের কারণ: {match.reason}
                            </p>

                            <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-500 pt-0.5">
                              {matchedDoc.docDate && <span>তারিখ: {formatPremiumDate(matchedDoc.docDate)}</span>}
                              {matchedDoc.authority && <span>দপ্তর: {matchedDoc.authority}</span>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Admin Bulk ZIP Download Floating Progress Card */}
      {effectiveAdmin && bulkDownloadProgress && (
        <div className="fixed bottom-5 right-5 z-[99999] w-[340px] max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-2xl shadow-2xl p-4 space-y-3 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {bulkDownloadProgress.phase === 'done' ? (
                  <CheckCircle2 size={17} className="text-emerald-600 shrink-0" />
                ) : (
                  <Loader2 size={17} className="text-blue-600 animate-spin shrink-0" />
                )}
                <h4 className="text-xs font-black text-slate-900 truncate">
                  {bulkDownloadProgress.phase === 'zipping'
                    ? 'ZIP ফাইল তৈরি হচ্ছে...'
                    : bulkDownloadProgress.phase === 'done'
                    ? bulkDownloadProgress.isAutoWeekly
                      ? 'সাপ্তাহিক অটো-ব্যাকআপ সম্পন্ন হয়েছে'
                      : 'ZIP ডাউনলোড সম্পন্ন হয়েছে'
                    : bulkDownloadProgress.isAutoWeekly
                    ? `সাপ্তাহিক অটো-ব্যাকআপ (${bulkDownloadProgress.categoryLabel})`
                    : `ডকুমেন্ট সংগ্রহ (${bulkDownloadProgress.categoryLabel})`}
                </h4>
              </div>
              <p className="text-[11px] font-bold text-slate-500 truncate mt-1">
                {bulkDownloadProgress.currentTitle}
              </p>
            </div>

            {bulkDownloadProgress.phase === 'done' ? (
              <button
                type="button"
                onClick={() => setBulkDownloadProgress(null)}
                className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer shrink-0"
                title="বন্ধ করুন"
              >
                <X size={14} />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCancelBulkDownload}
                className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-black border border-rose-200 cursor-pointer shrink-0"
              >
                বাতিল
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  bulkDownloadProgress.phase === 'done' ? 'bg-emerald-600' : 'bg-blue-600'
                }`}
                style={{
                  width: `${
                    bulkDownloadProgress.total > 0
                      ? Math.round((bulkDownloadProgress.completed / bulkDownloadProgress.total) * 100)
                      : 0
                  }%`
                }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-black text-slate-600">
              <span>
                {toBengaliDigits(String(bulkDownloadProgress.completed))} / {toBengaliDigits(String(bulkDownloadProgress.total))}টি
              </span>
              <span className="text-emerald-700">
                সফল: {toBengaliDigits(String(bulkDownloadProgress.succeeded))}টি
                {bulkDownloadProgress.failed > 0 && (
                  <span className="text-rose-600 ml-1.5">
                    • বাদ: {toBengaliDigits(String(bulkDownloadProgress.failed))}টি
                  </span>
                )}
              </span>
            </div>
          </div>

          {bulkDownloadProgress.phase === 'done' && bulkDownloadProgress.failedTitles.length > 0 && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 max-h-24 overflow-y-auto text-[10px] font-bold text-amber-900 space-y-1">
              <p className="font-black">Archive.org-এ পাওয়া যায়নি ({toBengaliDigits(String(bulkDownloadProgress.failedTitles.length))}টি):</p>
              {bulkDownloadProgress.failedTitles.map((t, i) => (
                <p key={i} className="truncate">• {t}</p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Floating Glowing WhatsApp Contact Button */}
      {!(effectiveAdmin && bulkDownloadProgress) && !showPendingModal && (() => {
        const waDigits = (paymentNumber || DEFAULT_BKASH_NUMBER).replace(/[^0-9]/g, '');
        const cleanWaNum = waDigits.startsWith('88') ? waDigits : `88${waDigits}`;
        const waContactHref = `https://wa.me/${cleanWaNum}?text=${encodeURIComponent('আসসালামু আলাইকুম, অডিট লাইব্রেরি সম্পর্কে যোগাযোগ করতে চাই।')}`;

        return (
          <div className="fixed bottom-6 right-6 z-[9990] no-print group flex items-center">
            <span className="mr-3 px-3 py-1.5 rounded-xl bg-slate-900/95 text-white text-xs font-black shadow-xl border border-emerald-400/30 whitespace-nowrap opacity-0 translate-x-2 pointer-events-none group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-300">
              হোয়াটসঅ্যাপে যোগাযোগ করুন
            </span>

            <a
              id="whatsapp-floating-btn"
              href={waContactHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="হোয়াটসঅ্যাপে যোগাযোগ করুন"
              title="হোয়াটসঅ্যাপে যোগাযোগ করুন"
              className="relative flex items-center justify-center w-10 h-10 rounded-full bg-gradient-to-br from-[#25D366] to-[#128C7E] text-white ring-2 ring-white/90 shadow-[0_0_18px_rgba(37,211,102,0.6)] hover:shadow-[0_0_26px_rgba(37,211,102,0.88)] hover:scale-110 active:scale-95 transition-all duration-300 cursor-pointer"
            >
              {/* Soft outer ambient glow */}
              <span
                aria-hidden="true"
                className="wa-glow-ring absolute -inset-1 rounded-full bg-[#25D366]/35 blur-sm animate-pulse pointer-events-none"
              />
              <span
                aria-hidden="true"
                className="wa-glow-ring absolute inset-0 rounded-full bg-[#25D366]/35 animate-ping pointer-events-none"
                style={{ animationDuration: '2.6s' }}
              />
              <svg
                viewBox="0 0 32 32"
                fill="currentColor"
                className="relative z-10 w-5 h-5 drop-shadow-sm"
                aria-hidden="true"
              >
                <path d="M19.11 17.205c-.372 0-1.088 1.39-1.518 1.39a.63.63 0 0 1-.315-.1c-.802-.402-1.504-.817-2.163-1.447-.545-.516-1.146-1.29-1.46-1.963a.426.426 0 0 1-.073-.215c0-.33.99-.945.99-1.49 0-.143-.73-2.09-.832-2.335-.143-.372-.214-.487-.6-.487-.187 0-.36-.043-.53-.043-.302 0-.53.115-.746.315-.688.645-1.032 1.318-1.06 2.264v.114c-.015.99.472 1.977 1.017 2.78 1.23 1.82 2.506 3.41 4.554 4.34.616.287 2.035.888 2.722.888.817 0 2.15-.515 2.478-1.318.13-.33.244-.73.244-1.088 0-.058 0-.144-.03-.215-.1-.172-2.434-1.39-2.678-1.39zm-2.908 7.593c-1.747 0-3.48-.53-4.942-1.49L7.793 24.41l1.132-3.337a8.955 8.955 0 0 1-1.72-5.272c0-4.955 4.04-8.995 8.997-8.995S25.2 10.845 25.2 15.8c0 4.958-4.04 8.998-8.998 8.998zm0-19.798c-5.96 0-10.8 4.842-10.8 10.8 0 1.964.53 3.898 1.546 5.574L5 27.176l5.974-1.92a10.807 10.807 0 0 0 16.03-9.455c0-5.958-4.842-10.8-10.802-10.8z" />
              </svg>
            </a>
          </div>
        );
      })()}

      {/* Part 2: Legacy Vault Fingerprint Backfill Scanner Modal (Zero Gemini AI Calls) */}
      {effectiveAdmin && showVaultDuplicateAuditModal && renderBodyPortal(
        <div
          onClick={() => setShowVaultDuplicateAuditModal(false)}
          className="fixed inset-0 z-[100020] flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-sm cursor-pointer animate-in fade-in duration-200 font-bengali"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[90vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden cursor-default animate-in zoom-in-95 duration-200"
          >
            {/* Modal Header */}
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-indigo-600/20 border border-indigo-400/40 text-indigo-300 flex items-center justify-center shrink-0">
                  <ShieldAlert size={20} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-black text-white truncate">
                    ভল্ট ফিঙ্গারপ্রিন্ট ব্যাকফিল স্ক্যানার
                  </h3>
                  <p className="text-[11px] font-bold text-slate-300 truncate">
                    {vaultBackfillStatus.isRunning
                      ? 'মিনিমাইজ বা বন্ধ করলেও স্ক্যান পেছনে চলতে থাকবে — আপনি যেকোনো কাজ করতে পারবেন।'
                      : 'কোনো Gemini AI কোটা ছাড়াই পুরোনো নথির SHA-256 ও ভিজ্যুয়াল হ্যাশ যুক্ত করে।'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 justify-end">
                <button
                  type="button"
                  onClick={() => setShowVaultDuplicateAuditModal(false)}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black transition-colors cursor-pointer flex items-center gap-1.5"
                  title="পেছনে চালু রেখে অন্য কাজ করুন"
                >
                  <Minimize2 size={13} />
                  <span>মিনিমাইজ</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowVaultDuplicateAuditModal(false)}
                  className="p-2 bg-slate-800 hover:bg-slate-700 text-white rounded-full transition-colors cursor-pointer"
                  title="বন্ধ করুন (Esc)"
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-slate-50">
              {/* Part 2: Legacy Vault Fingerprint Backfill Scanner Card */}
              <div className="p-4 bg-white border border-indigo-200 rounded-2xl shadow-2xs space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-black text-slate-900">
                        পুরোনো ভল্ট ফিঙ্গারপ্রিন্ট ব্যাকফিল স্ক্যানার (২৫৬-বিট ভিজ্যুয়াল + SHA-256)
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-black">
                        সুরক্ষিত: {toBengaliDigits(vaultBackfillSummary.protectedCount)}/{toBengaliDigits(vaultBackfillSummary.totalRealDocs)}টি
                      </span>
                    </div>
                    {vaultBackfillStatus.isRunning ? (
                      <p
                        className="text-[11px] font-medium text-slate-600 flex items-center gap-1 min-w-0"
                        title={vaultBackfillStatus.currentTitle}
                      >
                        <span className="shrink-0">নথি পড়া ও ফিঙ্গারপ্রিন্ট তৈরি চলছে:</span>
                        <span className="truncate min-w-0">
                          &ldquo;{vaultBackfillStatus.currentTitle}&rdquo;
                        </span>
                        <span className="shrink-0 tabular-nums">
                          ({toBengaliDigits(vaultBackfillStatus.processed)}/{toBengaliDigits(vaultBackfillStatus.total)})
                        </span>
                      </p>
                    ) : (
                      <p className="text-[11px] font-medium text-slate-600">
                        {vaultBackfillSummary.pendingCount > 0
                          ? `পুরোনো ${toBengaliDigits(vaultBackfillSummary.pendingCount)}টি নথিতে ভিজ্যুয়াল/পাতা-ভিত্তিক ও ফাইল ফিঙ্গারপ্রিন্ট যোগ করা বাকি রয়েছে—স্ক্যান চালালে বহু-পৃষ্ঠার PDF-এর ভেতরের যেকোনো পাতা ও অস্পষ্ট নথির ডুপ্লিকেটও ধরা পড়বে।`
                          : 'ভল্টের সকল পাঠযোগ্য নথিতে পাতা-ভিত্তিক ভিজ্যুয়াল ও ফাইল ফিঙ্গারপ্রিন্ট যুক্ত আছে।'}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {vaultBackfillStatus.isRunning ? (
                      <button
                        type="button"
                        onClick={handleStopVaultBackfill}
                        className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5"
                      >
                        <XCircle size={13} /> বিরতি / থামান
                      </button>
                    ) : (
                      <>
                        {vaultBackfillSummary.pendingCount > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleStartVaultBackfill(false)}
                            className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 shadow-xs"
                          >
                            <Sparkles size={13} /> ব্যাকফিল স্ক্যান শুরু করুন ({toBengaliDigits(vaultBackfillSummary.pendingCount)})
                          </button>
                        )}
                        {vaultBackfillSummary.skippedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleStartVaultBackfill(true)}
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-[11px] font-bold transition-all cursor-pointer"
                          >
                            স্কিপ করা {toBengaliDigits(vaultBackfillSummary.skippedCount)}টি আবার চেষ্টা করুন
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {vaultBackfillStatus.isRunning && vaultBackfillStatus.total > 0 && (
                  <div className="space-y-1">
                    <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden border border-slate-200">
                      <div
                        className="h-full bg-indigo-600 transition-all duration-300"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round((vaultBackfillStatus.processed / Math.max(1, vaultBackfillStatus.total)) * 100)
                          )}%`
                        }}
                      />
                    </div>
                    <p className="text-[10px] font-bold text-slate-500 flex items-center justify-between">
                      <span>নতুন যুক্ত: {toBengaliDigits(vaultBackfillStatus.enrichedCount)}টি</span>
                      <span>
                        {toBengaliDigits(
                          Math.round((vaultBackfillStatus.processed / Math.max(1, vaultBackfillStatus.total)) * 100)
                        )}
                        % সম্পন্ন
                      </span>
                    </p>
                  </div>
                )}

                {!vaultBackfillStatus.isRunning && vaultBackfillStatus.message && (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-[11px] font-bold text-emerald-900">
                    {vaultBackfillStatus.message}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin Strict Confirmation Modal: Delete All Vault Documents */}
      {effectiveAdmin && showDeleteAllVaultModal && renderBodyPortal((() => {
        const realVaultCount = documents.filter(d => d && d.id && !DEMO_DOC_IDS.includes(d.id)).length;
        const isConfirmReady =
          deleteAllVaultAckChecked &&
          deleteAllVaultConfirmText.trim().toUpperCase() === 'DELETE' &&
          !isDeletingAllVault;

        return (
          <div
            onClick={() => {
              if (!isDeletingAllVault) setShowDeleteAllVaultModal(false);
            }}
            className="fixed inset-0 z-[100025] flex items-center justify-center p-3 sm:p-6 bg-slate-950/85 backdrop-blur-sm cursor-pointer animate-in fade-in duration-200 font-bengali"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border-2 border-rose-300 overflow-hidden cursor-default animate-in zoom-in-95 duration-200"
            >
              {/* Danger Header */}
              <div className="px-5 py-4 bg-gradient-to-r from-rose-700 via-red-700 to-rose-800 text-white flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 text-amber-200 flex items-center justify-center shrink-0">
                    <AlertTriangle size={22} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-black text-white leading-snug">
                      চরম সতর্কতা: ভল্টের সকল ডকুমেন্ট মুছুন
                    </h3>
                    <p className="text-[11px] font-bold text-rose-100">
                      এই কাজটি সম্পন্ন হলে আর কখনোই ফিরিয়ে আনা (Undo) যাবে না
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isDeletingAllVault}
                  onClick={() => setShowDeleteAllVaultModal(false)}
                  className="p-2 bg-white/10 hover:bg-white/20 disabled:opacity-50 text-white rounded-full transition-colors cursor-pointer shrink-0"
                  title="বন্ধ করুন"
                >
                  <X size={17} />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 space-y-4 bg-white">
                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl space-y-2 text-xs text-rose-950">
                  <p className="font-black text-rose-800 flex items-center gap-1.5">
                    <ShieldAlert size={15} className="shrink-0 text-rose-600" />
                    <span>
                      ভল্টে থাকা মোট {toBengaliDigits(realVaultCount)}টি ডকুমেন্ট স্থায়ীভাবে মুছে যাবে!
                    </span>
                  </p>
                  <ul className="list-disc pl-5 space-y-1 text-[11.5px] font-bold text-rose-900 leading-relaxed">
                    <li>ভল্ট তালিকা, LocalStorage, সার্ভার এবং Supabase ডেটাবেস থেকে সব ভল্ট ডকুমেন্ট চিরতরে মুছে যাবে।</li>
                    <li>ডুপ্লিকেট শনাক্তকরণের সকল নিয়ম (SHA-256, ভিজ্যুয়াল dHash, স্মারক ও AI চেক) ১০০% আগের মতোই সক্রিয় থাকবে।</li>
                    <li>পেন্ডিং এজেন্ট ডকুমেন্ট, হোয়াইটলিস্ট জিমেইল, সাবস্ক্রিপশন ও অন্যান্য সেটিংস সম্পূর্ণ অক্ষত থাকবে।</li>
                  </ul>
                </div>

                {/* Step 1: Mandatory Checkbox */}
                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100/70 cursor-pointer select-none transition-colors">
                  <input
                    type="checkbox"
                    checked={deleteAllVaultAckChecked}
                    disabled={isDeletingAllVault}
                    onChange={(e) => setDeleteAllVaultAckChecked(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-rose-600 rounded cursor-pointer shrink-0"
                  />
                  <span className="text-xs font-bold text-slate-800 leading-relaxed">
                    আমি সম্পূর্ণ বুঝেছি যে ভল্টের সকল {toBengaliDigits(realVaultCount)}টি ডকুমেন্ট স্থায়ীভাবে মুছে যাবে এবং পরবর্তীতে আমি নিজে নতুন করে যাচাই-বাছাই করে ডকুমেন্ট আপলোড করবো।
                  </span>
                </label>

                {/* Step 2: Mandatory Keyword Input */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-black text-slate-700">
                    নিশ্চিত করতে নিচের ঘরে ইংরেজিতে <span className="px-1.5 py-0.5 bg-rose-100 text-rose-700 rounded font-mono">DELETE</span> লিখুন:
                  </label>
                  <input
                    type="text"
                    value={deleteAllVaultConfirmText}
                    disabled={isDeletingAllVault}
                    onChange={(e) => setDeleteAllVaultConfirmText(e.target.value)}
                    placeholder="DELETE"
                    autoComplete="off"
                    className="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-200 focus:border-rose-500 bg-white text-sm font-mono font-black tracking-wider text-slate-900 outline-none transition-colors"
                  />
                </div>

                {deleteAllVaultError && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-bold text-red-700 flex items-start gap-2">
                    <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-600" />
                    <span>{deleteAllVaultError}</span>
                  </div>
                )}

                {/* Actions */}
                <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={isDeletingAllVault}
                    onClick={() => setShowDeleteAllVaultModal(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 text-xs font-black transition-colors cursor-pointer"
                  >
                    বাতিল করুন
                  </button>
                  <button
                    type="button"
                    disabled={!isConfirmReady}
                    onClick={() => void handleDeleteAllVaultDocuments()}
                    className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-black flex items-center justify-center gap-2 shadow-lg shadow-rose-600/25 disabled:shadow-none transition-all cursor-pointer"
                  >
                    {isDeletingAllVault ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        <span>সব ডকুমেন্ট স্থায়ীভাবে মুছা হচ্ছে...</span>
                      </>
                    ) : (
                      <>
                        <Trash2 size={15} />
                        <span>স্থায়ীভাবে সব মুছুন ({toBengaliDigits(realVaultCount)}টি)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })())}

    </div>
      ))}
    </>
  );
};

export default DocumentArchive;
