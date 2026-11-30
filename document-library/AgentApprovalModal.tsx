import React, { useState, useEffect, useRef } from 'react';
import { 
  X, CheckCircle2, AlertCircle, Sparkles, FileText, Upload,
  ExternalLink, Trash2, Edit2, Check, RefreshCw, Send,
  ShieldCheck, Clock, Building, Calendar, Hash, Eye, EyeOff,
  Key, Settings, MessageSquare, Smartphone, ArrowRight, Loader2, QrCode, Link2, ArrowLeft, ChevronLeft,
  ChevronDown, ChevronUp, AlertTriangle, ArrowUp, ArrowDown, Layers, Minimize2
} from 'lucide-react';
import { toBengaliDigits, formatDateBN } from '../utils/numberUtils';
import { supabase, isSupabaseConfigured, getAuthHeaders } from '../lib/supabase';
import {
  analyzeDocumentWithAI,
  analyzeDocumentWithAIWithAutoRetry,
  AiRetryCountdownStatus,
  checkGeminiStatus,
  testGeminiConnection,
  uploadToArchiveWithSmartRetry,
  checkArchiveReachability,
  checkSerialPagesWithAI,
  verifyFullVaultDuplicateClient,
  computeFileContentHash,
  computeVisualPerceptualHash,
  computeAllPdfPageVisualHashes,
  findBestVisualPageMatch,
  formatVisualPageDuplicateReason,
  extractCanonicalMemoDigits,
  buildContentSignatureText,
  computeSignatureOverlap,
  normalizeShortExactTitle,
  hasConflictingPartTags,
  normalizeMemoForDupCheck,
  normalizeDateForDupCheck,
  computeFuzzyTitleScore,
  DuplicateMatchInfo,
  ExistingDocCheckItem,
  PageSequenceCue,
  SerialPageCheckResponse
} from './aiDocumentAnalyzer';
import {
  prepareFileForUpload,
  PreparedUploadPart,
  RAW_PASSTHROUGH_LIMIT_BYTES,
  readFileAsDataUrl,
  mergeFilesToSinglePdf,
  getDocumentPageCount
} from './browserFileOptimizer';
import { UploaderPendingCelebration } from './UploaderPendingCelebration';
import {
  OfficialAiInboxTab,
  OfficialInboxItem,
  AiInboxQueueEntry,
  formatEnDayMonthYear,
  formatEnDhakaArrivalDateTime
} from './OfficialAiInboxTab';

export interface PendingDoc {
  id: string;
  title: string;
  category: string;
  archiveId: string;
  archiveUrl: string;
  docDate: string;
  memoNo: string;
  authority: string;
  description: string;
  tags?: string;
  originalFileName?: string;
  archiveDownloadUrl?: string;
  source?: string;
  senderName?: string;
  fileHash?: string;
  visualHash?: string;
  pageVisualHashes?: string[];
  pageCount?: number;
  canonicalMemoDigits?: string;
  contentSignature?: string;
  status: 'pending';
  createdAt: string;
  fileData?: string;
  uploadedBy?: string;
  uploadedByEmail?: string;
  uploadedByRole?: 'admin' | 'uploader';
  uploaderReviewedByAdmin?: boolean;
  isDuplicateChallenge?: boolean;
  duplicateChallengeReason?: string;
  matchedExistingDocId?: string;
  matchedExistingTitle?: string;
  matchedExistingMemoNo?: string;
  matchedExistingDocDate?: string;
  matchedDuplicateReason?: string;
  cloudSynced?: boolean;
}

interface AgentApprovalModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDocumentApproved: (doc: any) => void;
  pendingCount: number;
  onPendingCountChange: (count: number) => void;
  vaultDocuments?: any[];
  isUploaderMode?: boolean;
  uploaderEmail?: string;
  isMinimized?: boolean;
  isHostTabVisible?: boolean;
  onMinimize?: () => void;
  onExpand?: () => void;
  onActiveUploadChange?: (isActive: boolean) => void;
  onUploadOverlayChange?: (state: {
    visible: boolean;
    isRunning: boolean;
    doneCount: number;
    errorCount: number;
    queuedCount: number;
    totalCount: number;
    currentTitle: string;
    statusLine: string;
  } | null) => void;
}

const extractCleanId = (urlOrId: string): string => {
  if (!urlOrId) return '';
  const trimmed = urlOrId.trim();
  const match = trimmed.match(/archive\.org\/(?:details|embed|download|stream)\/([^/?#]+)/i);
  if (match && match[1]) return match[1].trim();
  return trimmed.replace(/^https?:\/\/.*archive\.org\//i, '').replace(/[^a-zA-Z0-9_\-\.]/g, '_');
};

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
    return null;
  }
};

const stripFileDataFromPendingList = (items: PendingDoc[]): PendingDoc[] =>
  items.map(({ fileData: _omit, ...rest }) => rest);

const PendingDocPreview: React.FC<{ doc: PendingDoc; sessionDataUrl?: string }> = ({ doc, sessionDataUrl }) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const rawData = sessionDataUrl || doc.fileData || '';
  const cleanId = extractCleanId(doc.archiveId || doc.archiveUrl || '');
  const isImageOriginal = Boolean(doc.originalFileName && /\.(jpg|jpeg|png|webp|gif)$/i.test(doc.originalFileName));

  useEffect(() => {
    setImgFailed(false);
    if (!rawData || !rawData.startsWith('data:') || rawData.startsWith('data:image/')) {
      setBlobUrl(null);
      return;
    }
    const url = createBlobUrlFromDataUrl(rawData);
    setBlobUrl(url);
    return () => {
      if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
    };
  }, [rawData, doc.id]);

  if (rawData && rawData.startsWith('data:image/')) {
    return <img src={rawData} alt={doc.title} className="max-h-full max-w-full object-contain mx-auto" />;
  }

  if (rawData) {
    return (
      <iframe
        src={blobUrl || rawData}
        className="w-full h-full border-0"
        title={doc.title || 'Archive Document Preview'}
      />
    );
  }

  if (cleanId && isImageOriginal && !imgFailed && doc.originalFileName) {
    return (
      <img
        src={`https://archive.org/download/${cleanId}/${encodeURIComponent(doc.originalFileName)}`}
        alt={doc.title}
        className="max-h-full max-w-full object-contain mx-auto"
        onError={() => setImgFailed(true)}
      />
    );
  }

  return (
    <iframe
      src={`https://archive.org/embed/${cleanId}`}
      className="w-full h-full border-0"
      title={doc.title || 'Archive Document Preview'}
    />
  );
};

// Strict Multi-Layer Deduplication Helper Function (SHA-256 + 256-bit Visual dHash + Canonical Memo Digits + Content Signature + Normalized Short/Fuzzy Title)
export const checkIsDuplicate = (
  candidate: {
    title?: string;
    archiveId?: string;
    archiveUrl?: string;
    memoNo?: string;
    docDate?: string;
    fileHash?: string;
    visualHash?: string;
    pageVisualHashes?: string[];
    canonicalMemoDigits?: string;
    contentSignature?: string;
  },
  vaultDocs: any[],
  pendingDocsList?: any[],
  currentId?: string,
  options?: { isSerialMode?: boolean }
): {
  isDuplicate: boolean;
  reason?: string;
  matchedDoc?: any;
  location?: 'vault' | 'pending';
  similarityPercent?: number;
  matchedPageNumber?: number;
  matchedTotalPages?: number;
  incomingPageNumber?: number;
} => {
  const cleanId = extractCleanId(candidate.archiveId || candidate.archiveUrl || '');
  const rawTitle = (candidate.title || '').trim();
  const cleanMemo = normalizeMemoForDupCheck(candidate.memoNo || '');
  const cleanCanonDigits = candidate.canonicalMemoDigits || extractCanonicalMemoDigits(candidate.memoNo || '');
  const cleanDate = normalizeDateForDupCheck(candidate.docDate || '');
  const cleanHash = String(candidate.fileHash || '').trim().toLowerCase();
  const cleanVisualHash = String(candidate.visualHash || '').trim().toLowerCase();
  const incomingPageHashes =
    Array.isArray(candidate.pageVisualHashes) && candidate.pageVisualHashes.some(h => Boolean(String(h || '').trim()))
      ? candidate.pageVisualHashes.map(h => String(h || '').trim().toLowerCase())
      : cleanVisualHash
      ? [cleanVisualHash]
      : [];
  const cleanSignature = String(candidate.contentSignature || '').trim();
  const normShortTitle = normalizeShortExactTitle(rawTitle);
  const visualThreshold = options?.isSerialMode ? 0.97 : 0.92;

  const checkCollection = (list: any[] | undefined, location: 'vault' | 'pending') => {
    if (!Array.isArray(list) || list.length === 0) return null;
    for (const doc of list) {
      if (!doc || (currentId && doc.id === currentId)) continue;

      const docArchiveId = extractCleanId(doc.archiveId || doc.archiveUrl || '');
      if (cleanId && docArchiveId && cleanId.toLowerCase() === docArchiveId.toLowerCase()) {
        return {
          isDuplicate: true,
          similarityPercent: 100,
          reason:
            location === 'pending'
              ? 'অপেক্ষমাণ তালিকায় একই Archive.org লিঙ্ক বিদ্যমান'
              : 'একই Archive.org ফাইল লিঙ্ক বা আইডি',
          matchedDoc: doc,
          location
        };
      }

      const docTitle = (doc.title || '').trim();
      if (hasConflictingPartTags(rawTitle, docTitle)) continue;

      const docHash = String(doc.fileHash || '').trim().toLowerCase();
      if (cleanHash && docHash && cleanHash === docHash) {
        return {
          isDuplicate: true,
          similarityPercent: 100,
          reason:
            location === 'pending'
              ? 'অপেক্ষমাণ তালিকায় হুবহু একই ফাইল (SHA-256) ইতিমধ্যে জমা রয়েছে'
              : 'মূল ভল্টে হুবহু একই ফাইল (SHA-256) ইতিমধ্যে সংরক্ষিত আছে',
          matchedDoc: doc,
          location
        };
      }

      if (
        incomingPageHashes.length > 0 &&
        (doc.visualHash || (Array.isArray(doc.pageVisualHashes) && doc.pageVisualHashes.some(Boolean)))
      ) {
        const vis = findBestVisualPageMatch(incomingPageHashes, doc);
        if (vis.sim >= visualThreshold) {
          const pct = Math.round(vis.sim * 100);
          const pageReason = formatVisualPageDuplicateReason({
            docTitle: doc.title || doc.memoNo || 'পূর্ববর্তী ডকুমেন্ট',
            matchedPageNumber: vis.matchedPageNumber,
            incomingTotalPages: incomingPageHashes.length,
            incomingPageNumber: vis.incomingPageNumber,
            similarityPercent: pct
          });
          return {
            isDuplicate: true,
            similarityPercent: pct,
            matchedPageNumber: vis.matchedPageNumber,
            matchedTotalPages: vis.matchedTotalPages,
            incomingPageNumber: vis.incomingPageNumber,
            reason: location === 'pending' ? `[অপেক্ষমাণ তালিকা] ${pageReason}` : pageReason,
            matchedDoc: doc,
            location
          };
        }
      }

      const docMemo = normalizeMemoForDupCheck(doc.memoNo || '');
      const docCanonDigits = doc.canonicalMemoDigits || extractCanonicalMemoDigits(doc.memoNo || '');
      const docDate = normalizeDateForDupCheck(doc.docDate || '');
      const conflictingDate = Boolean(cleanDate && docDate && cleanDate !== docDate);

      if (cleanMemo && cleanMemo.length >= 5 && docMemo && docMemo === cleanMemo) {
        return {
          isDuplicate: true,
          similarityPercent: 99,
          reason:
            location === 'pending'
              ? `অপেক্ষমাণ তালিকায় একই স্মারক নম্বর (${doc.memoNo}) বিদ্যমান`
              : `একই স্মারক নম্বর (${doc.memoNo})`,
          matchedDoc: doc,
          location
        };
      }

      if (
        !conflictingDate &&
        cleanCanonDigits &&
        cleanCanonDigits.length >= 8 &&
        docCanonDigits &&
        cleanCanonDigits === docCanonDigits
      ) {
        return {
          isDuplicate: true,
          similarityPercent: 98,
          reason:
            location === 'pending'
              ? `অপেক্ষমাণ তালিকায় একই স্মারক সংখ্যা (${doc.memoNo}) বিদ্যমান`
              : `স্মারক নম্বরের মূল সংখ্যা (${doc.memoNo}) পূর্ববর্তী নথির সাথে মিলে গেছে`,
          matchedDoc: doc,
          location
        };
      }

      const conflictingMemo = Boolean(cleanMemo && docMemo && cleanMemo.length >= 6 && docMemo.length >= 6 && cleanMemo !== docMemo);
      if (conflictingMemo || conflictingDate) continue;

      const exactShortTitleMatch = Boolean(
        normShortTitle &&
        docTitle &&
        normShortTitle === normalizeShortExactTitle(docTitle)
      );

      if (exactShortTitleMatch || (rawTitle.length >= 8 && docTitle && computeFuzzyTitleScore(rawTitle, docTitle) >= 0.9)) {
        return {
          isDuplicate: true,
          similarityPercent: exactShortTitleMatch ? 100 : 92,
          reason:
            location === 'pending'
              ? `অপেক্ষমাণ তালিকায় একই শিরোনাম ("${doc.title}") ইতিমধ্যে রয়েছে`
              : `একই শিরোনাম ("${doc.title}")`,
          matchedDoc: doc,
          location
        };
      }

      if (cleanSignature && doc.contentSignature) {
        const sigMatch = computeSignatureOverlap(cleanSignature, doc.contentSignature);
        if (sigMatch.sharedCount >= 4 && sigMatch.score >= 0.72) {
          const pct = Math.round(sigMatch.score * 100);
          return {
            isDuplicate: true,
            similarityPercent: pct,
            reason:
              location === 'pending'
                ? `অপেক্ষমাণ নথির মূল কীওয়ার্ড (${sigMatch.sharedTokens.slice(0, 3).join(', ')}) হুবহু মিলে গেছে`
                : `নথির মূল কীওয়ার্ড/সিগনেচার (${sigMatch.sharedTokens.slice(0, 3).join(', ')}) ভল্টের নথির সাথে মিলে গেছে`,
            matchedDoc: doc,
            location
          };
        }
      }
    }
    return null;
  };

  return checkCollection(vaultDocs, 'vault') || checkCollection(pendingDocsList, 'pending') || { isDuplicate: false };
};

const buildAiInboxCardSummary = (items: OfficialInboxItem[]) => {
  if (!Array.isArray(items) || items.length === 0) {
    return { latestArrivalText: '', institutionsText: '', pubDatesText: '' };
  }

  let latestTs = 0;
  let latestIso = '';
  const authorities: string[] = [];
  const seenAuth = new Set<string>();
  const datePairs: Array<{ sortKey: string; display: string }> = [];
  const seenDates = new Set<string>();

  for (const it of items) {
    if (!it) continue;
    if (it.collectedAt) {
      const ts = new Date(it.collectedAt).getTime();
      if (!Number.isNaN(ts) && ts >= latestTs) {
        latestTs = ts;
        latestIso = it.collectedAt;
      }
    }

    const fallbackAuth =
      it.sourceGroup === 'bangladesh_bank'
        ? 'বাংলাদেশ ব্যাংক'
        : it.sourceGroup === 'bjmc'
        ? 'বিজেএমসি'
        : 'সরকারি পোর্টাল';
    const rawAuth = String(it.authority || fallbackAuth).trim();
    if (rawAuth && !seenAuth.has(rawAuth)) {
      seenAuth.add(rawAuth);
      authorities.push(rawAuth);
    }

    const formattedDocDate = formatEnDayMonthYear(it.docDate);
    if (formattedDocDate && !seenDates.has(formattedDocDate)) {
      seenDates.add(formattedDocDate);
      const dmy = formattedDocDate.match(/^(\d{2})-(\d{2})-(\d{4})$/);
      const sortKey = dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : formattedDocDate;
      datePairs.push({ sortKey, display: formattedDocDate });
    }
  }

  datePairs.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  const institutionsText =
    authorities.length === 0
      ? 'সরকারি পোর্টাল'
      : authorities.length === 1
      ? authorities[0]
      : authorities.length === 2
      ? `${authorities[0]} ও ${authorities[1]}`
      : `${authorities[0]}, ${authorities[1]} ও আরও ${toBengaliDigits(authorities.length - 2)}টি প্রতিষ্ঠান`;

  const pubDatesText =
    datePairs.length === 0
      ? ''
      : datePairs.length === 1
      ? datePairs[0].display
      : datePairs.length === 2
      ? `${datePairs[0].display} ও ${datePairs[1].display}`
      : `${datePairs[0].display} থেকে ${datePairs[datePairs.length - 1].display}`;

  return {
    latestArrivalText: formatEnDhakaArrivalDateTime(latestIso || items[0]?.collectedAt),
    institutionsText,
    pubDatesText
  };
};

export const AgentApprovalModal: React.FC<AgentApprovalModalProps> = ({
  isOpen,
  onClose,
  onDocumentApproved,
  pendingCount,
  onPendingCountChange,
  vaultDocuments = [],
  isUploaderMode = false,
  uploaderEmail = '',
  isMinimized = false,
  isHostTabVisible = true,
  onMinimize,
  onExpand,
  onActiveUploadChange,
  onUploadOverlayChange
}) => {
  const cleanUploaderEmail = (uploaderEmail || '').trim().toLowerCase();
  const [activeTab, setActiveTab] = useState<'pending' | 'fast_ingest' | 'ai_inbox' | 'archive_guide'>('fast_ingest');
  const [pendingDocs, setPendingDocs] = useState<PendingDoc[]>([]);
  const [aiInboxItems, setAiInboxItems] = useState<OfficialInboxItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);

  // Edit & Inline Delete Confirm State
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<PendingDoc>>({});
  const [confirmDeleteDocId, setConfirmDeleteDocId] = useState<string | null>(null);
  const [pendingSyncNotice, setPendingSyncNotice] = useState<string | null>(null);

  // Fast Ingest Form State
  const [ingestForm, setIngestForm] = useState({
    title: '',
    category: 'সার্কুলার',
    archiveIdOrLink: '',
    authority: 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
    memoNo: '',
    docDate: '',
    description: '',
    source: 'WhatsApp / Messenger'
  });
  const [isSubmittingIngest, setIsSubmittingIngest] = useState(false);
  const [ingestSuccess, setIngestSuccess] = useState<string | null>(null);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [uploaderCelebration, setUploaderCelebration] = useState<{ key: number; docTitle: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const ingestFormRef = useRef<HTMLFormElement>(null);
  const [selectedFileMeta, setSelectedFileMeta] = useState<{ name: string; size: string; type: string } | null>(null);
  const [rawSelectedFile, setRawSelectedFile] = useState<File | null>(null);
  const [isAnalyzingAI, setIsAnalyzingAI] = useState(false);
  const [aiRetryNotice, setAiRetryNotice] = useState<AiRetryCountdownStatus | null>(null);
  const [aiSuccessMessage, setAiSuccessMessage] = useState<string | null>(null);
  const [aiWarningMessage, setAiWarningMessage] = useState<string | null>(null);
  const [aiConnectionStatus, setAiConnectionStatus] = useState<{ active: boolean; model: string } | null>(null);
  const [isTestingAi, setIsTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [sessionPreviewMap, setSessionPreviewMap] = useState<Record<string, string>>({});
  const [isDirectServerSending, setIsDirectServerSending] = useState(false);
  const [directServerNotice, setDirectServerNotice] = useState<string | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const aiRetrySkipRef = useRef<(() => void) | null>(null);
  const cachedFileDataUrlRef = useRef<string>('');
  const cachedFileHashRef = useRef<string>('');
  const cachedVisualHashRef = useRef<string>('');
  const cachedPageVisualHashesRef = useRef<string[]>([]);
  const cachedPageCountRef = useRef<number | undefined>(undefined);
  const cachedContentSignatureRef = useRef<string>('');
  const pendingDocsRef = useRef<PendingDoc[]>([]);
  const [aiDuplicateMatch, setAiDuplicateMatch] = useState<DuplicateMatchInfo | null>(null);
  const [ignoreSingleDuplicate, setIgnoreSingleDuplicate] = useState(false);
  const [singleDuplicateChallengeReason, setSingleDuplicateChallengeReason] = useState('');
  const [batchChallengeReasons, setBatchChallengeReasons] = useState<Record<string, string>>({});
  const [isReplacingVaultFromSingle, setIsReplacingVaultFromSingle] = useState(false);
  const [duplicateComparisonPair, setDuplicateComparisonPair] = useState<{
    previousDoc: any;
    previousFileUrl?: string;
    previousIsImage?: boolean;
    currentTitle: string;
    currentOriginalTitle?: string;
    currentCategory?: string;
    currentMemoNo?: string;
    currentDocDate?: string;
    currentFileUrl: string;
    currentArchiveId?: string;
    currentDirectImgUrl?: string;
    currentBadgeLabel?: string;
    modalSubtitle?: string;
    currentMimeType: string;
    currentFileName: string;
    reason: string;
    allowLeftSwitch?: boolean;
  } | null>(null);
  const [inboxCompareOverrideDoc, setInboxCompareOverrideDoc] = useState<any | null>(null);
  const [showComparisonDetails, setShowComparisonDetails] = useState(false);
  const [comparisonPrevImgError, setComparisonPrevImgError] = useState(false);
  const [comparisonCurrImgError, setComparisonCurrImgError] = useState(false);

  // Multi-file Batch Upload Queue State
  type BatchItemStatus = 'queued' | 'uploading' | 'done' | 'duplicate' | 'error';
  type BatchUploadMode = 'independent' | 'merged_pdf' | 'serial';
  interface BatchQueueItem {
    localId: string;
    file: File;
    sizeLabel: string;
    status: BatchItemStatus;
    statusText?: string;
    title?: string;
    archiveId?: string;
    error?: string;
    duplicateInfo?: DuplicateMatchInfo;
    preparedParts?: PreparedUploadPart[];
    completedPartIndices?: number[];
    uploadMode?: BatchUploadMode;
    serialPosition?: number;
    serialTotal?: number;
    lockedCreatedAt?: string;
    fileHash?: string;
    visualHash?: string;
    pageVisualHashes?: string[];
    pageCount?: number;
    canonicalMemoDigits?: string;
    contentSignature?: string;
    pageCue?: PageSequenceCue | null;
    extractedData?: {
      title?: string;
      category?: string;
      authority?: string;
      memoNo?: string;
      docDate?: string;
      description?: string;
      contentSignature?: string;
    };
  }
  const [batchItems, setBatchItems] = useState<BatchQueueItem[]>([]);
  const batchItemsRef = useRef<BatchQueueItem[]>([]);
  const isBatchRunningRef = useRef<boolean>(false);
  const [batchUploadMode, setBatchUploadMode] = useState<BatchUploadMode | null>(null);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [isMergingSinglePdf, setIsMergingSinglePdf] = useState(false);
  const [singlePdfMergeStatus, setSinglePdfMergeStatus] = useState<string | null>(null);
  const [batchPreScanProgress, setBatchPreScanProgress] = useState<{ scanned: number; total: number; dupCount: number } | null>(null);
  const [replacingBatchItemId, setReplacingBatchItemId] = useState<string | null>(null);
  const batchPreScanAbortRef = useRef<boolean>(false);

  // Staging (Draft) Queue State while an active upload is already running
  const [stagedBatchItems, setStagedBatchItems] = useState<BatchQueueItem[]>([]);
  const stagedBatchItemsRef = useRef<BatchQueueItem[]>([]);
  const [isMergingStagedPdf, setIsMergingStagedPdf] = useState(false);
  const [stagedPdfMergeStatus, setStagedPdfMergeStatus] = useState<string | null>(null);
  const [stagedPreScanProgress, setStagedPreScanProgress] = useState<{ scanned: number; total: number; dupCount: number } | null>(null);
  const stagedPreScanAbortRef = useRef<boolean>(false);
  const stagedPanelRef = useRef<HTMLDivElement>(null);

  const [isCheckingSerialPages, setIsCheckingSerialPages] = useState(false);
  const [serialCheckResult, setSerialCheckResult] = useState<SerialPageCheckResponse | null>(null);
  const [isWakeLockActive, setIsWakeLockActive] = useState(false);
  const [batchLotStatus, setBatchLotStatus] = useState<{
    currentLot: number;
    totalLots: number;
    cooldownRemainingSec: number;
    lotRangeLabel: string;
    customStatusMessage?: string;
  } | null>(null);
  const batchAbortRef = useRef<boolean>(false);
  const batchPanelRef = useRef<HTMLDivElement>(null);
  const hubContainerRef = useRef<HTMLDivElement>(null);
  const prevActiveTabRef = useRef<'pending' | 'fast_ingest' | 'ai_inbox' | 'archive_guide'>(activeTab);

  // Persistent Background Official AI Inbox Approval Queue
  const [aiInboxQueue, setAiInboxQueue] = useState<AiInboxQueueEntry[]>([]);
  const aiInboxQueueRef = useRef<AiInboxQueueEntry[]>([]);
  const [isAiInboxQueueRunning, setIsAiInboxQueueRunning] = useState(false);
  const isAiInboxRunningRef = useRef<boolean>(false);
  const aiInboxAbortRef = useRef<boolean>(false);
  const [aiInboxQueueBanner, setAiInboxQueueBanner] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const vaultDocumentsRef = useRef<any[]>(vaultDocuments);
  const aiInboxItemsRef = useRef<OfficialInboxItem[]>(aiInboxItems);
  const aiInboxPreparedCacheRef = useRef<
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

  const updateAiInboxQueue = (
    updater: (prev: AiInboxQueueEntry[]) => AiInboxQueueEntry[]
  ) => {
    const next = updater(aiInboxQueueRef.current);
    aiInboxQueueRef.current = next;
    setAiInboxQueue(next);
  };

  useEffect(() => {
    vaultDocumentsRef.current = vaultDocuments;
  }, [vaultDocuments]);

  useEffect(() => {
    aiInboxItemsRef.current = aiInboxItems;
  }, [aiInboxItems]);

  useEffect(() => {
    batchItemsRef.current = batchItems;
  }, [batchItems]);

  useEffect(() => {
    stagedBatchItemsRef.current = stagedBatchItems;
  }, [stagedBatchItems]);

  useEffect(() => {
    const current = batchItemsRef.current;
    if (current.length === 0 || !Array.isArray(vaultDocuments) || vaultDocuments.length === 0) return;
    const approvedArchiveIds = new Set(
      vaultDocuments
        .map((v: any) => (v?.archiveId ? String(v.archiveId).trim() : ''))
        .filter(Boolean)
    );
    if (approvedArchiveIds.size === 0) return;
    const hasApprovedDoneItem = current.some(
      it => it.status === 'done' && it.archiveId && approvedArchiveIds.has(String(it.archiveId).trim())
    );
    if (!hasApprovedDoneItem) return;
    const next = current.filter(
      it => !(it.status === 'done' && it.archiveId && approvedArchiveIds.has(String(it.archiveId).trim()))
    );
    batchItemsRef.current = next;
    setBatchItems(next);
    setBatchPreScanProgress(prev =>
      prev ? { ...prev, total: next.length, dupCount: next.filter(it => it.status === 'duplicate').length } : null
    );
    if (next.length === 0) {
      batchPreScanAbortRef.current = true;
      setBatchPreScanProgress(null);
      setBatchUploadMode(null);
      setSerialCheckResult(null);
      setIsCheckingSerialPages(false);
    }
  }, [vaultDocuments]);

  const hasActiveSingleWork =
    isAnalyzingAI || isDirectServerSending || isSubmittingIngest || isReplacingVaultFromSingle;
  const hasActiveAiInboxWork =
    isAiInboxQueueRunning ||
    aiInboxQueue.some((q) => q.status === 'queued' || q.status === 'processing');
  const hasAiInboxSessionContext = aiInboxQueue.length > 0;
  const hasActiveBackgroundWork =
    isBatchRunning ||
    isMergingSinglePdf ||
    isMergingStagedPdf ||
    hasActiveSingleWork ||
    hasActiveAiInboxWork;
  const hasSingleSessionContext = Boolean(
    rawSelectedFile ||
      ingestSuccess ||
      ingestError ||
      aiSuccessMessage ||
      aiWarningMessage ||
      aiDuplicateMatch ||
      directServerNotice
  );
  const isIngestSubmitDisabled = Boolean(
    isSubmittingIngest ||
      isAnalyzingAI ||
      isDirectServerSending ||
      isReplacingVaultFromSingle ||
      isBatchRunning ||
      isMergingSinglePdf ||
      isMergingStagedPdf ||
      isCheckingSerialPages ||
      batchPreScanProgress ||
      stagedPreScanProgress ||
      replacingBatchItemId
  );
  const [wasHiddenWhileActive, setWasHiddenWhileActive] = useState(false);
  const wasMinimizedRef = useRef(isMinimized);
  const preserveStatusOnNextOpenRef = useRef(false);
  const openedPendingExplicitlyRef = useRef(false);
  const postSubmitTabTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    onActiveUploadChange?.(hasActiveBackgroundWork);
  }, [hasActiveBackgroundWork, onActiveUploadChange]);

  useEffect(() => {
    return () => {
      onActiveUploadChange?.(false);
    };
  }, [onActiveUploadChange]);

  useEffect(() => {
    const isCurrentlyHidden = isMinimized || !isHostTabVisible;
    if (isCurrentlyHidden && hasActiveBackgroundWork) {
      setWasHiddenWhileActive(true);
    } else if (!isCurrentlyHidden && !hasActiveBackgroundWork) {
      setWasHiddenWhileActive(false);
    }
  }, [isMinimized, isHostTabVisible, hasActiveBackgroundWork]);

  useEffect(() => {
    if (
      batchItems.length === 0 &&
      !hasSingleSessionContext &&
      !hasAiInboxSessionContext &&
      !hasActiveBackgroundWork
    ) {
      setWasHiddenWhileActive(false);
    }
  }, [batchItems.length, hasSingleSessionContext, hasAiInboxSessionContext, hasActiveBackgroundWork]);

  useEffect(() => {
    const isHiddenNow = isMinimized || !isHostTabVisible;
    const shouldShowDockedBar =
      isHiddenNow &&
      (hasActiveBackgroundWork ||
        ((batchItems.length > 0 || hasSingleSessionContext || hasAiInboxSessionContext) &&
          (isMinimized || wasHiddenWhileActive)));

    if (!shouldShowDockedBar) {
      onUploadOverlayChange?.(null);
      return;
    }

    if (
      batchItems.length === 0 &&
      !hasActiveSingleWork &&
      !hasSingleSessionContext &&
      (hasActiveAiInboxWork || hasAiInboxSessionContext)
    ) {
      const doneCount = aiInboxQueue.filter((q) => q.status === 'done').length;
      const dupCount = aiInboxQueue.filter((q) => q.status === 'duplicate').length;
      const realErrorCount = aiInboxQueue.filter((q) => q.status === 'error').length;
      const queuedCount = aiInboxQueue.filter((q) => q.status === 'queued').length;
      const totalCount = aiInboxQueue.length;
      const activeEntry =
        aiInboxQueue.find((q) => q.status === 'processing') ||
        aiInboxQueue.find((q) => q.status === 'queued');
      const errorCount =
        realErrorCount + (!hasActiveAiInboxWork && doneCount === 0 && dupCount > 0 ? dupCount : 0);

      let currentTitle = 'এআই সরকারি ইনবক্স';
      let statusLine = '';
      if (hasActiveAiInboxWork) {
        currentTitle = activeEntry?.item?.title || 'সরকারি সার্কুলার';
        statusLine = activeEntry?.stepText || 'Archive.org-এ অনুমোদন ও প্রকাশ চলছে...';
      } else if (doneCount > 0 && realErrorCount === 0 && queuedCount === 0) {
        currentTitle =
          dupCount > 0
            ? `${toBengaliDigits(doneCount)}টি ভল্টে প্রকাশিত (${toBengaliDigits(dupCount)}টি ডুপ্লিকেট স্কিপ)`
            : `${toBengaliDigits(doneCount)}টি সরকারি নথি মূল ভল্টে প্রকাশিত হয়েছে।`;
        statusLine = 'এআই ইনবক্স';
      } else if (dupCount > 0 && realErrorCount === 0) {
        currentTitle = `${toBengaliDigits(dupCount)}টি ডুপ্লিকেট শনাক্ত হওয়ায় স্কিপ করা হয়েছে`;
        statusLine = 'ইনবক্সে সতর্কতা দেখুন';
      } else {
        currentTitle = `${toBengaliDigits(realErrorCount)}টি নথি আপলোড সম্পন্ন হয়নি`;
        statusLine = aiInboxQueue.find((q) => q.status === 'error')?.error || 'পুনরায় চেষ্টা করুন';
      }

      onUploadOverlayChange?.({
        visible: true,
        isRunning: hasActiveAiInboxWork,
        doneCount,
        errorCount,
        queuedCount,
        totalCount,
        currentTitle,
        statusLine
      });
      return;
    }

    if (batchItems.length === 0 && (hasActiveSingleWork || hasSingleSessionContext)) {
      const singleTitle =
        ingestForm.title.trim() ||
        selectedFileMeta?.name ||
        rawSelectedFile?.name ||
        'একক ডকুমেন্ট';

      let doneCount = 0;
      let errorCount = 0;
      let queuedCount = 0;
      let statusLine = '';

      if (hasActiveSingleWork) {
        queuedCount = 1;
        if (isDirectServerSending) {
          statusLine = directServerNotice || 'সরাসরি সার্ভারে পাঠানো হচ্ছে...';
        } else if (isSubmittingIngest) {
          statusLine = rawSelectedFile
            ? 'Archive.org-এ আপলোড ও অপেক্ষমাণ তালিকায় জমা হচ্ছে...'
            : 'অপেক্ষমাণ তালিকায় জমা হচ্ছে...';
        } else if (isReplacingVaultFromSingle) {
          statusLine = 'পূর্বের ভল্ট নথি আপডেট হচ্ছে...';
        } else if (isAnalyzingAI) {
          if (aiRetryNotice) {
            statusLine = `জেমিনি উচ্চ চাপ — ${toBengaliDigits(aiRetryNotice.remainingSec)} সেকেন্ড পর স্বয়ংক্রিয় পুনঃচেষ্টা (${toBengaliDigits(aiRetryNotice.attempt)}/${toBengaliDigits(aiRetryNotice.maxAttempts)})`;
          } else {
            statusLine = directServerNotice || 'এআই ডকুমেন্টটি পড়ছে ও পূর্ববর্তী নথির সাথে মিল যাচাই করছে...';
          }
        }
      } else if (ingestSuccess && !ingestError) {
        doneCount = 1;
        statusLine = ingestSuccess;
      } else if (ingestError || aiDuplicateMatch || aiWarningMessage) {
        errorCount = 1;
        statusLine = aiDuplicateMatch
          ? `ডুপ্লিকেট শনাক্ত (“${aiDuplicateMatch.matchedTitle}”) — সিদ্ধান্ত প্রয়োজন`
          : ingestError || aiWarningMessage || 'প্রক্রিয়া সম্পন্ন হয়নি';
      } else {
        queuedCount = 1;
        statusLine = aiSuccessMessage
          ? 'এআই তথ্য পূরণ করেছে — ‘বড় করুন’ ক্লিক করে জমা দিন'
          : 'জমা দেওয়ার অপেক্ষায় রয়েছে';
      }

      onUploadOverlayChange?.({
        visible: true,
        isRunning: hasActiveBackgroundWork,
        doneCount,
        errorCount,
        queuedCount,
        totalCount: 1,
        currentTitle: singleTitle,
        statusLine
      });
      return;
    }

    const doneCount = batchItems.filter(i => i.status === 'done').length;
    const errorCount = batchItems.filter(i => i.status === 'error').length;
    const queuedCount = batchItems.filter(i => i.status === 'queued').length;
    const totalCount = batchItems.length;
    const activeItem =
      batchItems.find(i => i.status === 'uploading') || batchItems.find(i => i.status === 'queued');
    const statusLine =
      (isMergingStagedPdf && stagedPdfMergeStatus) ||
      (isMergingSinglePdf && singlePdfMergeStatus) ||
      batchLotStatus?.customStatusMessage ||
      activeItem?.statusText ||
      (hasActiveBackgroundWork ? 'Archive.org-এ আপলোড চলছে...' : '');
    const currentTitle = hasActiveBackgroundWork
      ? activeItem
        ? activeItem.title || activeItem.file.name
        : 'ফাইল প্রস্তুত হচ্ছে...'
      : doneCount > 0 && errorCount === 0 && queuedCount === 0
      ? 'নথিগুলো অপেক্ষমাণ তালিকায় জমা হয়েছে।'
      : errorCount > 0
      ? `${toBengaliDigits(errorCount)}টি ফাইল পুনরায় চেষ্টা প্রয়োজন`
      : `${toBengaliDigits(queuedCount)}টি ফাইল অপেক্ষায় রয়েছে`;

    onUploadOverlayChange?.({
      visible: true,
      isRunning: hasActiveBackgroundWork,
      doneCount,
      errorCount,
      queuedCount,
      totalCount,
      currentTitle,
      statusLine: statusLine || ''
    });
  }, [
    isMinimized,
    isHostTabVisible,
    hasActiveBackgroundWork,
    hasActiveSingleWork,
    hasSingleSessionContext,
    hasActiveAiInboxWork,
    hasAiInboxSessionContext,
    aiInboxQueue,
    wasHiddenWhileActive,
    batchItems,
    isMergingStagedPdf,
    stagedPdfMergeStatus,
    isMergingSinglePdf,
    singlePdfMergeStatus,
    batchLotStatus,
    ingestForm.title,
    selectedFileMeta?.name,
    rawSelectedFile,
    isAnalyzingAI,
    aiRetryNotice,
    isDirectServerSending,
    directServerNotice,
    isSubmittingIngest,
    isReplacingVaultFromSingle,
    ingestSuccess,
    ingestError,
    aiDuplicateMatch,
    aiWarningMessage,
    aiSuccessMessage,
    onUploadOverlayChange
  ]);

  useEffect(() => {
    return () => {
      onUploadOverlayChange?.(null);
      if (aiAbortRef.current) {
        aiAbortRef.current.abort();
        aiAbortRef.current = null;
      }
      aiRetrySkipRef.current = null;
    };
  }, [onUploadOverlayChange]);

  useEffect(() => {
    const handleStop = () => {
      batchAbortRef.current = true;
      aiInboxAbortRef.current = true;
      updateAiInboxQueue((prev) => prev.filter((q) => q.status !== 'queued'));
      if (aiAbortRef.current) {
        aiAbortRef.current.abort();
        aiAbortRef.current = null;
        aiRetrySkipRef.current = null;
        setIsAnalyzingAI(false);
        setAiRetryNotice(null);
        setAiWarningMessage('⏹️ এআই বিশ্লেষণ ব্যবহারকারী কর্তৃক থামানো হয়েছে।');
      }
    };
    const handleExpand = () => {
      openedPendingExplicitlyRef.current = false;
      preserveStatusOnNextOpenRef.current = true;
      setWasHiddenWhileActive(false);
      const hasOnlyInboxSession =
        batchItemsRef.current.length === 0 &&
        stagedBatchItemsRef.current.length === 0 &&
        (isAiInboxRunningRef.current || aiInboxQueueRef.current.length > 0);
      setActiveTab(hasOnlyInboxSession ? 'ai_inbox' : 'fast_ingest');
      onExpand?.();
      if (!hasOnlyInboxSession && batchItemsRef.current.length > 0) {
        setTimeout(() => {
          batchPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      }
    };
    const handleOpenPending = () => {
      openedPendingExplicitlyRef.current = true;
      preserveStatusOnNextOpenRef.current = true;
      setActiveTab('pending');
      setWasHiddenWhileActive(false);
      onExpand?.();
    };
    const handleDismiss = () => {
      setWasHiddenWhileActive(false);
      if (!isAiInboxRunningRef.current) {
        updateAiInboxQueue((prev) => prev.filter((q) => q.status === 'processing' || q.status === 'queued'));
      }
      onClose();
    };
    window.addEventListener('agent-upload-stop', handleStop);
    window.addEventListener('agent-upload-expand', handleExpand);
    window.addEventListener('agent-upload-open-pending', handleOpenPending);
    window.addEventListener('agent-upload-dismiss', handleDismiss);
    return () => {
      window.removeEventListener('agent-upload-stop', handleStop);
      window.removeEventListener('agent-upload-expand', handleExpand);
      window.removeEventListener('agent-upload-open-pending', handleOpenPending);
      window.removeEventListener('agent-upload-dismiss', handleDismiss);
      if (postSubmitTabTimerRef.current) {
        clearTimeout(postSubmitTabTimerRef.current);
        postSubmitTabTimerRef.current = null;
      }
    };
  }, [onExpand, onClose]);

  const runSerialMissingPageCheck = async (itemsSnapshot: BatchQueueItem[]) => {
    const serialItems = itemsSnapshot.filter(it => it.uploadMode === 'serial');
    const hasUploaded = serialItems.some(it => it.status === 'done');
    if (serialItems.length === 0 || !hasUploaded) return;

    setIsCheckingSerialPages(true);
    setSerialCheckResult(null);
    try {
      const payload = serialItems.map((it, idx) => ({
        serialPosition: it.serialPosition || idx + 1,
        fileName: it.file.name,
        title: it.title || it.extractedData?.title || it.file.name,
        status: it.status,
        pageCue: it.pageCue || null
      }));
      const result = await checkSerialPagesWithAI(payload);
      setSerialCheckResult(result);
    } catch (err: any) {
      setSerialCheckResult({
        success: false,
        error: err?.message || 'পেজ ধারাবাহিকতা যাচাই করা যায়নি।'
      });
    } finally {
      setIsCheckingSerialPages(false);
    }
  };

  const buildExistingDocsPayload = (): ExistingDocCheckItem[] => {
    let vaultList: any[] = [];
    if (Array.isArray(vaultDocuments) && vaultDocuments.length > 0) {
      vaultList = vaultDocuments;
    } else {
      try {
        vaultList = JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]');
      } catch (e) {}
    }
    const merged: ExistingDocCheckItem[] = [];
    const seenIds = new Set<string>();
    const pushItem = (d: any, location: 'vault' | 'pending') => {
      const hasPages = Array.isArray(d?.pageVisualHashes) && d.pageVisualHashes.some(Boolean);
      if (!d || (!d.title && !d.memoNo && !d.fileHash && !d.visualHash && !hasPages)) return;
      const key = String(d.id || d.archiveId || `${location}_${d.title}_${d.memoNo}`);
      if (seenIds.has(key)) return;
      seenIds.add(key);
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
        ...(hasPages ? { pageVisualHashes: d.pageVisualHashes } : {}),
        canonicalMemoDigits: d.canonicalMemoDigits || extractCanonicalMemoDigits(d.memoNo || ''),
        contentSignature: d.contentSignature,
        location
      });
    };
    vaultList.forEach(d => pushItem(d, 'vault'));
    pendingDocsRef.current.forEach(d => pushItem(d, 'pending'));
    return merged;
  };

  useEffect(() => {
    pendingDocsRef.current = pendingDocs;
  }, [pendingDocs]);

  useEffect(() => {
    setComparisonPrevImgError(false);
    setComparisonCurrImgError(false);
    setShowComparisonDetails(false);
    setInboxCompareOverrideDoc(null);
    if (!duplicateComparisonPair) return;

    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setDuplicateComparisonPair(null);
      }
    };
    window.addEventListener('keydown', handleEsc, true);
    const currentBlobUrl = duplicateComparisonPair.currentFileUrl;
    const prevBlobUrl = duplicateComparisonPair.previousFileUrl;
    return () => {
      window.removeEventListener('keydown', handleEsc, true);
      if (currentBlobUrl && currentBlobUrl.startsWith('blob:')) {
        URL.revokeObjectURL(currentBlobUrl);
      }
      if (prevBlobUrl && prevBlobUrl.startsWith('blob:')) {
        URL.revokeObjectURL(prevBlobUrl);
      }
    };
  }, [duplicateComparisonPair]);

  const resolveMatchedExistingDoc = (dup?: DuplicateMatchInfo | null) => {
    if (!dup) return null;
    let vaultList: any[] = [];
    if (Array.isArray(vaultDocuments) && vaultDocuments.length > 0) {
      vaultList = vaultDocuments;
    } else {
      try {
        vaultList = JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]');
      } catch (e) {}
    }
    const allDocs = [...vaultList, ...pendingDocsRef.current];
    const targetTitle = String(dup.matchedTitle || '').trim().toLowerCase();
    const found =
      allDocs.find(d => d && dup.matchedId && d.id === dup.matchedId) ||
      allDocs.find(d => d && targetTitle && String(d.title || '').trim().toLowerCase() === targetTitle);

    return (
      found || {
        id: dup.matchedId || '__matched_prev__',
        title: dup.matchedTitle,
        memoNo: dup.matchedMemoNo,
        docDate: dup.matchedDocDate,
        category: 'সার্কুলার',
        location: dup.location || 'vault'
      }
    );
  };

  const openBatchDuplicateComparison = (item: BatchQueueItem) => {
    if (!item?.duplicateInfo) return;
    let prevDoc = resolveMatchedExistingDoc(item.duplicateInfo);
    let previousFileUrl = '';
    let previousIsImage = false;
    let modalSubtitle: string | undefined = undefined;

    if (item.duplicateInfo.matchSource === 'batch_intra' && item.duplicateInfo.matchedId) {
      const matchedBatchItem = (batchItemsRef.current.length > 0 ? batchItemsRef.current : batchItems).find(
        b => b.localId === item.duplicateInfo?.matchedId
      );
      if (matchedBatchItem?.file) {
        previousFileUrl = URL.createObjectURL(matchedBatchItem.file);
        previousIsImage = Boolean(
          matchedBatchItem.file.type?.startsWith('image/') ||
            /\.(jpg|jpeg|png|webp|gif)$/i.test(matchedBatchItem.file.name || '')
        );
        prevDoc = {
          id: matchedBatchItem.localId,
          title: matchedBatchItem.title || matchedBatchItem.file.name,
          category: 'সার্কুলার (একই ব্যাচ)',
          originalFileName: matchedBatchItem.file.name,
          location: 'pending'
        };
        modalSubtitle = '(বামে: ব্যাচের আগের ফাইল · ডানে: বর্তমান ডুপ্লিকেট ফাইল)';
      }
    }

    let currentUrl = '';
    if (item.file) {
      currentUrl = URL.createObjectURL(item.file);
    } else if (item.preparedParts?.[0]?.dataUrl) {
      const dUrl = item.preparedParts[0].dataUrl;
      currentUrl = dUrl.startsWith('data:image/') ? dUrl : createBlobUrlFromDataUrl(dUrl) || dUrl;
    }
    const extMime =
      item.file?.type ||
      (item.file?.name?.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');

    setDuplicateComparisonPair({
      previousDoc: prevDoc,
      previousFileUrl: previousFileUrl || undefined,
      previousIsImage,
      modalSubtitle,
      currentTitle: item.extractedData?.title || item.title || item.file?.name || 'নতুন ডকুমেন্ট',
      currentOriginalTitle: item.file?.name,
      currentCategory: item.extractedData?.category || 'সার্কুলার',
      currentMemoNo: item.extractedData?.memoNo || '',
      currentDocDate: item.extractedData?.docDate || '',
      currentFileUrl: currentUrl,
      currentMimeType: extMime,
      currentFileName: item.file?.name || 'document',
      reason: item.duplicateInfo.reason || 'পূর্ববর্তী নথির সাথে মিল পাওয়া গেছে।'
    });
  };

  const openSingleDuplicateComparison = () => {
    if (!aiDuplicateMatch) return;
    const prevDoc = resolveMatchedExistingDoc(aiDuplicateMatch);
    let currentUrl = '';
    if (rawSelectedFile) {
      currentUrl = URL.createObjectURL(rawSelectedFile);
    } else if (cachedFileDataUrlRef.current) {
      const dUrl = cachedFileDataUrlRef.current;
      currentUrl = dUrl.startsWith('data:image/') ? dUrl : createBlobUrlFromDataUrl(dUrl) || dUrl;
    }
    const currentArchiveId = extractCleanId(ingestForm.archiveIdOrLink || '');
    const extMime =
      rawSelectedFile?.type ||
      (rawSelectedFile?.name?.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');

    setDuplicateComparisonPair({
      previousDoc: prevDoc,
      currentTitle: ingestForm.title.trim() || rawSelectedFile?.name || 'নতুন ডকুমেন্ট',
      currentOriginalTitle: rawSelectedFile?.name,
      currentCategory: ingestForm.category || 'সার্কুলার',
      currentMemoNo: ingestForm.memoNo.trim(),
      currentDocDate: ingestForm.docDate || '',
      currentFileUrl: currentUrl,
      currentArchiveId,
      currentMimeType: extMime,
      currentFileName: rawSelectedFile?.name || ingestForm.title || 'document',
      reason: aiDuplicateMatch.reason || 'পূর্ববর্তী নথির সাথে মিল পাওয়া গেছে।'
    });
  };

  const openPendingQueueComparison = (
    doc: PendingDoc,
    dupCheck: { isDuplicate: boolean; reason?: string; matchedDoc?: any; location?: 'vault' | 'pending' }
  ) => {
    const matched = dupCheck.matchedDoc;
    const prevDoc = matched
      ? { ...matched, location: dupCheck.location || matched.location || 'vault' }
      : {
          id: '__matched_prev__',
          title: 'পূর্ববর্তী নথি',
          category: 'সার্কুলার',
          location: dupCheck.location || 'vault'
        };

    const rawData = sessionPreviewMap[doc.id] || doc.fileData || '';
    let currentFileUrl = '';
    if (rawData) {
      currentFileUrl = rawData.startsWith('data:image/')
        ? rawData
        : createBlobUrlFromDataUrl(rawData) || rawData;
    }

    const currCleanId = extractCleanId(doc.archiveId || doc.archiveUrl || '');
    const currIsImg = Boolean(doc.originalFileName && /\.(jpg|jpeg|png|webp|gif)$/i.test(doc.originalFileName));
    const currentDirectImgUrl =
      currCleanId && currIsImg
        ? doc.archiveDownloadUrl ||
          (doc.originalFileName
            ? `https://archive.org/download/${currCleanId}/${encodeURIComponent(doc.originalFileName)}`
            : '')
        : '';

    setDuplicateComparisonPair({
      previousDoc: prevDoc,
      currentTitle: doc.title || doc.originalFileName || 'অপেক্ষমাণ ডকুমেন্ট',
      currentOriginalTitle: doc.originalFileName,
      currentCategory: doc.category || 'সার্কুলার',
      currentMemoNo: doc.memoNo || '',
      currentDocDate: doc.docDate || '',
      currentFileUrl,
      currentArchiveId: currCleanId,
      currentDirectImgUrl,
      currentBadgeLabel: 'বর্তমান ডকুমেন্ট (অপেক্ষমাণ তালিকা)',
      modalSubtitle: '(বামে: পূর্বের নথি · ডানে: বর্তমান অপেক্ষমাণ নথি)',
      currentMimeType: rawData.startsWith('data:image/') || currIsImg ? 'image/jpeg' : 'application/pdf',
      currentFileName: doc.originalFileName || doc.title || 'document',
      reason: dupCheck.reason
        ? `${dupCheck.reason} — ভল্টে সংরক্ষিত পূর্ববর্তী নথির সাথে মিল পাওয়া গেছে।`
        : 'ভল্টে সংরক্ষিত পূর্ববর্তী নথির সাথে মিল পাওয়া গেছে।'
    });
  };

  useEffect(() => {
    checkGeminiStatus().then(res => setAiConnectionStatus(res)).catch(() => {});
  }, []);

  useEffect(() => {
    if (isUploaderMode && (activeTab === 'archive_guide' || activeTab === 'ai_inbox')) {
      setActiveTab('fast_ingest');
    }
  }, [isUploaderMode, activeTab]);

  const filterVisiblePendingDocs = (docs: PendingDoc[]) =>
    isUploaderMode
      ? docs.filter(
          d =>
            Boolean(cleanUploaderEmail) &&
            (d.uploadedByEmail || '').trim().toLowerCase() === cleanUploaderEmail
        )
      : docs;

  const visiblePendingDocs = filterVisiblePendingDocs(pendingDocs);

  const handleTestAi = async () => {
    setIsTestingAi(true);
    setAiTestResult(null);
    try {
      const result = await testGeminiConnection();
      setAiTestResult(result);
      if (result.success) {
        setAiConnectionStatus({ active: true, model: 'gemini-3.1-flash-lite' });
      }
    } catch (e: any) {
      setAiTestResult({ success: false, message: 'সংযোগ ব্যর্থ: ' + e.message });
    } finally {
      setIsTestingAi(false);
    }
  };

  const saveEntryToSupabase = async (entryDoc: any): Promise<{ ok: boolean; errorMessage?: string }> => {
    if (!isSupabaseConfigured || !entryDoc || !entryDoc.id) {
      return { ok: false, errorMessage: 'Supabase কনফিগার করা নেই' };
    }
    const {
      fileData: _omitFileData,
      _sessionPreviewData: _omitSessionPreview,
      cloudSynced: _omitCloudSynced,
      ...cleanPayload
    } = entryDoc as any;
    const serialized = JSON.stringify(cleanPayload);
    const createdAtIso =
      cleanPayload.createdAt && !isNaN(Date.parse(String(cleanPayload.createdAt)))
        ? String(cleanPayload.createdAt)
        : new Date().toISOString();

    const withDate = { id: cleanPayload.id, content: serialized, created_at: createdAtIso };
    const withoutDate = { id: cleanPayload.id, content: serialized };

    try {
      const { error: insertErr } = await supabase.from('settlement_entries').insert(withDate);
      if (!insertErr) return { ok: true };

      const { error: upsertErr } = await supabase.from('settlement_entries').upsert(withDate);
      if (!upsertErr) return { ok: true };

      const { error: noDateInsertErr } = await supabase.from('settlement_entries').insert(withoutDate);
      if (!noDateInsertErr) return { ok: true };

      const { error: noDateUpsertErr } = await supabase.from('settlement_entries').upsert(withoutDate);
      if (!noDateUpsertErr) return { ok: true };

      const { error: updateErr } = await supabase
        .from('settlement_entries')
        .update({ content: serialized })
        .eq('id', cleanPayload.id);
      if (!updateErr) return { ok: true };

      const msg =
        upsertErr?.message ||
        insertErr?.message ||
        noDateUpsertErr?.message ||
        updateErr?.message ||
        'Supabase সংরক্ষণ ব্যর্থ';
      console.error('Supabase entry save failed:', cleanPayload.id, msg);
      return { ok: false, errorMessage: msg };
    } catch (e: any) {
      const msg = e?.message || 'Supabase সংযোগ ত্রুটি';
      console.error('Supabase entry save exception:', cleanPayload.id, msg);
      return { ok: false, errorMessage: msg };
    }
  };

  // Load Pending Docs from Server, Supabase & LocalStorage
  const loadPendingDocs = async () => {
    setIsLoading(true);
    setPendingSyncNotice(null);
    let list: PendingDoc[] = [];

    // 1. Local Storage
    try {
      const saved = localStorage.getItem('pending_audit_documents');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          list = isUploaderMode
            ? parsed.filter(
                (pd: PendingDoc) =>
                  Boolean(cleanUploaderEmail) &&
                  (pd.uploadedByEmail || '').trim().toLowerCase() === cleanUploaderEmail
              )
            : parsed;
        }
      }
    } catch (e) {}

    // 1.5. Server Ingestion Queue (Admin only; avoids 403 for Uploader)
    if (!isUploaderMode) {
      try {
        const srvResp = await fetch('/api/agent/pending-documents', {
          headers: await getAuthHeaders()
        });
        if (srvResp.ok) {
          const srvData = await srvResp.json();
          if (Array.isArray(srvData.pendingDocuments)) {
            srvData.pendingDocuments.forEach((pd: PendingDoc) => {
              if (pd && pd.id) {
                const existingIdx = list.findIndex(x => x.id === pd.id);
                if (existingIdx >= 0) {
                  if (!list[existingIdx].fileData && pd.fileData) {
                    list[existingIdx].fileData = pd.fileData;
                  }
                } else {
                  list.unshift(pd);
                }
              }
            });
          }
        }
      } catch (e) {}
    }

    // 2. Supabase Cloud Sync (paginated so no rows are ever truncated)
    if (isSupabaseConfigured) {
      try {
        const PAGE_SIZE = 1000;
        let from = 0;
        const allPendingRows: any[] = [];
        let fetchError: any = null;

        while (true) {
          const { data, error } = await supabase
            .from('settlement_entries')
            .select('*')
            .like('id', 'pending_doc_%')
            .order('created_at', { ascending: false })
            .range(from, from + PAGE_SIZE - 1);

          if (error) {
            // Fallback without order(created_at) if column/index causes any error
            const retryRes = await supabase
              .from('settlement_entries')
              .select('*')
              .like('id', 'pending_doc_%')
              .range(from, from + PAGE_SIZE - 1);
            if (retryRes.error || !Array.isArray(retryRes.data)) {
              fetchError = retryRes.error || error;
              break;
            }
            allPendingRows.push(...retryRes.data);
            if (retryRes.data.length < PAGE_SIZE) break;
            from += PAGE_SIZE;
            continue;
          }

          if (!Array.isArray(data)) break;
          allPendingRows.push(...data);
          if (data.length < PAGE_SIZE) break;
          from += PAGE_SIZE;
        }

        if (fetchError) {
          console.warn('Supabase pending docs error:', fetchError);
          setPendingSyncNotice(
            `ক্লাউড ডাটাবেজ থেকে অপেক্ষমাণ তালিকা সিঙ্ক করতে সমস্যা হয়েছে (${fetchError.message || 'Unknown error'})।`
          );
        } else {
          const remoteList: PendingDoc[] = [];
          allPendingRows.forEach((row: any) => {
            try {
              const parsed = typeof row.content === 'string' ? JSON.parse(row.content) : row.content;
              if (parsed && parsed.id) {
                remoteList.push({ ...parsed, cloudSynced: true });
              }
            } catch (e) {}
          });

          const remoteIds = new Set(remoteList.map(r => r.id));

          // Recover any uploader-local item that was not yet synced to Supabase (e.g. pre-fix RLS upsert silent fail)
          if (isUploaderMode && cleanUploaderEmail) {
            const vaultArchiveIds = new Set(
              (Array.isArray(vaultDocuments) ? vaultDocuments : [])
                .map((vd: any) => extractCleanId(vd?.archiveId || vd?.archiveUrl || ''))
                .filter(Boolean)
            );
            for (let i = 0; i < list.length; i++) {
              const localItem = list[i];
              if (!localItem || !localItem.id || remoteIds.has(localItem.id)) continue;
              const isOwn = (localItem.uploadedByEmail || '').trim().toLowerCase() === cleanUploaderEmail;
              const itemArchId = extractCleanId(localItem.archiveId || localItem.archiveUrl || '');
              const alreadyInVault = Boolean(itemArchId && vaultArchiveIds.has(itemArchId));
              if (isOwn && localItem.cloudSynced !== true && !alreadyInVault) {
                const syncRes = await saveEntryToSupabase(localItem);
                if (syncRes.ok) {
                  list[i] = { ...localItem, cloudSynced: true };
                  remoteIds.add(localItem.id);
                } else {
                  list[i] = { ...localItem, cloudSynced: false };
                  setPendingSyncNotice(
                    `⚠️ আপনার প্রেরিত একটি ডকুমেন্ট এখনো এডমিনের ক্লাউড ডাটাবেজে পৌঁছায়নি (${syncRes.errorMessage || 'সিঙ্ক ত্রুটি'})। "এডমিনের কাছে পুনরায় পাঠান" বাটনে ক্লিক করুন।`
                  );
                }
              }
            }
          }

          // Merge by ID
          const map = new Map<string, PendingDoc>();
          list.forEach(d => map.set(d.id, d));
          remoteList.forEach(d => {
            const existing = map.get(d.id);
            map.set(d.id, {
              ...(existing || {}),
              ...d,
              cloudSynced: true,
              fileData: d.fileData || existing?.fileData || ''
            });
          });
          list = Array.from(map.values()).sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
          try {
            localStorage.setItem(
              'pending_audit_documents',
              JSON.stringify(stripFileDataFromPendingList(filterVisiblePendingDocs(list)))
            );
          } catch (e) {}
        }
      } catch (e: any) {
        console.warn('Supabase pending docs error:', e);
      }
    }

    setPendingDocs(list);
    onPendingCountChange(filterVisiblePendingDocs(list).length);

    if (!isUploaderMode) {
      try {
        const inboxMap = new Map<string, OfficialInboxItem>();
        let gotAuthoritativeRemote = false;

        try {
          const srvResp = await fetch('/api/agent/collect-official?action=list', {
            headers: await getAuthHeaders()
          });
          if (srvResp.ok) {
            const srvJson = await srvResp.json();
            if (Array.isArray(srvJson?.items)) {
              gotAuthoritativeRemote = true;
              srvJson.items.forEach((it: OfficialInboxItem) => {
                if (it?.id) inboxMap.set(it.id, it);
              });
            }
          }
        } catch {}

        if (isSupabaseConfigured) {
          const { data: supaInbox, error: supaErr } = await supabase
            .from('settlement_entries')
            .select('id, content')
            .like('id', 'agent_inbox_%')
            .limit(200);
          if (!supaErr && Array.isArray(supaInbox)) {
            gotAuthoritativeRemote = true;
            supaInbox.forEach((row: any) => {
              try {
                const parsed = typeof row.content === 'string' ? JSON.parse(row.content) : row.content;
                if (parsed?.id) inboxMap.set(parsed.id, parsed);
              } catch {}
            });
          }
        }

        if (!gotAuthoritativeRemote) {
          try {
            const cached = JSON.parse(localStorage.getItem('official_ai_inbox_items') || '[]');
            if (Array.isArray(cached)) {
              cached.forEach((it: OfficialInboxItem) => {
                if (it?.id) inboxMap.set(it.id, it);
              });
            }
          } catch {}
        }

        const mergedInbox = Array.from(inboxMap.values()).sort(
          (a, b) => new Date(b.collectedAt).getTime() - new Date(a.collectedAt).getTime()
        );
        setAiInboxItems(mergedInbox);
        try {
          localStorage.setItem('official_ai_inbox_items', JSON.stringify(mergedInbox));
        } catch {}
      } catch {}
    }

    setIsLoading(false);
  };

  useEffect(() => {
    const wasMinimized = wasMinimizedRef.current;
    wasMinimizedRef.current = isMinimized;
    if (isOpen) {
      loadPendingDocs();
      const hasOnlyInboxSession =
        batchItemsRef.current.length === 0 &&
        stagedBatchItemsRef.current.length === 0 &&
        !hasSingleSessionContext &&
        !hasActiveSingleWork &&
        !isBatchRunning &&
        (isAiInboxRunningRef.current || aiInboxQueueRef.current.length > 0);
      const shouldFocusUploadTab =
        !openedPendingExplicitlyRef.current &&
        (hasActiveBackgroundWork ||
          batchItemsRef.current.length > 0 ||
          stagedBatchItemsRef.current.length > 0 ||
          hasSingleSessionContext ||
          aiInboxQueueRef.current.length > 0);
      openedPendingExplicitlyRef.current = false;
      if (shouldFocusUploadTab) {
        setActiveTab(hasOnlyInboxSession ? 'ai_inbox' : 'fast_ingest');
      }
      if (wasMinimized || preserveStatusOnNextOpenRef.current || hasSingleSessionContext || hasActiveBackgroundWork) {
        preserveStatusOnNextOpenRef.current = false;
      } else {
        setIngestSuccess(null);
        setIngestError(null);
      }
    }
  }, [isOpen, isMinimized]);

  // Live Admin sync: auto-refresh pending docs on window focus / visibility change & 20s poll while viewing Pending tab
  useEffect(() => {
    if (!isOpen || isUploaderMode) return;
    const handleFocusRefresh = () => {
      if (document.visibilityState === 'visible' && !editingDocId && !hasActiveBackgroundWork) {
        void loadPendingDocs();
      }
    };
    window.addEventListener('focus', handleFocusRefresh);
    document.addEventListener('visibilitychange', handleFocusRefresh);
    const intervalId =
      activeTab === 'pending'
        ? window.setInterval(() => {
            if (document.visibilityState === 'visible' && !editingDocId && !hasActiveBackgroundWork) {
              void loadPendingDocs();
            }
          }, 20000)
        : null;

    return () => {
      window.removeEventListener('focus', handleFocusRefresh);
      document.removeEventListener('visibilitychange', handleFocusRefresh);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [isOpen, isUploaderMode, activeTab, editingDocId, hasActiveBackgroundWork]);

  useEffect(() => {
    if (!isOpen) return;
    const switchedToPending = activeTab === 'pending' && prevActiveTabRef.current !== 'pending';
    prevActiveTabRef.current = activeTab;

    if (switchedToPending || (activeTab === 'pending' && pendingDocs.length === 0)) {
      const resetScroll = () => {
        const mainEl = hubContainerRef.current?.closest('main');
        if (mainEl) {
          mainEl.scrollTop = 0;
        }
        window.scrollTo(0, 0);
      };
      requestAnimationFrame(resetScroll);
    }
  }, [isOpen, activeTab, pendingDocs.length]);

  useEffect(() => {
    const isActive = Boolean(
      isBatchRunning ||
        isSubmittingIngest ||
        isDirectServerSending ||
        isAnalyzingAI ||
        isCheckingSerialPages ||
        isAiInboxQueueRunning
    );
    const w = window as any;
    if (!(w.__auditAdminUploadLocks instanceof Set)) {
      w.__auditAdminUploadLocks = new Set<string>();
    }
    const locks: Set<string> = w.__auditAdminUploadLocks;
    const hadLock = locks.has('agent_hub');
    if (isActive) {
      locks.add('agent_hub');
    } else {
      locks.delete('agent_hub');
      if (hadLock && locks.size === 0) {
        window.dispatchEvent(new CustomEvent('admin-upload-finished'));
      }
    }
    return () => {
      if (locks.has('agent_hub')) {
        locks.delete('agent_hub');
        if (locks.size === 0) {
          window.dispatchEvent(new CustomEvent('admin-upload-finished'));
        }
      }
    };
  }, [
    isBatchRunning,
    isSubmittingIngest,
    isDirectServerSending,
    isAnalyzingAI,
    isCheckingSerialPages,
    isAiInboxQueueRunning
  ]);

  useEffect(() => {
    if (!hasActiveBackgroundWork) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasActiveBackgroundWork]);

  const persistVaultDocUpdate = async (
    finalDoc: any,
    sessionPreviewData?: string,
    alreadySavedOnServer = false
  ) => {
    if (isSupabaseConfigured && !alreadySavedOnServer) {
      const saveRes = await saveEntryToSupabase(finalDoc);
      if (!saveRes.ok) {
        throw new Error(saveRes.errorMessage || 'Supabase মূল ভল্টে সংরক্ষণ ব্যর্থ হয়েছে।');
      }
    }
    if (!isUploaderMode) {
      try {
        await fetch('/api/admin/documents', {
          method: 'POST',
          headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ doc: finalDoc })
        });
      } catch (e) {}
    }

    try {
      const currentDocs = JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]')
        .map(({ fileData: _omit, ...rest }: any) => rest);
      const updatedDocs = [finalDoc, ...currentDocs.filter((d: any) => d.id !== finalDoc.id)];
      localStorage.setItem('audit_criteria_documents', JSON.stringify(updatedDocs));
    } catch (e) {}

    onDocumentApproved(
      sessionPreviewData
        ? { ...finalDoc, _sessionPreviewData: sessionPreviewData }
        : finalDoc
    );
  };

  const persistAiInboxItemUpdate = async (updatedItem: OfficialInboxItem) => {
    const next = aiInboxItemsRef.current.map((it) => (it.id === updatedItem.id ? updatedItem : it));
    aiInboxItemsRef.current = next;
    setAiInboxItems(next);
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

  const removeAiInboxItemFromStore = async (itemId: string) => {
    aiInboxPreparedCacheRef.current.delete(itemId);
    const targetSnapshot = aiInboxItemsRef.current.find((it) => it.id === itemId);
    const next = aiInboxItemsRef.current.filter((it) => it.id !== itemId);
    aiInboxItemsRef.current = next;
    setAiInboxItems(next);
    try {
      localStorage.setItem('official_ai_inbox_items', JSON.stringify(next));
    } catch {}

    try {
      const qs = new URLSearchParams({ id: itemId, reason: 'approved' });
      if (targetSnapshot?.sourcePdfUrl) qs.set('sourcePdfUrl', targetSnapshot.sourcePdfUrl);
      if (targetSnapshot?.title) qs.set('title', targetSnapshot.title);
      if (targetSnapshot?.memoNo) qs.set('memoNo', targetSnapshot.memoNo);
      if (targetSnapshot?.docDate) qs.set('docDate', targetSnapshot.docDate);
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

  const processAiInboxQueueLoop = async () => {
    if (isAiInboxRunningRef.current) return;
    isAiInboxRunningRef.current = true;
    aiInboxAbortRef.current = false;
    setIsAiInboxQueueRunning(true);

    let publishedInRun = 0;
    let duplicateSkippedInRun = 0;
    let errorInRun = 0;
    let lastPublishedTitle = '';
    const newlyPublishedInRun: any[] = [];

    try {
      while (true) {
        if (aiInboxAbortRef.current) {
          updateAiInboxQueue((prev) => prev.filter((q) => q.status !== 'queued'));
          break;
        }

        const nextEntry = aiInboxQueueRef.current.find((q) => q.status === 'queued');
        if (!nextEntry) break;

        const latestItem =
          aiInboxItemsRef.current.find((it) => it.id === nextEntry.itemId) || nextEntry.item;

        const setEntryStep = (stepText: string) => {
          updateAiInboxQueue((prev) =>
            prev.map((q) =>
              q.itemId === nextEntry.itemId
                ? { ...q, status: 'processing', stepText, error: undefined }
                : q
            )
          );
        };

        setEntryStep('প্রক্রিয়াকরণ শুরু হচ্ছে...');

        try {
          let cached = aiInboxPreparedCacheRef.current.get(latestItem.id);
          if (!cached) {
            setEntryStep('সরকারি পোর্টাল থেকে মূল PDF আনা হচ্ছে...');
            const pdfResp = await fetch(
              `/api/agent/fetch-official-pdf?url=${encodeURIComponent(latestItem.sourcePdfUrl)}`,
              {
                headers: await getAuthHeaders()
              }
            );

            if (!pdfResp.ok) {
              const errJson = await pdfResp.json().catch(() => ({}));
              throw new Error(errJson?.error || `মূল PDF ডাউনলোড ব্যর্থ হয়েছে (HTTP ${pdfResp.status})`);
            }

            const blob = await pdfResp.blob();
            const rawName = decodeURIComponent(
              latestItem.sourcePdfUrl.split('?')[0].split('#')[0].split('/').pop() ||
                'official_circular.pdf'
            ).replace(/[^a-zA-Z0-9._-]/g, '_');
            const fileName = rawName.toLowerCase().endsWith('.pdf') ? rawName : `${rawName}.pdf`;
            const mimeType = blob.type || 'application/pdf';
            const fileObj = new File([blob], fileName, { type: mimeType });

            setEntryStep('ভিজ্যুয়াল হ্যাশ ও ডুপ্লিকেট যাচাই চলছে (Archive.org-এ যাওয়ার আগেই)...');
            const parts = await prepareFileForUpload(fileObj, (msg) => setEntryStep(msg));
            if (!parts || parts.length === 0) {
              throw new Error('ফাইলটি প্রক্রিয়াকরণ করা যায়নি।');
            }

            const firstPart = parts[0];
            const fileHash = await computeFileContentHash(firstPart.dataUrl);
            const pageVisualHashes = await computeAllPdfPageVisualHashes(
              firstPart.dataUrl,
              firstPart.mimeType
            );
            const visualHash =
              pageVisualHashes.find(Boolean) ||
              (await computeVisualPerceptualHash(firstPart.dataUrl, firstPart.mimeType));
            const pageCount =
              (await getDocumentPageCount(firstPart.dataUrl, firstPart.mimeType)) ||
              (pageVisualHashes.length > 0 ? pageVisualHashes.length : undefined);

            cached = {
              parts,
              fileName,
              fileHash,
              visualHash,
              pageVisualHashes,
              pageCount
            };
            aiInboxPreparedCacheRef.current.set(latestItem.id, cached);
          }

          const { parts, fileName, fileHash, visualHash, pageVisualHashes, pageCount } = cached;
          const firstPart = parts[0];
          const canonDigits = extractCanonicalMemoDigits(latestItem.memoNo || '');

          const baseVaultList =
            Array.isArray(vaultDocumentsRef.current) && vaultDocumentsRef.current.length > 0
              ? vaultDocumentsRef.current
              : (() => {
                  try {
                    return JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]');
                  } catch {
                    return [];
                  }
                })();
          const seenVaultIds = new Set(baseVaultList.map((d: any) => d?.id).filter(Boolean));
          const vaultList = [
            ...newlyPublishedInRun.filter((d) => !seenVaultIds.has(d.id)),
            ...baseVaultList
          ];

          if (!nextEntry.forceIgnoreDup) {
            const localDup = checkIsDuplicate(
              {
                title: latestItem.title,
                memoNo: latestItem.memoNo,
                docDate: latestItem.docDate,
                fileHash,
                visualHash,
                pageVisualHashes: pageVisualHashes.some(Boolean) ? pageVisualHashes : undefined,
                canonicalMemoDigits: canonDigits || undefined
              },
              vaultList,
              pendingDocsRef.current
            );
            const remoteDup = localDup?.isDuplicate
              ? localDup
              : await verifyFullVaultDuplicateClient({
                  extractedTitle: latestItem.title,
                  currentTitle: latestItem.title,
                  memoNo: latestItem.memoNo,
                  docDate: latestItem.docDate,
                  category: latestItem.category,
                  authority: latestItem.authority,
                  fileHash,
                  visualHash,
                  pageVisualHashes: pageVisualHashes.some(Boolean) ? pageVisualHashes : undefined,
                  canonicalMemoDigits: canonDigits || undefined,
                  existingDocs: vaultList
                });

            if (remoteDup?.isDuplicate) {
              const matchedTitle =
                'matchedTitle' in remoteDup && remoteDup.matchedTitle
                  ? remoteDup.matchedTitle
                  : 'matchedDoc' in remoteDup && remoteDup.matchedDoc?.title
                  ? remoteDup.matchedDoc.title
                  : 'পূর্ববর্তী নথি';
              const reason =
                'reason' in remoteDup && remoteDup.reason ? String(remoteDup.reason) : undefined;
              await persistAiInboxItemUpdate({
                ...latestItem,
                duplicateWarning: {
                  matchedTitle,
                  reason,
                  checkedAt: new Date().toISOString()
                }
              });
              updateAiInboxQueue((prev) =>
                prev.map((q) =>
                  q.itemId === nextEntry.itemId
                    ? {
                        ...q,
                        status: 'duplicate',
                        duplicateTitle: matchedTitle,
                        stepText: 'ডুপ্লিকেট শনাক্ত — স্বয়ংক্রিয়ভাবে স্কিপ করা হয়েছে'
                      }
                    : q
                )
              );
              duplicateSkippedInRun += 1;
              continue;
            }
          }

          const totalParts = parts.length;
          const baseSlug = latestItem.title
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '_')
            .replace(/_+/g, '_')
            .slice(0, 24);
          const baseArchiveId = `bd_gov_${baseSlug || 'doc'}_${Date.now()}`;

          for (let idx = 0; idx < totalParts; idx++) {
            const part = parts[idx];
            const partArchiveId = totalParts > 1 ? `${baseArchiveId}_part_${idx + 1}` : baseArchiveId;
            const partTitle =
              totalParts > 1
                ? `${latestItem.title} (পর্ব ${toBengaliDigits(idx + 1)}/${toBengaliDigits(totalParts)})`
                : latestItem.title;
            const base64Body = part.dataUrl.includes(',') ? part.dataUrl.split(',')[1] : part.dataUrl;

            setEntryStep(
              totalParts > 1
                ? `Archive.org-এ আপলোড হচ্ছে (পর্ব ${toBengaliDigits(idx + 1)}/${toBengaliDigits(totalParts)})...`
                : 'Archive.org-এ নিরাপদ আপলোড ও মূল ভল্টে প্রকাশ হচ্ছে...'
            );

            const uploadData = await uploadToArchiveWithSmartRetry(
              {
                fileBase64: base64Body,
                fileName: part.file.name || fileName,
                mimeType: part.mimeType,
                archiveId: partArchiveId,
                fileHash: idx === 0 ? fileHash : await computeFileContentHash(part.dataUrl),
                visualHash: idx === 0 ? visualHash : undefined,
                pageVisualHashes:
                  idx === 0 && pageVisualHashes.some(Boolean) ? pageVisualHashes : undefined,
                pageCount: idx === 0 ? pageCount : undefined,
                canonicalMemoDigits: canonDigits || undefined,
                title: partTitle,
                category: latestItem.category || 'সার্কুলার',
                authority: latestItem.authority || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
                memoNo: latestItem.memoNo || '',
                docDate: latestItem.docDate || '',
                description: latestItem.description || '',
                source: `AI Collector (${latestItem.sourceDomain})`,
                senderName: 'AI Official Collector',
                autoAnalyze: false,
                savePendingOnServer: false,
                publishDirectToVault: false,
                ignoreDuplicate: true
              },
              { maxAttempts: 4 }
            );

            if (!uploadData?.success || !uploadData?.uploadedToArchive) {
              throw new Error(uploadData?.error || 'Archive.org-এ আপলোড সম্পন্ন হয়নি।');
            }

            const vaultDoc = {
              id: `doc_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
              title: partTitle,
              category: latestItem.category || 'সার্কুলার',
              archiveId: uploadData.archiveId || partArchiveId,
              archiveUrl:
                uploadData.archiveUrl ||
                `https://archive.org/details/${uploadData.archiveId || partArchiveId}`,
              archiveDownloadUrl: uploadData.archiveDownloadUrl,
              originalFileName: uploadData.originalFileName || part.file.name || fileName,
              docDate: latestItem.docDate || '',
              memoNo: latestItem.memoNo || '',
              canonicalMemoDigits: canonDigits || undefined,
              authority: latestItem.authority || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
              description: latestItem.description || '',
              tags: latestItem.tags || latestItem.category || 'সার্কুলার',
              source: `AI Collector (${latestItem.sourceDomain})`,
              sourcePdfUrl: latestItem.sourcePdfUrl,
              fileHash: idx === 0 ? fileHash : await computeFileContentHash(part.dataUrl),
              visualHash: idx === 0 ? visualHash : undefined,
              pageVisualHashes:
                idx === 0 && pageVisualHashes.some(Boolean) ? pageVisualHashes : undefined,
              pageCount: idx === 0 ? pageCount : undefined,
              status: 'approved' as const,
              createdAt: new Date().toISOString()
            };

            await persistVaultDocUpdate(vaultDoc, idx === 0 ? firstPart.dataUrl : undefined, false);
            newlyPublishedInRun.unshift(vaultDoc);
          }

          aiInboxPreparedCacheRef.current.delete(latestItem.id);
          await removeAiInboxItemFromStore(latestItem.id);
          updateAiInboxQueue((prev) =>
            prev.map((q) =>
              q.itemId === nextEntry.itemId
                ? { ...q, status: 'done', stepText: 'মূল ভল্টে প্রকাশিত হয়েছে' }
                : q
            )
          );
          publishedInRun += 1;
          lastPublishedTitle = latestItem.title;
        } catch (err: any) {
          errorInRun += 1;
          updateAiInboxQueue((prev) =>
            prev.map((q) =>
              q.itemId === nextEntry.itemId
                ? {
                    ...q,
                    status: 'error',
                    error: err?.message || 'অনুমোদন ও প্রকাশ করতে সমস্যা হয়েছে।',
                    stepText: undefined
                  }
                : q
            )
          );
        }
      }
    } finally {
      isAiInboxRunningRef.current = false;
      setIsAiInboxQueueRunning(false);

      if (publishedInRun > 0 || duplicateSkippedInRun > 0 || errorInRun > 0) {
        const partsMsg: string[] = [];
        if (publishedInRun > 0) {
          partsMsg.push(
            publishedInRun === 1
              ? `✅ "${lastPublishedTitle}" সফলভাবে মূল ভল্টে প্রকাশিত হয়েছে`
              : `✅ মোট ${toBengaliDigits(publishedInRun)}টি নথি সফলভাবে মূল ভল্টে প্রকাশিত হয়েছে`
          );
        }
        if (duplicateSkippedInRun > 0) {
          partsMsg.push(
            `${toBengaliDigits(duplicateSkippedInRun)}টি ডুপ্লিকেট শনাক্ত হওয়ায় স্কিপ করা হয়েছে`
          );
        }
        if (errorInRun > 0) {
          partsMsg.push(`${toBengaliDigits(errorInRun)}টি নথিতে ত্রুটি হয়েছে`);
        }

        setAiInboxQueueBanner({
          type: errorInRun > 0 && publishedInRun === 0 ? 'error' : duplicateSkippedInRun > 0 || errorInRun > 0 ? 'warning' : 'success',
          text: partsMsg.join(' · ')
        });
      }
    }
  };

  const enqueueAiInboxItems = (
    entries: Array<{ item: OfficialInboxItem; forceIgnoreDup?: boolean }>
  ) => {
    if (!entries || entries.length === 0) return;
    setAiInboxQueueBanner(null);

    updateAiInboxQueue((prev) => {
      const hasActiveInPrev =
        isAiInboxRunningRef.current ||
        prev.some((q) => q.status === 'queued' || q.status === 'processing');
      const base = hasActiveInPrev
        ? [...prev]
        : prev.filter((q) => q.status === 'queued' || q.status === 'processing');

      for (const { item, forceIgnoreDup = false } of entries) {
        if (!item?.id) continue;
        const existingIdx = base.findIndex((q) => q.itemId === item.id);
        if (existingIdx >= 0) {
          const existingStatus = base[existingIdx].status;
          if (existingStatus === 'queued' || existingStatus === 'processing') {
            continue;
          }
          base[existingIdx] = {
            itemId: item.id,
            item,
            forceIgnoreDup,
            status: 'queued',
            addedAt: Date.now()
          };
        } else {
          base.push({
            itemId: item.id,
            item,
            forceIgnoreDup,
            status: 'queued',
            addedAt: Date.now()
          });
        }
      }
      return base;
    });

    void processAiInboxQueueLoop();
  };

  const removeAiInboxQueueItem = (itemId: string) => {
    updateAiInboxQueue((prev) =>
      prev.filter((q) => !(q.itemId === itemId && q.status !== 'processing'))
    );
  };

  const stopAiInboxQueue = () => {
    aiInboxAbortRef.current = true;
    updateAiInboxQueue((prev) => prev.filter((q) => q.status !== 'queued'));
    setAiInboxQueueBanner({
      type: 'warning',
      text: 'অপেক্ষমাণ নথিগুলো কিউ থেকে থামানো হয়েছে (চলমান নথিটি নিরাপদে শেষ হবে)।'
    });
  };

  if (!isOpen) return null;

  const mergeReplacementDocFields = (existingDoc: any, incomingFields: any) => {
    const pick = (nextVal: any, prevVal: any) => {
      const sNext = typeof nextVal === 'string' ? nextVal.trim() : '';
      if (sNext) return nextVal;
      return prevVal !== undefined ? prevVal : nextVal;
    };
    const mergedMemo = pick(incomingFields.memoNo, existingDoc?.memoNo);
    const mergedCanonDigits =
      pick(incomingFields.canonicalMemoDigits, existingDoc?.canonicalMemoDigits) ||
      extractCanonicalMemoDigits(mergedMemo || '');

    return {
      ...(existingDoc || {}),
      ...incomingFields,
      id: existingDoc?.id || incomingFields.id,
      title: pick(incomingFields.title, existingDoc?.title),
      category: pick(incomingFields.category, existingDoc?.category) || 'সার্কুলার',
      authority: pick(incomingFields.authority, existingDoc?.authority) || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
      memoNo: mergedMemo || '',
      docDate: pick(incomingFields.docDate, existingDoc?.docDate) || '',
      description: pick(incomingFields.description, existingDoc?.description) || '',
      archiveId: pick(incomingFields.archiveId, existingDoc?.archiveId) || '',
      archiveUrl: pick(incomingFields.archiveUrl, existingDoc?.archiveUrl) || '',
      archiveDownloadUrl: pick(incomingFields.archiveDownloadUrl, existingDoc?.archiveDownloadUrl),
      originalFileName: pick(incomingFields.originalFileName, existingDoc?.originalFileName),
      fileHash: pick(incomingFields.fileHash, existingDoc?.fileHash),
      visualHash: pick(incomingFields.visualHash, existingDoc?.visualHash),
      pageVisualHashes:
        Array.isArray(incomingFields.pageVisualHashes) && incomingFields.pageVisualHashes.some(Boolean)
          ? incomingFields.pageVisualHashes
          : Array.isArray(existingDoc?.pageVisualHashes) && existingDoc.pageVisualHashes.some(Boolean)
          ? existingDoc.pageVisualHashes
          : undefined,
      pageCount:
        typeof incomingFields.pageCount === 'number' && incomingFields.pageCount > 0
          ? incomingFields.pageCount
          : typeof existingDoc?.pageCount === 'number' && existingDoc.pageCount > 0
          ? existingDoc.pageCount
          : undefined,
      canonicalMemoDigits: mergedCanonDigits || undefined,
      contentSignature: pick(incomingFields.contentSignature, existingDoc?.contentSignature),
      status: 'approved' as const,
      uploadedBy:
        incomingFields.uploadedByRole === 'uploader' && incomingFields.uploadedByEmail
          ? incomingFields.uploadedByEmail
          : existingDoc?.uploadedByRole === 'uploader' && existingDoc?.uploadedByEmail
          ? existingDoc.uploadedByEmail
          : 'Admin (Approved)',
      ...(incomingFields.uploadedByRole === 'uploader' && incomingFields.uploadedByEmail
        ? {
            uploadedByEmail: incomingFields.uploadedByEmail,
            uploadedByRole: 'uploader',
            uploaderReviewedByAdmin: true
          }
        : {}),
      createdAt:
        (existingDoc?.createdAt && !isNaN(Date.parse(existingDoc.createdAt)) ? existingDoc.createdAt : null) ||
        (incomingFields.createdAt && !isNaN(Date.parse(incomingFields.createdAt))
          ? incomingFields.createdAt
          : new Date().toISOString())
    };
  };

  const handleClearSingleSelectedFile = () => {
    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
      aiAbortRef.current = null;
    }
    aiRetrySkipRef.current = null;
    cachedFileDataUrlRef.current = '';
    cachedFileHashRef.current = '';
    cachedVisualHashRef.current = '';
    cachedPageVisualHashesRef.current = [];
    cachedPageCountRef.current = undefined;
    cachedContentSignatureRef.current = '';
    setIsAnalyzingAI(false);
    setAiRetryNotice(null);
    setSelectedFileMeta(null);
    setRawSelectedFile(null);
    setAiSuccessMessage(null);
    setAiWarningMessage(null);
    setAiDuplicateMatch(null);
    setIgnoreSingleDuplicate(false);
    setSingleDuplicateChallengeReason('');
    setDirectServerNotice(null);
    setIngestError(null);
    setIngestForm({
      title: '',
      category: 'সার্কুলার',
      archiveIdOrLink: '',
      authority: 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
      memoNo: '',
      docDate: '',
      description: '',
      source: 'WhatsApp / Messenger'
    });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Handle Approve
  const handleApprove = async (doc: PendingDoc) => {
    const overrides = editingDocId === doc.id ? editForm : {};
    const candidateDoc = { ...doc, ...(overrides || {}) };

    // Strict Deduplication Check against Vault AND other Pending items
    const vaultList = Array.isArray(vaultDocuments) && vaultDocuments.length > 0
      ? vaultDocuments
      : JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]');

    const dupCheck = checkIsDuplicate(candidateDoc, vaultList, pendingDocs, doc.id);

    let targetDocId = `doc_${Date.now()}`;
    let isVaultReplacement = false;
    if (dupCheck.isDuplicate && dupCheck.matchedDoc) {
      if (dupCheck.location === 'pending') {
        const confirmApproveDuplicatePending = confirm(
          `⚠️ ডাবল এন্ট্রি সতর্কতা (অপেক্ষমাণ তালিকায় ডুপ্লিকেট নথি)!\n\nঅপেক্ষমাণ তালিকায় ইতিমধ্যে এই নথির আরেকটি কপি রয়েছে।\nমিল পাওয়ার কারণ: ${dupCheck.reason}\nঅন্য কপির নাম: "${dupCheck.matchedDoc.title}"\nতারিখ: ${dupCheck.matchedDoc.docDate || 'অনির্দিষ্ট'}\n\nআপনি কি তবুও এই নথিটি মূল ভল্টে অনুমোদন দিতে চান? (ভল্টে ডাবল এড়াতে আগে "মিলিয়ে দেখুন" দিয়ে যাচাই করে অপ্রয়োজনীয় কপি ডিলিট করতে পারেন)\n[OK চাপলে এটি ভল্টে প্রকাশিত হবে]\n[Cancel চাপলে অনুমোদন স্থগিত থাকবে]`
        );
        if (!confirmApproveDuplicatePending) return;
      } else {
        const confirmReplace = confirm(
          `⚠️ ডাবল এন্ট্রি সতর্কতা (ডুপ্লিকেট নথি)!\n\nএই সার্কুলারটি ইতিমধ্যে মূল ভল্টে বিদ্যমান রয়েছে।\nমিল পাওয়ার কারণ: ${dupCheck.reason}\nবিদ্যমান নথির নাম: "${dupCheck.matchedDoc.title}"\nতারিখ: ${dupCheck.matchedDoc.docDate || 'অনির্দিষ্ট'}\n\nআপনি কি নতুন তথ্য দিয়ে পূর্ববর্তী নথিটি আপডেট/প্রতিস্থাপন করতে চান?\n[OK চাপলে পূর্বের নথিটি আপডেট হবে (ডাবল এন্ট্রি হবে না)]\n[Cancel চাপলে অনুমোদন স্থগিত থাকবে]`
        );
        if (!confirmReplace) return;

        // Update existing vault document instead of creating a second copy!
        targetDocId = dupCheck.matchedDoc.id;
        isVaultReplacement = true;
      }
    }

    const {
      fileData: _omitFileData,
      cloudSynced: _omitCloudSynced,
      isDuplicateChallenge: _omitChallenge,
      duplicateChallengeReason: _omitChallengeReason,
      matchedExistingDocId: _omitMatchedId,
      matchedExistingTitle: _omitMatchedTitle,
      matchedExistingMemoNo: _omitMatchedMemo,
      matchedExistingDocDate: _omitMatchedDate,
      matchedDuplicateReason: _omitMatchedDupReason,
      ...cleanBaseDoc
    } = doc as any;
    const { fileData: _omitOverrideFileData, ...cleanOverrides } = (overrides || {}) as any;

    const preservedCreatedAt =
      (dupCheck.isDuplicate && dupCheck.location !== 'pending' && dupCheck.matchedDoc?.createdAt && !isNaN(Date.parse(dupCheck.matchedDoc.createdAt))
        ? dupCheck.matchedDoc.createdAt
        : null) ||
      (doc.createdAt && !isNaN(Date.parse(doc.createdAt)) ? doc.createdAt : new Date().toISOString());

    const resolvedApprovedPageCount =
      (typeof cleanOverrides.pageCount === 'number' && cleanOverrides.pageCount > 0 ? cleanOverrides.pageCount : undefined) ||
      (typeof cleanBaseDoc.pageCount === 'number' && cleanBaseDoc.pageCount > 0 ? cleanBaseDoc.pageCount : undefined) ||
      (Array.isArray(cleanBaseDoc.pageVisualHashes) && cleanBaseDoc.pageVisualHashes.length > 0
        ? cleanBaseDoc.pageVisualHashes.length
        : undefined);

    const preservedUploaderEmail = cleanOverrides.uploadedByEmail || cleanBaseDoc.uploadedByEmail;
    const preservedUploaderRole = cleanOverrides.uploadedByRole || cleanBaseDoc.uploadedByRole;

    const rawFinalDoc = {
      ...cleanBaseDoc,
      ...cleanOverrides,
      id: targetDocId,
      ...(resolvedApprovedPageCount ? { pageCount: resolvedApprovedPageCount } : {}),
      canonicalMemoDigits:
        cleanOverrides.canonicalMemoDigits ||
        cleanBaseDoc.canonicalMemoDigits ||
        extractCanonicalMemoDigits(cleanOverrides.memoNo || cleanBaseDoc.memoNo || '') ||
        undefined,
      status: 'approved' as const,
      uploadedBy:
        preservedUploaderRole === 'uploader' && preservedUploaderEmail
          ? preservedUploaderEmail
          : 'Admin (Approved)',
      ...(preservedUploaderEmail ? { uploadedByEmail: preservedUploaderEmail } : {}),
      ...(preservedUploaderRole ? { uploadedByRole: preservedUploaderRole } : {}),
      ...(preservedUploaderRole === 'uploader' ? { uploaderReviewedByAdmin: true } : {}),
      createdAt: preservedCreatedAt
    };

    const finalDoc =
      isVaultReplacement && dupCheck.matchedDoc
        ? mergeReplacementDocFields(dupCheck.matchedDoc, rawFinalDoc)
        : rawFinalDoc;

    const sessionPreviewData = sessionPreviewMap[doc.id] || doc.fileData || (overrides as any)?.fileData || '';

    try {
      // 1. Delete pending from Supabase + server queue
      if (isSupabaseConfigured) {
        await supabase.from('settlement_entries').delete().eq('id', doc.id);
      }

      try {
        await fetch('/api/agent/pending-documents', {
          method: 'POST',
          headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ deleteId: doc.id })
        });
      } catch (e) {}

      // 2. Persist approved doc to Supabase, Server, LocalStorage & parent Archive state
      await persistVaultDocUpdate(finalDoc, sessionPreviewData);

      const remainingPending = pendingDocs.filter(d => d.id !== doc.id);
      const currentPending = stripFileDataFromPendingList(
        JSON.parse(localStorage.getItem('pending_audit_documents') || '[]')
          .filter((d: any) => d.id !== doc.id)
      );
      localStorage.setItem('pending_audit_documents', JSON.stringify(currentPending));

      setPendingDocs(remainingPending);
      onPendingCountChange(filterVisiblePendingDocs(remainingPending).length);
      removeApprovedFromBatchQueue({
        archiveId: finalDoc.archiveId || doc.archiveId,
        fileHash: finalDoc.fileHash || doc.fileHash
      });
      setEditingDocId(null);
    } catch (err: any) {
      alert('অনুমোদন সংরক্ষণ করতে সমস্যা হয়েছে: ' + err.message);
    }
  };

  // Handle Reject / Delete
  const handleReject = async (id: string) => {
    if (isUploaderMode) return;
    setConfirmDeleteDocId(null);
    try {
      if (isSupabaseConfigured) {
        await supabase.from('settlement_entries').delete().eq('id', id);
      }
      const updated = pendingDocs.filter(d => d.id !== id);
      setPendingDocs(updated);
      localStorage.setItem('pending_audit_documents', JSON.stringify(stripFileDataFromPendingList(updated)));
      onPendingCountChange(filterVisiblePendingDocs(updated).length);
    } catch (e) {
      console.error('Reject error:', e);
    }
  };

  // Fast Ingest Submission
  const handleFastIngestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isIngestSubmitDisabled) return;
    if (isUploaderMode && !rawSelectedFile) {
      setIngestError('অনুগ্রহ করে আপলোড করার জন্য একটি PDF বা ছবি ফাইল নির্বাচন করুন।');
      return;
    }
    if (!ingestForm.title.trim()) {
      setIngestError('অনুগ্রহ করে সার্কুলারের শিরোনাম বা বিষয় লিখুন।');
      return;
    }

    setIsSubmittingIngest(true);
    setIngestError(null);
    setIngestSuccess(null);

    const cleanId = extractCleanId(ingestForm.archiveIdOrLink) || `bd_circular_${Date.now()}`;

    // Rule-based + AI Duplicate Check unless admin/uploader explicitly chose challenge/ignore
    const vaultList = Array.isArray(vaultDocuments) && vaultDocuments.length > 0
      ? vaultDocuments
      : JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]');

    const dupCheck = checkIsDuplicate(
      {
        title: ingestForm.title,
        archiveId: cleanId,
        archiveUrl: `https://archive.org/details/${cleanId}`,
        memoNo: ingestForm.memoNo,
        docDate: ingestForm.docDate,
        fileHash: cachedFileHashRef.current || undefined,
        visualHash: cachedVisualHashRef.current || undefined,
        pageVisualHashes: cachedPageVisualHashesRef.current.some(Boolean) ? cachedPageVisualHashesRef.current : undefined,
        canonicalMemoDigits: extractCanonicalMemoDigits(ingestForm.memoNo || ''),
        contentSignature: cachedContentSignatureRef.current || undefined
      },
      vaultList,
      pendingDocs
    );

    const activeDup: DuplicateMatchInfo | null = aiDuplicateMatch
      ? aiDuplicateMatch
      : dupCheck.isDuplicate && dupCheck.matchedDoc
      ? {
          isDuplicate: true,
          matchedId: dupCheck.matchedDoc.id,
          matchedTitle: dupCheck.matchedDoc.title,
          matchedMemoNo: dupCheck.matchedDoc.memoNo,
          matchedDocDate: dupCheck.matchedDoc.docDate,
          location: dupCheck.location,
          similarityPercent: dupCheck.similarityPercent,
          matchedPageNumber: dupCheck.matchedPageNumber,
          matchedTotalPages: dupCheck.matchedTotalPages,
          incomingPageNumber: dupCheck.incomingPageNumber,
          reason: dupCheck.reason || 'শিরোনাম বা স্মারক নম্বর পূর্ববর্তী নথির সাথে মিলে গেছে।'
        }
      : null;

    if (activeDup && !ignoreSingleDuplicate) {
      if (!aiDuplicateMatch) setAiDuplicateMatch(activeDup);
      setIngestError(
        isUploaderMode
          ? `⚠️ এই ডকুমেন্টটি পূর্বেই আপলোড করা হয়েছে (পূর্বের শিরোনাম: "${activeDup.matchedTitle}")। উপরের সতর্কবার্তা কার্ড থেকে "পাশাপাশি দেখুন", "বাতিল করুন" অথবা "এডমিনের অনুমোদনের জন্য পাঠান" বেছে নিন।`
          : `⚠️ এই ডকুমেন্টটি পূর্বেই আপলোড করা হয়েছে (পূর্বের শিরোনাম: "${activeDup.matchedTitle}")। উপরের সতর্কবার্তা কার্ড থেকে "বাতিল করুন", "পূর্বের নথি আপডেট করুন" অথবা "আলাদা নথি হিসেবে আপলোড করুন" বেছে নিন।`
      );
      setIsSubmittingIngest(false);
      return;
    }

    let pendingDoc: PendingDoc | null = null;
    let publishedVaultDoc: any = null;
    let inMemoryDataUrl = '';

    if (rawSelectedFile) {
      try {
        const toDataUrl = (f: File) => new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.readAsDataURL(f);
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = error => reject(error);
        });

        inMemoryDataUrl = cachedFileDataUrlRef.current || (await toDataUrl(rawSelectedFile));
        const fileBase64 = inMemoryDataUrl.includes(',') ? inMemoryDataUrl.split(',')[1] : inMemoryDataUrl;
        const computedFileHash = cachedFileHashRef.current || (await computeFileContentHash(inMemoryDataUrl));
        const computedPageVisualHashes =
          cachedPageVisualHashesRef.current.some(Boolean)
            ? cachedPageVisualHashesRef.current
            : await computeAllPdfPageVisualHashes(inMemoryDataUrl, rawSelectedFile.type);
        const computedVisualHash =
          cachedVisualHashRef.current ||
          computedPageVisualHashes.find(Boolean) ||
          (await computeVisualPerceptualHash(inMemoryDataUrl, rawSelectedFile.type));
        const computedPageCount =
          cachedPageCountRef.current ||
          (await getDocumentPageCount(inMemoryDataUrl, rawSelectedFile.type)) ||
          (computedPageVisualHashes.length > 0 ? computedPageVisualHashes.length : undefined);
        const canonDigits = extractCanonicalMemoDigits(ingestForm.memoNo.trim());

        let savedToSupabaseOnServer = false;
        const alreadyCheckedByAi = Boolean(aiSuccessMessage);
        const isChallengeForUploader = Boolean(isUploaderMode && ignoreSingleDuplicate);

        const data = await uploadToArchiveWithSmartRetry(
          {
            fileBase64,
            fileName: rawSelectedFile.name,
            mimeType: rawSelectedFile.type,
            archiveId: cleanId,
            fileHash: computedFileHash || undefined,
            visualHash: computedVisualHash || undefined,
            pageVisualHashes: computedPageVisualHashes.some(Boolean) ? computedPageVisualHashes : undefined,
            pageCount: computedPageCount || undefined,
            canonicalMemoDigits: canonDigits || undefined,
            contentSignature: cachedContentSignatureRef.current || undefined,
            title: ingestForm.title.trim(),
            category: ingestForm.category || 'সার্কুলার',
            authority: ingestForm.authority.trim() || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
            memoNo: ingestForm.memoNo.trim(),
            docDate: ingestForm.docDate || '',
            description: ingestForm.description.trim(),
            source: 'WhatsApp / Mobile Upload',
            senderName: isUploaderMode ? cleanUploaderEmail || 'আপলোডার' : 'এডমিন ইনজেস্ট',
            autoAnalyze: false,
            savePendingOnServer: !isUploaderMode || isChallengeForUploader,
            publishDirectToVault: isUploaderMode && !isChallengeForUploader,
            isDuplicateChallenge: isChallengeForUploader,
            ...(isChallengeForUploader && singleDuplicateChallengeReason.trim()
              ? { duplicateChallengeReason: singleDuplicateChallengeReason.trim() }
              : {}),
            ...(isChallengeForUploader && activeDup
              ? {
                  matchedExistingDocId: activeDup.matchedId || undefined,
                  matchedExistingTitle: activeDup.matchedTitle || undefined,
                  matchedExistingMemoNo: activeDup.matchedMemoNo || undefined,
                  matchedExistingDocDate: activeDup.matchedDocDate || undefined,
                  matchedDuplicateReason: activeDup.reason || undefined
                }
              : {}),
            existingDocs: ignoreSingleDuplicate || alreadyCheckedByAi ? undefined : buildExistingDocsPayload(),
            ignoreDuplicate: ignoreSingleDuplicate
          },
          {
            maxAttempts: 5,
            onAttemptChange: (attempt, _max, label) => {
              if (attempt > 1) {
                setDirectServerNotice(`🔄 Archive.org আপলোড: ${label}`);
              }
            }
          }
        );

        setDirectServerNotice(null);

        if (data.duplicateDetected && data.duplicateInfo) {
          setAiDuplicateMatch(data.duplicateInfo);
          setIgnoreSingleDuplicate(false);
          setIngestError(
            `⚠️ এই ডকুমেন্টটি পূর্বেই আপলোড করা হয়েছে (পূর্বের শিরোনাম: "${data.duplicateInfo.matchedTitle}")। উপরের কার্ড থেকে করণীয় নির্বাচন করুন।`
          );
          setIsSubmittingIngest(false);
          return;
        }
        if (!data.success || !data.uploadedToArchive) {
          throw new Error(data.error || "Archive.org-এ ফাইল আপলোড সম্পন্ন হয়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।");
        }

        savedToSupabaseOnServer = Boolean(data.savedToSupabaseOnServer);

        if (data.publishedToVault && data.vaultDocument) {
          const { fileData: _omitVaultFileData, ...cleanVault } = data.vaultDocument;
          publishedVaultDoc = {
            ...cleanVault,
            archiveId: data.archiveId || cleanVault.archiveId || cleanId,
            archiveUrl: data.archiveUrl || cleanVault.archiveUrl || `https://archive.org/details/${cleanId}`,
            archiveDownloadUrl: data.archiveDownloadUrl || cleanVault.archiveDownloadUrl,
            originalFileName: data.originalFileName || cleanVault.originalFileName || rawSelectedFile.name,
            fileHash: cleanVault.fileHash || computedFileHash || undefined,
            visualHash: cleanVault.visualHash || computedVisualHash || undefined,
            pageVisualHashes:
              Array.isArray(cleanVault.pageVisualHashes) && cleanVault.pageVisualHashes.some(Boolean)
                ? cleanVault.pageVisualHashes
                : computedPageVisualHashes.some(Boolean)
                ? computedPageVisualHashes
                : undefined,
            pageCount: cleanVault.pageCount || computedPageCount || undefined,
            canonicalMemoDigits: cleanVault.canonicalMemoDigits || canonDigits || undefined,
            contentSignature: cleanVault.contentSignature || cachedContentSignatureRef.current || undefined,
            status: 'approved' as const
          };
          await persistVaultDocUpdate(publishedVaultDoc, inMemoryDataUrl || undefined, savedToSupabaseOnServer);
        } else if (data.pendingDocument) {
          const { fileData: _omitFileData, ...cleanPending } = data.pendingDocument;
          pendingDoc = {
            ...cleanPending,
            archiveId: data.archiveId || cleanPending.archiveId || cleanId,
            archiveUrl: data.archiveUrl || cleanPending.archiveUrl || `https://archive.org/details/${cleanId}`,
            archiveDownloadUrl: data.archiveDownloadUrl || cleanPending.archiveDownloadUrl,
            originalFileName: data.originalFileName || cleanPending.originalFileName || rawSelectedFile.name,
            fileHash: cleanPending.fileHash || computedFileHash || undefined,
            visualHash: cleanPending.visualHash || computedVisualHash || undefined,
            pageVisualHashes:
              Array.isArray(cleanPending.pageVisualHashes) && cleanPending.pageVisualHashes.some(Boolean)
                ? cleanPending.pageVisualHashes
                : computedPageVisualHashes.some(Boolean)
                ? computedPageVisualHashes
                : undefined,
            pageCount: cleanPending.pageCount || computedPageCount || undefined,
            canonicalMemoDigits: cleanPending.canonicalMemoDigits || canonDigits || undefined,
            contentSignature: cleanPending.contentSignature || cachedContentSignatureRef.current || undefined,
            cloudSynced: savedToSupabaseOnServer,
            status: 'pending'
          };

          if (inMemoryDataUrl) {
            setSessionPreviewMap(prev => ({ ...prev, [pendingDoc!.id]: inMemoryDataUrl }));
          }

          if (isSupabaseConfigured && !savedToSupabaseOnServer) {
            const supaRes = await saveEntryToSupabase(pendingDoc);
            if (!supaRes.ok) {
              throw new Error(
                `ডকুমেন্টটি Archive.org-এ গেলেও এডমিনের ক্লাউড ডাটাবেজে সংরক্ষিত হয়নি (${supaRes.errorMessage || 'Supabase ত্রুটি'})।`
              );
            }
            pendingDoc.cloudSynced = true;
          }
        } else {
          throw new Error("Archive.org আপলোড উত্তর অসম্পূর্ণ ছিল।");
        }
      } catch (uploadErr: any) {
        setDirectServerNotice(null);
        setIngestError('❌ ' + (uploadErr?.message || 'ফাইলটি Archive.org বা ক্লাউড ডাটাবেজে পাঠানো যায়নি।'));
        setIsSubmittingIngest(false);
        return;
      }
    } else {
      const canonDigits = extractCanonicalMemoDigits(ingestForm.memoNo.trim());
      pendingDoc = {
        id: `pending_doc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        title: ingestForm.title.trim(),
        category: ingestForm.category || 'সার্কুলার',
        archiveId: cleanId,
        archiveUrl: `https://archive.org/details/${cleanId}`,
        docDate: ingestForm.docDate || '',
        memoNo: ingestForm.memoNo.trim(),
        canonicalMemoDigits: canonDigits || undefined,
        authority: ingestForm.authority.trim() || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
        description: ingestForm.description.trim() || 'হোয়াটসঅ্যাপ/মেসেঞ্জার গ্রুপ থেকে সংগৃহীত সার্কুলার।',
        source: ingestForm.source || 'WhatsApp/Messenger',
        senderName: 'এডমিন ইনজেস্ট',
        status: 'pending',
        createdAt: new Date().toISOString()
      };

      if (isSupabaseConfigured) {
        const supaRes = await saveEntryToSupabase(pendingDoc);
        if (!supaRes.ok) {
          setIngestError('❌ ক্লাউড ডাটাবেজে সংরক্ষণ করা যায়নি: ' + (supaRes.errorMessage || 'Supabase ত্রুটি'));
          setIsSubmittingIngest(false);
          return;
        }
        pendingDoc.cloudSynced = true;
      }
    }

    try {
      if (pendingDoc) {
        const updated = [pendingDoc, ...pendingDocs.filter(d => d.id !== pendingDoc!.id)];
        setPendingDocs(updated);
        localStorage.setItem(
          'pending_audit_documents',
          JSON.stringify(stripFileDataFromPendingList(filterVisiblePendingDocs(updated)))
        );
        onPendingCountChange(filterVisiblePendingDocs(updated).length);
      }

      if (publishedVaultDoc) {
        setIngestSuccess(`✅ "${publishedVaultDoc.title}" সফলভাবে মূল ভল্টে যুক্ত হয়েছে!`);
      } else if (isUploaderMode) {
        const submittedTitle = pendingDoc?.title || ingestForm.title.trim();
        setIngestSuccess(
          `⏳ "${submittedTitle}" বর্তমানে এডমিনের অনুমোদনের অপেক্ষায় আছে। এডমিন যাচাই করে অনুমোদন দিলে মূল ভল্টে প্রকাশিত হবে।`
        );
        if (pendingDoc?.cloudSynced === true) {
          setUploaderCelebration({ key: Date.now(), docTitle: submittedTitle });
        }
      } else {
        setIngestSuccess(`"${pendingDoc?.title || ingestForm.title.trim()}" সফলভাবে Archive.org-এ আপলোড ও অপেক্ষমাণ তালিকায় জমা হয়েছে!`);
      }

      setIngestForm({
        title: '',
        category: 'সার্কুলার',
        archiveIdOrLink: '',
        authority: 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
        memoNo: '',
        docDate: '',
        description: '',
        source: 'WhatsApp / Messenger'
      });
      setSelectedFileMeta(null);
      setRawSelectedFile(null);
      cachedFileDataUrlRef.current = '';
      cachedFileHashRef.current = '';
      cachedVisualHashRef.current = '';
      cachedPageVisualHashesRef.current = [];
      cachedPageCountRef.current = undefined;
      cachedContentSignatureRef.current = '';
      setAiSuccessMessage(null);
      setDirectServerNotice(null);
      setAiDuplicateMatch(null);
      setIgnoreSingleDuplicate(false);
      setSingleDuplicateChallengeReason('');

      if (!publishedVaultDoc) {
        if (postSubmitTabTimerRef.current) {
          clearTimeout(postSubmitTabTimerRef.current);
        }
        postSubmitTabTimerRef.current = setTimeout(() => {
          postSubmitTabTimerRef.current = null;
          setIngestSuccess(null);
          if (!isBatchRunningRef.current && batchItemsRef.current.length === 0) {
            setActiveTab('pending');
          }
        }, isUploaderMode ? 1800 : 1000);
      }
    } catch (err: any) {
      setIngestError('সংরক্ষণ করতে সমস্যা হয়েছে: ' + err.message);
    } finally {
      setIsSubmittingIngest(false);
    }
  };

  // Uploader: Escalate single duplicate-flagged file for Admin approval (uploads only on explicit confirmation)
  const handleSubmitSingleDuplicateChallenge = async () => {
    if (!isUploaderMode || !rawSelectedFile || !aiDuplicateMatch || isSubmittingIngest || isDirectServerSending) return;

    setIsSubmittingIngest(true);
    setIngestError(null);
    setIngestSuccess(null);
    setDirectServerNotice('⏳ ডকুমেন্টটি এডমিনের অনুমোদনের জন্য পাঠানো হচ্ছে...');

    try {
      const inMemoryDataUrl = cachedFileDataUrlRef.current || (await readFileAsDataUrl(rawSelectedFile));
      const fileBase64 = inMemoryDataUrl.includes(',') ? inMemoryDataUrl.split(',')[1] : inMemoryDataUrl;
      const computedFileHash = cachedFileHashRef.current || (await computeFileContentHash(inMemoryDataUrl));
      const computedPageVisualHashes = cachedPageVisualHashesRef.current.some(Boolean)
        ? cachedPageVisualHashesRef.current
        : await computeAllPdfPageVisualHashes(inMemoryDataUrl, rawSelectedFile.type);
      const computedVisualHash =
        cachedVisualHashRef.current ||
        computedPageVisualHashes.find(Boolean) ||
        (await computeVisualPerceptualHash(inMemoryDataUrl, rawSelectedFile.type));
      const computedPageCount =
        cachedPageCountRef.current ||
        (await getDocumentPageCount(inMemoryDataUrl, rawSelectedFile.type)) ||
        (computedPageVisualHashes.length > 0 ? computedPageVisualHashes.length : undefined);
      const cleanId =
        extractCleanId(ingestForm.archiveIdOrLink) ||
        `bd_audit_${rawSelectedFile.name.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 25)}_${Date.now()}`;
      const fallbackTitle = rawSelectedFile.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ').trim();
      const canonDigits = extractCanonicalMemoDigits(ingestForm.memoNo.trim());

      const data = await uploadToArchiveWithSmartRetry(
        {
          fileBase64,
          fileName: rawSelectedFile.name,
          mimeType: rawSelectedFile.type,
          archiveId: cleanId,
          fileHash: computedFileHash || undefined,
          visualHash: computedVisualHash || undefined,
          pageVisualHashes: computedPageVisualHashes.some(Boolean) ? computedPageVisualHashes : undefined,
          pageCount: computedPageCount || undefined,
          canonicalMemoDigits: canonDigits || undefined,
          contentSignature: cachedContentSignatureRef.current || undefined,
          title: ingestForm.title.trim() || fallbackTitle,
          category: ingestForm.category || 'সার্কুলার',
          authority: ingestForm.authority.trim() || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
          memoNo: ingestForm.memoNo.trim(),
          docDate: ingestForm.docDate || '',
          description: ingestForm.description.trim() || 'আপলোডার কর্তৃক যাচাইয়ের জন্য প্রেরিত নথি।',
          source: ingestForm.source || 'Uploader Duplicate Challenge',
          senderName: cleanUploaderEmail || 'আপলোডার',
          autoAnalyze: !ingestForm.title.trim(),
          savePendingOnServer: true,
          publishDirectToVault: false,
          isDuplicateChallenge: true,
          duplicateChallengeReason: singleDuplicateChallengeReason.trim(),
          matchedExistingDocId: aiDuplicateMatch.matchedId || undefined,
          matchedExistingTitle: aiDuplicateMatch.matchedTitle || undefined,
          matchedExistingMemoNo: aiDuplicateMatch.matchedMemoNo || undefined,
          matchedExistingDocDate: aiDuplicateMatch.matchedDocDate || undefined,
          matchedDuplicateReason: aiDuplicateMatch.reason || undefined,
          ignoreDuplicate: true
        },
        {
          maxAttempts: 5,
          onAttemptChange: (attempt, _max, label) => {
            if (attempt > 1) {
              setDirectServerNotice(`🔄 এডমিনের অনুমোদনের জন্য পাঠানো হচ্ছে: ${label}`);
            }
          }
        }
      );

      setDirectServerNotice(null);

      if (!data.success || !data.uploadedToArchive || !data.pendingDocument) {
        throw new Error(data.error || 'এডমিনের অনুমোদনের জন্য পাঠানো যায়নি।');
      }

      const { fileData: _omitFileData, ...cleanPending } = data.pendingDocument;
      const pendingDoc: PendingDoc = {
        ...cleanPending,
        archiveId: data.archiveId || cleanPending.archiveId || cleanId,
        archiveUrl: data.archiveUrl || cleanPending.archiveUrl || `https://archive.org/details/${cleanId}`,
        archiveDownloadUrl: data.archiveDownloadUrl || cleanPending.archiveDownloadUrl,
        originalFileName: data.originalFileName || cleanPending.originalFileName || rawSelectedFile.name,
        fileHash: cleanPending.fileHash || computedFileHash || undefined,
        visualHash: cleanPending.visualHash || computedVisualHash || undefined,
        pageVisualHashes:
          Array.isArray(cleanPending.pageVisualHashes) && cleanPending.pageVisualHashes.some(Boolean)
            ? cleanPending.pageVisualHashes
            : computedPageVisualHashes.some(Boolean)
            ? computedPageVisualHashes
            : undefined,
        pageCount: cleanPending.pageCount || computedPageCount || undefined,
        canonicalMemoDigits: cleanPending.canonicalMemoDigits || canonDigits || undefined,
        contentSignature: cleanPending.contentSignature || cachedContentSignatureRef.current || undefined,
        cloudSynced: Boolean(data.savedToSupabaseOnServer),
        status: 'pending'
      };

      if (inMemoryDataUrl) {
        setSessionPreviewMap(prev => ({ ...prev, [pendingDoc.id]: inMemoryDataUrl }));
      }
      if (isSupabaseConfigured && !data.savedToSupabaseOnServer) {
        const supaRes = await saveEntryToSupabase(pendingDoc);
        if (!supaRes.ok) {
          throw new Error(
            `ডকুমেন্টটি এডমিনের ক্লাউড ডাটাবেজে সংরক্ষণ করা যায়নি (${supaRes.errorMessage || 'Supabase ত্রুটি'})।`
          );
        }
        pendingDoc.cloudSynced = true;
      }

      const updated = [pendingDoc, ...pendingDocs.filter(d => d.id !== pendingDoc.id)];
      setPendingDocs(updated);
      localStorage.setItem(
        'pending_audit_documents',
        JSON.stringify(stripFileDataFromPendingList(filterVisiblePendingDocs(updated)))
      );
      onPendingCountChange(filterVisiblePendingDocs(updated).length);

      handleClearSingleSelectedFile();
      setIngestSuccess(
        '⏳ ডকুমেন্টটি বর্তমানে এডমিনের অনুমোদনের অপেক্ষায় আছে। এডমিন যাচাই করে অনুমোদন দিলে মূল ভল্টে দেখা যাবে।'
      );
      if (pendingDoc.cloudSynced === true) {
        setUploaderCelebration({ key: Date.now(), docTitle: pendingDoc.title });
      }
    } catch (err: any) {
      setDirectServerNotice(null);
      setIngestError('❌ পাঠাতে সমস্যা হয়েছে: ' + (err?.message || 'অনুগ্রহ করে পুনরায় চেষ্টা করুন।'));
    } finally {
      setIsSubmittingIngest(false);
    }
  };

  // Replace / Update matched Vault Document directly from Single Ingest duplicate card (Zero duplicate created)
  const handleReplaceVaultDocFromSingle = async () => {
    if (!aiDuplicateMatch || aiDuplicateMatch.location === 'pending' || isReplacingVaultFromSingle) return;
    const matchedDoc = resolveMatchedExistingDoc(aiDuplicateMatch);
    if (!matchedDoc || !matchedDoc.id || matchedDoc.id === '__matched_prev__') {
      setIngestError('পূর্ববর্তী মূল নথির আইডি পাওয়া যায়নি; অপেক্ষমাণ তালিকায় জমা করে প্রতিস্থাপন করুন।');
      return;
    }

    setIsReplacingVaultFromSingle(true);
    setIngestError(null);
    setIngestSuccess(null);
    setDirectServerNotice('🔄 পূর্বের নথির সাথে নিরাপদভাবে আপডেট/প্রতিস্থাপন করা হচ্ছে...');

    try {
      let archiveId = matchedDoc.archiveId || '';
      let archiveUrl = matchedDoc.archiveUrl || '';
      let archiveDownloadUrl = matchedDoc.archiveDownloadUrl || '';
      let originalFileName = matchedDoc.originalFileName || '';
      let fileHash = cachedFileHashRef.current || matchedDoc.fileHash || '';
      let visualHash = cachedVisualHashRef.current || matchedDoc.visualHash || '';
      let pageVisualHashes: string[] | undefined =
        cachedPageVisualHashesRef.current.some(Boolean)
          ? cachedPageVisualHashesRef.current
          : Array.isArray(matchedDoc.pageVisualHashes) && matchedDoc.pageVisualHashes.some(Boolean)
          ? matchedDoc.pageVisualHashes
          : undefined;
      let pageCount: number | undefined =
        cachedPageCountRef.current ||
        (typeof matchedDoc.pageCount === 'number' && matchedDoc.pageCount > 0 ? matchedDoc.pageCount : undefined);
      let previewDataUrl = cachedFileDataUrlRef.current || '';

      if (rawSelectedFile) {
        previewDataUrl = previewDataUrl || (await readFileAsDataUrl(rawSelectedFile));
        const fileBase64 = previewDataUrl.includes(',') ? previewDataUrl.split(',')[1] : previewDataUrl;
        fileHash = cachedFileHashRef.current || (await computeFileContentHash(previewDataUrl));
        const computedPages = cachedPageVisualHashesRef.current.some(Boolean)
          ? cachedPageVisualHashesRef.current
          : await computeAllPdfPageVisualHashes(previewDataUrl, rawSelectedFile.type);
        if (computedPages.some(Boolean)) pageVisualHashes = computedPages;
        const computedPgCount =
          cachedPageCountRef.current ||
          (await getDocumentPageCount(previewDataUrl, rawSelectedFile.type)) ||
          (computedPages.length > 0 ? computedPages.length : undefined);
        if (computedPgCount) pageCount = computedPgCount;
        visualHash =
          cachedVisualHashRef.current ||
          computedPages.find(Boolean) ||
          (await computeVisualPerceptualHash(previewDataUrl, rawSelectedFile.type));
        const cleanId =
          extractCleanId(ingestForm.archiveIdOrLink) ||
          `bd_audit_${rawSelectedFile.name.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 22)}_${Date.now()}`;

        const data = await uploadToArchiveWithSmartRetry(
          {
            fileBase64,
            fileName: rawSelectedFile.name,
            mimeType: rawSelectedFile.type,
            archiveId: cleanId,
            fileHash: fileHash || undefined,
            visualHash: visualHash || undefined,
            pageVisualHashes: pageVisualHashes && pageVisualHashes.some(Boolean) ? pageVisualHashes : undefined,
            pageCount: pageCount || undefined,
            title: ingestForm.title.trim() || matchedDoc.title || rawSelectedFile.name,
            category: ingestForm.category || matchedDoc.category || 'সার্কুলার',
            authority: ingestForm.authority.trim() || matchedDoc.authority || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
            memoNo: ingestForm.memoNo.trim() || matchedDoc.memoNo || '',
            docDate: ingestForm.docDate || matchedDoc.docDate || '',
            description: ingestForm.description.trim() || matchedDoc.description || '',
            source: 'Vault Direct Replace',
            senderName: 'এডমিন প্রতিস্থাপন',
            autoAnalyze: false,
            savePendingOnServer: false,
            ignoreDuplicate: true
          },
          {
            maxAttempts: 5,
            onAttemptChange: (_a, _m, label) => setDirectServerNotice(`🔄 Archive.org আপলোড: ${label}`)
          }
        );

        if (!data.success || !data.uploadedToArchive) {
          throw new Error(data.error || 'Archive.org-এ নতুন ফাইলটি আপলোড করা যায়নি।');
        }
        archiveId = data.archiveId || cleanId;
        archiveUrl = data.archiveUrl || `https://archive.org/details/${cleanId}`;
        archiveDownloadUrl = data.archiveDownloadUrl || archiveDownloadUrl;
        originalFileName = data.originalFileName || rawSelectedFile.name;

        if (data.pendingDocument?.id) {
          fetch('/api/agent/pending-documents', {
            method: 'POST',
            headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ deleteId: data.pendingDocument.id })
          }).catch(() => {});
        }
      }

      const mergedVaultDoc = mergeReplacementDocFields(matchedDoc, {
        id: matchedDoc.id,
        title: ingestForm.title.trim(),
        category: ingestForm.category,
        authority: ingestForm.authority !== 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার' ? ingestForm.authority.trim() : '',
        memoNo: ingestForm.memoNo.trim(),
        docDate: ingestForm.docDate,
        description: ingestForm.description.trim(),
        archiveId,
        archiveUrl,
        archiveDownloadUrl,
        originalFileName,
        fileHash,
        visualHash,
        pageVisualHashes,
        pageCount,
        canonicalMemoDigits: extractCanonicalMemoDigits(ingestForm.memoNo.trim() || matchedDoc.memoNo || ''),
        contentSignature: cachedContentSignatureRef.current || undefined
      });

      await persistVaultDocUpdate(mergedVaultDoc, previewDataUrl || undefined);

      setDirectServerNotice(null);
      setIngestSuccess(`✅ পূর্বের নথি "${mergedVaultDoc.title}" সফলভাবে আপডেট/প্রতিস্থাপন করা হয়েছে (কোনো ডুপ্লিকেট তৈরি হয়নি)!`);
      setIngestForm({
        title: '',
        category: 'সার্কুলার',
        archiveIdOrLink: '',
        authority: 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
        memoNo: '',
        docDate: '',
        description: '',
        source: 'WhatsApp / Messenger'
      });
      handleClearSingleSelectedFile();
    } catch (err: any) {
      setDirectServerNotice(null);
      setIngestError('❌ পূর্বের নথি আপডেট ব্যর্থ: ' + (err?.message || 'আবার চেষ্টা করুন।'));
    } finally {
      setIsReplacingVaultFromSingle(false);
    }
  };

  // Direct 1-Click Server Auto-Process: sends file straight to server for AI + Archive.org + Supabase Pending Queue
  const handleDirectServerAutoIngest = async () => {
    if (!rawSelectedFile || isDirectServerSending || isSubmittingIngest) return;

    if (aiDuplicateMatch && !ignoreSingleDuplicate) {
      setIngestError(
        `⚠️ এই ডকুমেন্টটি পূর্বেই আপলোড করা হয়েছে (পূর্বের শিরোনাম: "${aiDuplicateMatch.matchedTitle}")। ভিন্ন নথি হলে নিচের সতর্কবার্তায় "সতর্কবার্তা উপেক্ষা করে এটি আলাদা নথি হিসেবে আপলোড করুন" বাটনে ক্লিক করে তারপর আবার পাঠান।`
      );
      return;
    }

    // Cancel any ongoing browser-side AI wait immediately
    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
      aiAbortRef.current = null;
    }
    aiRetrySkipRef.current = null;
    setIsAnalyzingAI(false);
    setAiRetryNotice(null);
    setAiWarningMessage(null);
    setIngestError(null);
    setIngestSuccess(null);
    setIsDirectServerSending(true);
    setDirectServerNotice(
      '🚀 ফাইলটি সরাসরি সার্ভারে পাঠানো হচ্ছে... ডুপ্লিকেট যাচাই ও Archive.org-এ আপলোড চলছে।'
    );

    try {
      let dataUrl = cachedFileDataUrlRef.current;
      if (!dataUrl) {
        dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.readAsDataURL(rawSelectedFile);
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = err => reject(err);
        });
        cachedFileDataUrlRef.current = dataUrl;
      }

      const fileBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const fileHash = cachedFileHashRef.current || (await computeFileContentHash(dataUrl));
      cachedFileHashRef.current = fileHash;
      const pageVisualHashes = cachedPageVisualHashesRef.current.some(Boolean)
        ? cachedPageVisualHashesRef.current
        : await computeAllPdfPageVisualHashes(dataUrl, rawSelectedFile.type);
      cachedPageVisualHashesRef.current = pageVisualHashes;
      const visualHash =
        cachedVisualHashRef.current ||
        pageVisualHashes.find(Boolean) ||
        (await computeVisualPerceptualHash(dataUrl, rawSelectedFile.type));
      cachedVisualHashRef.current = visualHash;
      const directPageCount =
        cachedPageCountRef.current ||
        (await getDocumentPageCount(dataUrl, rawSelectedFile.type)) ||
        (pageVisualHashes.length > 0 ? pageVisualHashes.length : undefined);
      cachedPageCountRef.current = directPageCount;

      if (!ignoreSingleDuplicate) {
        const vaultList = Array.isArray(vaultDocuments) && vaultDocuments.length > 0
          ? vaultDocuments
          : JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]');
        const fallbackLocalTitle = rawSelectedFile.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ').trim();
        const preCheckDup = checkIsDuplicate(
          {
            title: ingestForm.title.trim() || fallbackLocalTitle,
            memoNo: ingestForm.memoNo.trim(),
            docDate: ingestForm.docDate || '',
            fileHash,
            visualHash,
            pageVisualHashes: pageVisualHashes.some(Boolean) ? pageVisualHashes : undefined,
            canonicalMemoDigits: extractCanonicalMemoDigits(ingestForm.memoNo.trim()),
            contentSignature: cachedContentSignatureRef.current || undefined
          },
          vaultList,
          pendingDocs
        );
        if (preCheckDup.isDuplicate && preCheckDup.matchedDoc) {
          setDirectServerNotice(null);
          setAiDuplicateMatch({
            isDuplicate: true,
            matchedId: preCheckDup.matchedDoc.id,
            matchedTitle: preCheckDup.matchedDoc.title,
            matchedMemoNo: preCheckDup.matchedDoc.memoNo,
            matchedDocDate: preCheckDup.matchedDoc.docDate,
            location: preCheckDup.location,
            similarityPercent: preCheckDup.similarityPercent,
            matchedPageNumber: preCheckDup.matchedPageNumber,
            matchedTotalPages: preCheckDup.matchedTotalPages,
            incomingPageNumber: preCheckDup.incomingPageNumber,
            reason: preCheckDup.reason || 'পূর্ববর্তী নথির সাথে মিল পাওয়া গেছে।'
          });
          setIngestError(
            `⚠️ এই ডকুমেন্টটি পূর্বেই আপলোড করা হয়েছে (পূর্বের শিরোনাম: "${preCheckDup.matchedDoc.title}")। উপরের কার্ড থেকে করণীয় বেছে নিন।`
          );
          setIsDirectServerSending(false);
          return;
        }
      }

      const cleanId =
        extractCleanId(ingestForm.archiveIdOrLink) ||
        `bd_audit_${rawSelectedFile.name.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 25)}_${Date.now()}`;

      const isChallengeForUploader = Boolean(isUploaderMode && ignoreSingleDuplicate);

      const data = await uploadToArchiveWithSmartRetry(
        {
          fileBase64,
          fileName: rawSelectedFile.name,
          mimeType: rawSelectedFile.type,
          archiveId: cleanId,
          fileHash: fileHash || undefined,
          visualHash: visualHash || undefined,
          pageVisualHashes: pageVisualHashes.some(Boolean) ? pageVisualHashes : undefined,
          pageCount: directPageCount || undefined,
          canonicalMemoDigits: extractCanonicalMemoDigits(ingestForm.memoNo.trim()) || undefined,
          contentSignature: cachedContentSignatureRef.current || undefined,
          title: ingestForm.title.trim() || undefined,
          category: ingestForm.category || undefined,
          authority: ingestForm.authority !== 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার' ? ingestForm.authority.trim() : undefined,
          memoNo: ingestForm.memoNo.trim() || undefined,
          docDate: ingestForm.docDate || undefined,
          description: ingestForm.description.trim() || undefined,
          source: ingestForm.source || 'Direct Server Auto-Ingest',
          senderName: isUploaderMode ? cleanUploaderEmail || 'আপলোডার' : 'এডমিন (অটো-প্রসেস)',
          autoAnalyze: true,
          savePendingOnServer: !isUploaderMode || isChallengeForUploader,
          publishDirectToVault: isUploaderMode && !isChallengeForUploader,
          isDuplicateChallenge: isChallengeForUploader,
          ...(isChallengeForUploader && singleDuplicateChallengeReason.trim()
            ? { duplicateChallengeReason: singleDuplicateChallengeReason.trim() }
            : {}),
          ...(isChallengeForUploader && aiDuplicateMatch
            ? {
                matchedExistingDocId: aiDuplicateMatch.matchedId || undefined,
                matchedExistingTitle: aiDuplicateMatch.matchedTitle || undefined,
                matchedExistingMemoNo: aiDuplicateMatch.matchedMemoNo || undefined,
                matchedExistingDocDate: aiDuplicateMatch.matchedDocDate || undefined,
                matchedDuplicateReason: aiDuplicateMatch.reason || undefined
              }
            : {}),
          existingDocs: ignoreSingleDuplicate ? undefined : buildExistingDocsPayload(),
          ignoreDuplicate: ignoreSingleDuplicate
        },
        {
          maxAttempts: 5,
          onAttemptChange: (_attempt, _max, label) => {
            setDirectServerNotice(`🚀 সরাসরি সার্ভার প্রসেস: ${label}`);
          }
        }
      );

      if (data.duplicateDetected && data.duplicateInfo) {
        setDirectServerNotice(null);
        setAiDuplicateMatch(data.duplicateInfo);
        setIgnoreSingleDuplicate(false);
        if (data.extractedData) {
          setIngestForm(prev => ({
            ...prev,
            title: prev.title || data.extractedData.title || prev.title,
            category: data.extractedData.category || prev.category,
            authority: data.extractedData.authority || prev.authority,
            memoNo: prev.memoNo || data.extractedData.memoNo || prev.memoNo,
            docDate: data.extractedData.docDate || prev.docDate,
            description: prev.description || data.extractedData.description || prev.description,
            archiveIdOrLink: prev.archiveIdOrLink || cleanId
          }));
        }
        return;
      }

      if (!data.success || !data.uploadedToArchive) {
        throw new Error(data.error || 'সার্ভারে অটো-প্রসেস সম্পন্ন হয়নি।');
      }

      let directPublishedVaultDoc: any = null;
      let pendingDoc: PendingDoc | null = null;

      if (data.publishedToVault && data.vaultDocument) {
        const { fileData: _omitVaultFileData, ...cleanVault } = data.vaultDocument;
        directPublishedVaultDoc = {
          ...cleanVault,
          archiveId: data.archiveId || cleanVault.archiveId || cleanId,
          archiveUrl: data.archiveUrl || cleanVault.archiveUrl || `https://archive.org/details/${cleanId}`,
          archiveDownloadUrl: data.archiveDownloadUrl || cleanVault.archiveDownloadUrl,
          originalFileName: data.originalFileName || cleanVault.originalFileName || rawSelectedFile.name,
          fileHash: cleanVault.fileHash || cachedFileHashRef.current || undefined,
          visualHash: cleanVault.visualHash || cachedVisualHashRef.current || undefined,
          pageVisualHashes:
            Array.isArray(cleanVault.pageVisualHashes) && cleanVault.pageVisualHashes.some(Boolean)
              ? cleanVault.pageVisualHashes
              : cachedPageVisualHashesRef.current.some(Boolean)
              ? cachedPageVisualHashesRef.current
              : undefined,
          pageCount: cleanVault.pageCount || directPageCount || undefined,
          status: 'approved' as const
        };
        await persistVaultDocUpdate(directPublishedVaultDoc, dataUrl || undefined, Boolean(data.savedToSupabaseOnServer));
      } else if (data.pendingDocument) {
        const { fileData: _omitFileData, ...cleanPending } = data.pendingDocument;
        pendingDoc = {
          ...cleanPending,
          archiveId: data.archiveId || cleanPending.archiveId || cleanId,
          archiveUrl: data.archiveUrl || cleanPending.archiveUrl || `https://archive.org/details/${cleanId}`,
          archiveDownloadUrl: data.archiveDownloadUrl || cleanPending.archiveDownloadUrl,
          originalFileName: data.originalFileName || cleanPending.originalFileName || rawSelectedFile.name,
          fileHash: cleanPending.fileHash || cachedFileHashRef.current || undefined,
          visualHash: cleanPending.visualHash || cachedVisualHashRef.current || undefined,
          pageVisualHashes:
            Array.isArray(cleanPending.pageVisualHashes) && cleanPending.pageVisualHashes.some(Boolean)
              ? cleanPending.pageVisualHashes
              : cachedPageVisualHashesRef.current.some(Boolean)
              ? cachedPageVisualHashesRef.current
              : undefined,
          pageCount: cleanPending.pageCount || directPageCount || undefined,
          cloudSynced: Boolean(data.savedToSupabaseOnServer),
          status: 'pending'
        };

        if (dataUrl) {
          setSessionPreviewMap(prev => ({ ...prev, [pendingDoc!.id]: dataUrl }));
        }

        if (isSupabaseConfigured && !data.savedToSupabaseOnServer) {
          const supaRes = await saveEntryToSupabase(pendingDoc);
          if (!supaRes.ok) {
            throw new Error(
              `ডকুমেন্টটি এডমিনের ক্লাউড ডাটাবেজে সংরক্ষণ করা যায়নি (${supaRes.errorMessage || 'Supabase ত্রুটি'})।`
            );
          }
          pendingDoc.cloudSynced = true;
        }

        const updated = [pendingDoc, ...pendingDocs.filter(d => d.id !== pendingDoc!.id)];
        setPendingDocs(updated);
        localStorage.setItem(
          'pending_audit_documents',
          JSON.stringify(stripFileDataFromPendingList(filterVisiblePendingDocs(updated)))
        );
        onPendingCountChange(filterVisiblePendingDocs(updated).length);
      } else {
        throw new Error('সার্ভারে অটো-প্রসেস সম্পন্ন হয়নি।');
      }

      setDirectServerNotice(null);
      if (directPublishedVaultDoc) {
        setIngestSuccess(`✅ "${directPublishedVaultDoc.title}" সফলভাবে মূল ভল্টে যুক্ত হয়েছে!`);
      } else if (isUploaderMode) {
        const submittedTitle = pendingDoc?.title || 'ডকুমেন্টটি';
        setIngestSuccess(
          `⏳ "${submittedTitle}" বর্তমানে এডমিনের অনুমোদনের অপেক্ষায় আছে। এডমিন যাচাই করে অনুমোদন দিলে মূল ভল্টে দেখা যাবে।`
        );
        if (pendingDoc?.cloudSynced === true) {
          setUploaderCelebration({ key: Date.now(), docTitle: pendingDoc.title || '' });
        }
      } else {
        setIngestSuccess(
          `✅ "${pendingDoc?.title || 'ডকুমেন্টটি'}" সার্ভার নিজেই Archive.org-এ আপলোড ও অপেক্ষমাণ তালিকায় জমা করেছে!`
        );
      }
      setIngestForm({
        title: '',
        category: 'সার্কুলার',
        archiveIdOrLink: '',
        authority: 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
        memoNo: '',
        docDate: '',
        description: '',
        source: 'WhatsApp / Messenger'
      });
      setSelectedFileMeta(null);
      setRawSelectedFile(null);
      cachedFileDataUrlRef.current = '';
      cachedFileHashRef.current = '';
      cachedVisualHashRef.current = '';
      cachedPageVisualHashesRef.current = [];
      cachedPageCountRef.current = undefined;
      cachedContentSignatureRef.current = '';
      setAiSuccessMessage(null);
      setAiDuplicateMatch(null);
      setIgnoreSingleDuplicate(false);
      setSingleDuplicateChallengeReason('');

      if (!directPublishedVaultDoc) {
        if (postSubmitTabTimerRef.current) {
          clearTimeout(postSubmitTabTimerRef.current);
        }
        postSubmitTabTimerRef.current = setTimeout(() => {
          postSubmitTabTimerRef.current = null;
          setIngestSuccess(null);
          if (!isBatchRunningRef.current && batchItemsRef.current.length === 0) {
            setActiveTab('pending');
          }
        }, isUploaderMode ? 1800 : 1200);
      }
    } catch (err: any) {
      setDirectServerNotice(null);
      setIngestError('❌ সরাসরি সার্ভার প্রসেস ব্যর্থ: ' + (err?.message || 'আবার চেষ্টা করুন।'));
    } finally {
      setIsDirectServerSending(false);
    }
  };

  // Sequential Batch Processor for Multi-File Selection (5-file Auto-Lots + 45s Cooldown + Wake Lock + Serial Lock)
  const runBatchUploadQueue = async (
    itemsToProcess: BatchQueueItem[],
    forceIgnoreIds?: Set<string>
  ) => {
    if (itemsToProcess.length === 0) return;
    if (batchItemsRef.current.length === 0) {
      batchItemsRef.current = itemsToProcess;
    }
    const LOT_SIZE = 5;
    const LOT_COOLDOWN_SEC = 45;

    const attemptedLocalIds = new Set<string>(itemsToProcess.map(it => it.localId));
    batchAbortRef.current = false;
    isBatchRunningRef.current = true;
    setIsBatchRunning(true);
    setSerialCheckResult(null);
    setIsCheckingSerialPages(false);
    setIngestError(null);
    setIngestSuccess(null);

    const preBatchExistingDocsPayload = buildExistingDocsPayload();
    const preBatchPendingSnapshot = [...pendingDocsRef.current];
    let preBatchVaultSnapshot: any[] = [];
    if (Array.isArray(vaultDocuments) && vaultDocuments.length > 0) {
      preBatchVaultSnapshot = vaultDocuments;
    } else {
      try {
        preBatchVaultSnapshot = JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]');
      } catch (e) {}
    }

    // Multi-layer Keep-Awake Engine:
    // 1. Synchronous hidden looping Canvas->Video stream + silent AudioContext (started inside user gesture BEFORE await)
    // 2. Hardened Screen Wake Lock API with 'release' listener & 10s periodic re-acquire heartbeat
    let wakeLockSentinel: any = null;
    let keepAliveVideo: HTMLVideoElement | null = null;
    let keepAliveStream: MediaStream | null = null;
    let keepAliveCanvasTimer: ReturnType<typeof setInterval> | null = null;
    let keepAliveAudioCtx: AudioContext | null = null;
    let keepAliveVideoPlaying = false;
    let wakeLockHeartbeatTimer: ReturnType<typeof setInterval> | null = null;

    const updateWakeLockUiState = () => {
      const sentinelActive = Boolean(wakeLockSentinel && !wakeLockSentinel.released);
      setIsWakeLockActive(sentinelActive || keepAliveVideoPlaying);
    };

    const startSilentMediaKeepAlive = () => {
      if (typeof document === 'undefined') return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d');
        let frameTick = 0;
        const drawTick = () => {
          if (!ctx) return;
          frameTick = (frameTick + 1) % 2;
          ctx.fillStyle = frameTick === 0 ? '#010101' : '#020202';
          ctx.fillRect(0, 0, 16, 16);
        };
        drawTick();
        keepAliveCanvasTimer = setInterval(drawTick, 500);

        const capFn = (canvas as any).captureStream || (canvas as any).mozCaptureStream;
        if (typeof capFn === 'function') {
          keepAliveStream = capFn.call(canvas, 2);
          const video = document.createElement('video');
          video.muted = true;
          video.loop = true;
          video.playsInline = true;
          video.setAttribute('playsinline', '');
          video.setAttribute('webkit-playsinline', '');
          (video as any).disableRemotePlayback = true;
          video.srcObject = keepAliveStream;
          video.style.cssText =
            'position:fixed;bottom:0;right:0;width:1px;height:1px;opacity:0.001;pointer-events:none;z-index:-1;';
          document.body.appendChild(video);
          keepAliveVideo = video;
          const playPromise = video.play();
          if (playPromise && typeof playPromise.then === 'function') {
            playPromise
              .then(() => {
                keepAliveVideoPlaying = true;
                updateWakeLockUiState();
              })
              .catch(() => {
                keepAliveVideoPlaying = false;
              });
          } else {
            keepAliveVideoPlaying = !video.paused;
            updateWakeLockUiState();
          }
        }
      } catch (e) {}

      try {
        const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const audioCtx: AudioContext = new AudioCtx();
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.frequency.value = 1;
          gain.gain.value = 0.0001;
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start();
          if (audioCtx.state === 'suspended') {
            void audioCtx.resume().catch(() => {});
          }
          keepAliveAudioCtx = audioCtx;
        }
      } catch (e) {}
    };

    // Start synchronously before any await so browser preserves user-click media gesture permission
    startSilentMediaKeepAlive();

    const requestWakeLock = async () => {
      try {
        if (wakeLockSentinel && !wakeLockSentinel.released) {
          updateWakeLockUiState();
          return;
        }
        if (typeof navigator !== 'undefined' && 'wakeLock' in navigator && (navigator as any).wakeLock?.request) {
          const sentinel = await (navigator as any).wakeLock.request('screen');
          wakeLockSentinel = sentinel;
          if (sentinel && typeof sentinel.addEventListener === 'function') {
            sentinel.addEventListener('release', () => {
              if (wakeLockSentinel === sentinel) {
                wakeLockSentinel = null;
              }
              updateWakeLockUiState();
              if (!batchAbortRef.current && document.visibilityState === 'visible') {
                setTimeout(() => {
                  if (!batchAbortRef.current && document.visibilityState === 'visible') {
                    void requestWakeLock();
                  }
                }, 400);
              }
            });
          }
          updateWakeLockUiState();
        }
      } catch (e) {
        updateWakeLockUiState();
      }
    };

    const ensureKeepAwake = () => {
      if (batchAbortRef.current) return;
      if (document.visibilityState === 'visible') {
        if (!wakeLockSentinel || wakeLockSentinel.released) {
          void requestWakeLock();
        }
        if (keepAliveVideo && keepAliveVideo.paused) {
          void keepAliveVideo
            .play()
            .then(() => {
              keepAliveVideoPlaying = true;
              updateWakeLockUiState();
            })
            .catch(() => {});
        }
        if (keepAliveAudioCtx && keepAliveAudioCtx.state === 'suspended') {
          void keepAliveAudioCtx.resume().catch(() => {});
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        ensureKeepAwake();
      }
    };
    const handleWindowWakeInteraction = () => {
      ensureKeepAwake();
    };

    await requestWakeLock();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleWindowWakeInteraction);
      window.addEventListener('pointerdown', handleWindowWakeInteraction, { passive: true });
      wakeLockHeartbeatTimer = setInterval(ensureKeepAwake, 10000);
    }

    const sleepAbortable = async (ms: number) => {
      const step = 500;
      let elapsed = 0;
      while (elapsed < ms && !batchAbortRef.current) {
        await new Promise(resolve => setTimeout(resolve, Math.min(step, ms - elapsed)));
        elapsed += step;
      }
    };

    const updateItem = (localId: string, patch: Partial<BatchQueueItem>) => {
      const base = batchItemsRef.current.length > 0 ? batchItemsRef.current : itemsToProcess;
      const next = base.map(it => (it.localId === localId ? { ...it, ...patch } : it));
      batchItemsRef.current = next;
      setBatchItems(next);
    };

    let consecutiveArchiveFailures = 0;
    const syncedUploaderPendingTitles: string[] = [];

    const waitWithCircuitCountdown = async (
      seconds: number,
      lotIdx: number,
      totalLots: number,
      lotRangeLabel: string,
      buildMsg: (sec: number) => string,
      targetToUpdate?: BatchQueueItem
    ) => {
      for (let sec = seconds; sec > 0 && !batchAbortRef.current; sec--) {
        const msg = buildMsg(sec);
        setBatchLotStatus({
          currentLot: lotIdx + 1,
          totalLots,
          cooldownRemainingSec: sec,
          lotRangeLabel,
          customStatusMessage: msg
        });
        if (targetToUpdate) {
          updateItem(targetToUpdate.localId, {
            status: 'uploading',
            statusText: msg
          });
        }
        await sleepAbortable(1000);
      }
      if (batchAbortRef.current && targetToUpdate) {
        updateItem(targetToUpdate.localId, {
          status: targetToUpdate.status === 'uploading' ? 'queued' : targetToUpdate.status,
          statusText: undefined
        });
      }
    };

    const processPass = async (passItems: BatchQueueItem[]): Promise<BatchQueueItem[]> => {
      const pendingTargets = passItems.filter(target => {
        const shouldForceIgnore = Boolean(forceIgnoreIds?.has(target.localId));
        if (target.status === 'done') return false;
        if (target.status === 'duplicate' && !shouldForceIgnore) return false;
        return true;
      });
      if (pendingTargets.length === 0) return [];

      const totalLots = Math.ceil(pendingTargets.length / LOT_SIZE);
      const transientFailed: BatchQueueItem[] = [];

      for (let lotIdx = 0; lotIdx < totalLots; lotIdx++) {
        if (batchAbortRef.current) break;
        const lotStart = lotIdx * LOT_SIZE;
        const lotItems = pendingTargets.slice(lotStart, lotStart + LOT_SIZE);
        const lotRangeLabel = `${toBengaliDigits(lotStart + 1)}–${toBengaliDigits(lotStart + lotItems.length)}`;

        setBatchLotStatus({
          currentLot: lotIdx + 1,
          totalLots,
          cooldownRemainingSec: 0,
          lotRangeLabel
        });

        for (let i = 0; i < lotItems.length; i++) {
          const target = lotItems[i];
          const globalIndex = lotStart + i;
          const shouldForceIgnore = Boolean(forceIgnoreIds?.has(target.localId));
          const isSerialItem = target.uploadMode === 'serial';
          const isMergedPdfItem = target.uploadMode === 'merged_pdf';
          if (batchAbortRef.current) break;

          // অপেক্ষমাণ অবস্থায় এডমিন এই আইটেমটি তালিকা থেকে সরিয়ে থাকলে সেটি বাদ দিন
          const liveTargetSnapshot = batchItemsRef.current.find(it => it.localId === target.localId);
          if (!liveTargetSnapshot || liveTargetSnapshot.status === 'done') continue;

          updateItem(target.localId, {
            status: 'uploading',
            statusText: 'ফাইল প্রস্তুত করা হচ্ছে...',
            error: undefined
          });

          let extracted = target.extractedData;
          let pageCue: PageSequenceCue | null | undefined = target.pageCue;
          let resolvedTitle = target.title;
          let isPermanentFailure = false;
          let hadRateLimit = false;
          let preparedParts = target.preparedParts;
          const completedPartIndices = new Set<number>(target.completedPartIndices || []);

          try {
            if (!preparedParts || preparedParts.length === 0) {
              preparedParts = await prepareFileForUpload(target.file, (msg) => {
                updateItem(target.localId, { statusText: msg });
              });
              if (batchAbortRef.current) {
                updateItem(target.localId, { status: 'queued', statusText: undefined, preparedParts });
                break;
              }
              if (preparedParts.length === 1 && preparedParts[0].wasCompressed) {
                const origKb = (target.file.size / 1024).toFixed(1);
                const finalKb = (preparedParts[0].finalSizeBytes / 1024).toFixed(1);
                updateItem(target.localId, {
                  sizeLabel: `${origKb} KB → ${finalKb} KB (কমপ্রেসড)`,
                  preparedParts
                });
              } else if (preparedParts.length > 1) {
                const origKb = (target.file.size / 1024).toFixed(1);
                updateItem(target.localId, {
                  sizeLabel: `${origKb} KB (${toBengaliDigits(preparedParts.length)} পর্বে বিভক্ত)`,
                  preparedParts
                });
              } else {
                updateItem(target.localId, { preparedParts });
              }
            }

            const totalParts = preparedParts.length;
            let lastCreatedPending: PendingDoc | null = null;
            let lastCreatedVaultDoc: any | null = null;
            let lastCreatedWasChallenge = false;
            let markedDuplicate = false;

            for (let pIdx = 0; pIdx < totalParts; pIdx++) {
              const part = preparedParts[pIdx];
              if (completedPartIndices.has(pIdx)) continue;
              if (batchAbortRef.current) break;

              const partSuffixLabel =
                totalParts > 1
                  ? ` (পর্ব ${toBengaliDigits(pIdx + 1)}/${toBengaliDigits(totalParts)})`
                  : '';

              const dataUrl = part.dataUrl;
              const fileBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
              const partFileHash =
                (pIdx === 0 && target.fileHash) || (await computeFileContentHash(dataUrl));
              const detectedMime = part.mimeType;
              let partPageVisualHashes: string[] = [];
              if (pIdx === 0 && Array.isArray(target.pageVisualHashes) && target.pageVisualHashes.some(Boolean)) {
                partPageVisualHashes = target.pageVisualHashes;
              } else {
                partPageVisualHashes = await computeAllPdfPageVisualHashes(dataUrl, detectedMime);
              }
              const partVisualHash =
                (pIdx === 0 && target.visualHash) || partPageVisualHashes.find(Boolean) || '';
              if (partVisualHash && partPageVisualHashes.length === 0) {
                partPageVisualHashes = [partVisualHash];
              }
              const partPageCount =
                (totalParts === 1 && pIdx === 0 ? target.pageCount : undefined) ||
                (await getDocumentPageCount(dataUrl, detectedMime)) ||
                (partPageVisualHashes.length > 0 ? partPageVisualHashes.length : undefined);
              const uniqueSuffix = `${Date.now()}_${globalIndex}_p${pIdx + 1}_${Math.random().toString(36).slice(2, 6)}`;
              const cleanId = `bd_audit_${part.file.name.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 22)}_${uniqueSuffix}`;
              const preFallbackTitle = target.file.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ').trim() || 'সরকারি সার্কুলার';

              const existingPayloadForPart = isSerialItem ? preBatchExistingDocsPayload : buildExistingDocsPayload();
              let vaultListForCheck: any[] = preBatchVaultSnapshot;
              let pendingListForPartCheck: any[] = preBatchPendingSnapshot;
              if (!isSerialItem) {
                if (Array.isArray(vaultDocuments) && vaultDocuments.length > 0) {
                  vaultListForCheck = vaultDocuments;
                } else {
                  try {
                    vaultListForCheck = JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]');
                  } catch (e) {}
                }
                pendingListForPartCheck = pendingDocsRef.current;
              }

              // ধাপ ১: একক PDF (merged_pdf) সহ সব মোডের জন্য পূর্ণাঙ্গ AI ও পৃষ্ঠা-ভিত্তিক ডুপ্লিকেট যাচাই
              if (pIdx === 0 && !shouldForceIgnore) {
                // ফাইল-হ্যাশ ও প্রতি-পাতার ভিজ্যুয়াল হ্যাশ দিয়ে তাৎক্ষণিক ডুপ্লিকেট প্রি-চেক
                if (partFileHash || partVisualHash || partPageVisualHashes.some(Boolean)) {
                  const fastHashDup = checkIsDuplicate(
                    {
                      title: target.title || preFallbackTitle,
                      fileHash: partFileHash,
                      visualHash: partVisualHash,
                      pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined
                    },
                    vaultListForCheck,
                    pendingListForPartCheck,
                    undefined,
                    { isSerialMode: isSerialItem }
                  );
                  if (fastHashDup.isDuplicate && fastHashDup.matchedDoc) {
                    updateItem(target.localId, {
                      status: 'duplicate',
                      statusText: undefined,
                      title: extracted?.title || target.title || preFallbackTitle,
                      fileHash: partFileHash,
                      visualHash: partVisualHash,
                      pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined,
                      duplicateInfo: {
                        isDuplicate: true,
                        matchedId: fastHashDup.matchedDoc.id,
                        matchedTitle: fastHashDup.matchedDoc.title,
                        matchedMemoNo: fastHashDup.matchedDoc.memoNo,
                        matchedDocDate: fastHashDup.matchedDoc.docDate,
                        location: fastHashDup.location,
                        similarityPercent: fastHashDup.similarityPercent,
                        matchedPageNumber: fastHashDup.matchedPageNumber,
                        matchedTotalPages: fastHashDup.matchedTotalPages,
                        incomingPageNumber: fastHashDup.incomingPageNumber,
                        reason: fastHashDup.reason || 'হুবহু একই ফাইল (SHA-256 / ভিজ্যুয়াল হ্যাশ) পূর্ববর্তী নথির সাথে মিলে গেছে।'
                      },
                      extractedData: extracted,
                      pageCue: pageCue ?? null,
                      preparedParts
                    });
                    markedDuplicate = true;
                    break;
                  }
                }

                if (!extracted) {
                  updateItem(target.localId, { statusText: '🤖 AI পড়ছে...' });
                  const aiRes = await analyzeDocumentWithAI({
                    fileBase64: dataUrl,
                    fileName: part.file.name,
                    mimeType: detectedMime,
                    visualHash: partVisualHash || undefined,
                    pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined,
                    existingDocs: existingPayloadForPart,
                    extractPageCue: isSerialItem
                  });

                  if (batchAbortRef.current) {
                    updateItem(target.localId, {
                      status: 'queued',
                      statusText: undefined,
                      preparedParts,
                      fileHash: partFileHash,
                      visualHash: partVisualHash,
                      pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined
                    });
                    break;
                  }

                  if (aiRes.pageCue) {
                    pageCue = aiRes.pageCue;
                  }

                  if (aiRes.data) {
                    extracted = {
                      title: aiRes.data.title,
                      category: aiRes.data.category,
                      authority: aiRes.data.authority,
                      memoNo: aiRes.data.memoNo,
                      docDate: aiRes.data.docDate,
                      description: aiRes.data.description,
                      contentSignature: aiRes.data.contentSignature
                    };
                  }

                  if (aiRes.duplicateMatch && aiRes.duplicateMatch.isDuplicate) {
                    updateItem(target.localId, {
                      status: 'duplicate',
                      statusText: undefined,
                      title: extracted?.title || target.title,
                      fileHash: partFileHash,
                      visualHash: partVisualHash,
                      pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined,
                      canonicalMemoDigits: extractCanonicalMemoDigits(extracted?.memoNo || '') || undefined,
                      contentSignature: extracted?.contentSignature || undefined,
                      duplicateInfo: aiRes.duplicateMatch,
                      extractedData: extracted,
                      pageCue: pageCue ?? null,
                      preparedParts
                    });
                    markedDuplicate = true;
                    break;
                  }
                }

                // Rule-based & Full-Vault backup duplicate check (AI ব্যর্থ হলেও fallback শিরোনাম + fileHash + pageVisualHashes দিয়ে অবশ্যই চলবে!)
                const candidateBaseTitle = (extracted?.title && extracted.title.trim()) || target.title || preFallbackTitle;
                const candidateCanonMemo = extractCanonicalMemoDigits(extracted?.memoNo || '');
                const candidateSignature = buildContentSignatureText(extracted?.contentSignature);
                const serialTaggedTitle =
                  isSerialItem && target.serialPosition && candidateBaseTitle
                    ? `${candidateBaseTitle} [অংশ ${toBengaliDigits(target.serialPosition)}/${toBengaliDigits(target.serialTotal || 1)}]`
                    : candidateBaseTitle;

                let ruleDup = checkIsDuplicate(
                  {
                    title: candidateBaseTitle,
                    memoNo: extracted?.memoNo,
                    docDate: extracted?.docDate,
                    fileHash: partFileHash,
                    visualHash: partVisualHash,
                    pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined,
                    canonicalMemoDigits: candidateCanonMemo,
                    contentSignature: candidateSignature
                  },
                  vaultListForCheck,
                  pendingListForPartCheck,
                  undefined,
                  { isSerialMode: isSerialItem }
                );
                if (!ruleDup.isDuplicate && isSerialItem && target.serialPosition && candidateBaseTitle) {
                  ruleDup = checkIsDuplicate(
                    {
                      title: serialTaggedTitle,
                      memoNo: extracted?.memoNo,
                      docDate: extracted?.docDate,
                      fileHash: partFileHash,
                      visualHash: partVisualHash,
                      pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined,
                      canonicalMemoDigits: candidateCanonMemo,
                      contentSignature: candidateSignature
                    },
                    vaultListForCheck,
                    pendingListForPartCheck,
                    undefined,
                    { isSerialMode: true }
                  );
                }
                if (ruleDup.isDuplicate && ruleDup.matchedDoc) {
                  updateItem(target.localId, {
                    status: 'duplicate',
                    statusText: undefined,
                    title: candidateBaseTitle,
                    fileHash: partFileHash,
                    visualHash: partVisualHash,
                    pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined,
                    canonicalMemoDigits: candidateCanonMemo || undefined,
                    contentSignature: candidateSignature || undefined,
                    duplicateInfo: {
                      isDuplicate: true,
                      matchedId: ruleDup.matchedDoc.id,
                      matchedTitle: ruleDup.matchedDoc.title,
                      matchedMemoNo: ruleDup.matchedDoc.memoNo,
                      matchedDocDate: ruleDup.matchedDoc.docDate,
                      location: ruleDup.location,
                      similarityPercent: ruleDup.similarityPercent,
                      matchedPageNumber: ruleDup.matchedPageNumber,
                      matchedTotalPages: ruleDup.matchedTotalPages,
                      incomingPageNumber: ruleDup.incomingPageNumber,
                      reason: ruleDup.reason || 'শিরোনাম, স্মারক বা ফাইল কন্টেন্ট পূর্ববর্তী নথির সাথে মিলে গেছে।'
                    },
                    extractedData: extracted,
                    pageCue: pageCue ?? null,
                    preparedParts
                  });
                  markedDuplicate = true;
                  break;
                }

                // ধাপ ২ ও ৩: সম্পূর্ণ ভল্টে ফাজি + ভিজ্যুয়াল বর্ডারলাইন + সিগনেচার + এআই ভিশন যাচাই
                if (!markedDuplicate && (candidateBaseTitle || extracted?.memoNo || partFileHash || partVisualHash || partPageVisualHashes.some(Boolean))) {
                  const fullVaultDup = await verifyFullVaultDuplicateClient({
                    extractedTitle: candidateBaseTitle,
                    currentTitle: serialTaggedTitle,
                    memoNo: extracted?.memoNo,
                    docDate: extracted?.docDate,
                    category: extracted?.category,
                    authority: extracted?.authority,
                    fileHash: partFileHash,
                    visualHash: partVisualHash,
                    pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined,
                    canonicalMemoDigits: candidateCanonMemo,
                    contentSignature: candidateSignature,
                    isSerialMode: isSerialItem,
                    existingDocs: existingPayloadForPart,
                    fileBase64: dataUrl,
                    fileName: part.file.name,
                    mimeType: detectedMime,
                    onPhaseChange: (phaseMsg) => {
                      if (!batchAbortRef.current) {
                        updateItem(target.localId, { statusText: phaseMsg });
                      }
                    }
                  });
                  if (batchAbortRef.current) {
                    updateItem(target.localId, {
                      status: 'queued',
                      statusText: undefined,
                      preparedParts,
                      fileHash: partFileHash,
                      visualHash: partVisualHash,
                      pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined
                    });
                    break;
                  }
                  if (fullVaultDup && fullVaultDup.isDuplicate) {
                    updateItem(target.localId, {
                      status: 'duplicate',
                      statusText: undefined,
                      title: candidateBaseTitle,
                      fileHash: partFileHash,
                      visualHash: partVisualHash,
                      pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined,
                      canonicalMemoDigits: candidateCanonMemo || undefined,
                      contentSignature: candidateSignature || undefined,
                      duplicateInfo: fullVaultDup,
                      extractedData: extracted,
                      pageCue: pageCue ?? null,
                      preparedParts
                    });
                    markedDuplicate = true;
                    break;
                  }
                }
              } else if (pIdx > 0 && !shouldForceIgnore && (partFileHash || partVisualHash || partPageVisualHashes.some(Boolean))) {
                const partSplitDup = checkIsDuplicate(
                  {
                    fileHash: partFileHash,
                    visualHash: partVisualHash,
                    pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined
                  },
                  vaultListForCheck,
                  pendingListForPartCheck,
                  undefined,
                  { isSerialMode: isSerialItem }
                );
                if (partSplitDup.isDuplicate && partSplitDup.matchedDoc) {
                  updateItem(target.localId, {
                    status: 'duplicate',
                    statusText: undefined,
                    title: extracted?.title || target.title || preFallbackTitle,
                    fileHash: partFileHash,
                    visualHash: partVisualHash,
                    pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined,
                    duplicateInfo: {
                      isDuplicate: true,
                      matchedId: partSplitDup.matchedDoc.id,
                      matchedTitle: partSplitDup.matchedDoc.title,
                      matchedMemoNo: partSplitDup.matchedDoc.memoNo,
                      matchedDocDate: partSplitDup.matchedDoc.docDate,
                      location: partSplitDup.location,
                      similarityPercent: partSplitDup.similarityPercent,
                      matchedPageNumber: partSplitDup.matchedPageNumber,
                      matchedTotalPages: partSplitDup.matchedTotalPages,
                      incomingPageNumber: partSplitDup.incomingPageNumber,
                      reason: partSplitDup.reason || 'বিভক্ত PDF পর্বের পাতা পূর্ববর্তী নথির সাথে মিলে গেছে।'
                    },
                    extractedData: extracted,
                    pageCue: pageCue ?? null,
                    preparedParts
                  });
                  markedDuplicate = true;
                  break;
                }
              } else if (pIdx === 0 && shouldForceIgnore && isMergedPdfItem && !extracted) {
                updateItem(target.localId, { statusText: '🤖 AI পড়ছে...' });
                const aiOverrideRes = await analyzeDocumentWithAI({
                  fileBase64: dataUrl,
                  fileName: part.file.name,
                  mimeType: detectedMime,
                  visualHash: partVisualHash || undefined,
                  existingDocs: undefined,
                  extractPageCue: false
                });
                if (batchAbortRef.current) {
                  updateItem(target.localId, {
                    status: 'queued',
                    statusText: undefined,
                    preparedParts,
                    fileHash: partFileHash,
                    visualHash: partVisualHash,
                    pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined
                  });
                  break;
                }
                if (aiOverrideRes.data) {
                  extracted = {
                    title: aiOverrideRes.data.title,
                    category: aiOverrideRes.data.category,
                    authority: aiOverrideRes.data.authority,
                    memoNo: aiOverrideRes.data.memoNo,
                    docDate: aiOverrideRes.data.docDate,
                    description: aiOverrideRes.data.description,
                    contentSignature: aiOverrideRes.data.contentSignature
                  };
                }
              }

              if (batchAbortRef.current) {
                updateItem(target.localId, { status: 'queued', statusText: undefined, extractedData: extracted, preparedParts });
                break;
              }

              const fallbackTitle = target.file.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ').trim() || 'সরকারি সার্কুলার';
              const rawBaseTitle = (extracted?.title && extracted.title.trim()) || target.title || fallbackTitle;
              const serialTag =
                isSerialItem && target.serialPosition
                  ? ` [অংশ ${toBengaliDigits(target.serialPosition)}/${toBengaliDigits(target.serialTotal || 1)}]`
                  : '';
              const baseTitle =
                serialTag && !rawBaseTitle.includes('[অংশ ')
                  ? `${rawBaseTitle}${serialTag}`
                  : rawBaseTitle;
              resolvedTitle = `${baseTitle}${partSuffixLabel}`;

              // Serial Lock mode: keep each part inside this item's locked 5-second slot so 1->N order never breaks
              let partLockedCreatedAt = target.lockedCreatedAt;
              if (isSerialItem && target.lockedCreatedAt && pIdx > 0) {
                const slotMs = Date.parse(target.lockedCreatedAt);
                if (!isNaN(slotMs)) {
                  partLockedCreatedAt = new Date(slotMs - pIdx * 400).toISOString();
                }
              }

              const partCanonMemo = extractCanonicalMemoDigits(extracted?.memoNo || '');
              const partSignature = buildContentSignatureText(extracted?.contentSignature);

              const isChallengeForUploader = Boolean(isUploaderMode && shouldForceIgnore);
              const batchChallengeNote = (batchChallengeReasons[target.localId] || '').trim();

              // ধাপ ২: Archive.org-এ আপলোড (কনজেস্টেড মোডে ৩ বার, সাধারণ মোডে ৫ বার নিরাপদ চেষ্টা ও প্রি-রিকভারি)
              const data = await uploadToArchiveWithSmartRetry(
                {
                  fileBase64,
                  fileName: part.file.name,
                  mimeType: detectedMime,
                  archiveId: cleanId,
                  fileHash: partFileHash || undefined,
                  visualHash: partVisualHash || undefined,
                  pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined,
                  pageCount: partPageCount || undefined,
                  canonicalMemoDigits: partCanonMemo || undefined,
                  contentSignature: partSignature || undefined,
                  title: resolvedTitle,
                  category: extracted?.category || 'সার্কুলার',
                  authority: extracted?.authority || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
                  memoNo: extracted?.memoNo || '',
                  docDate: extracted?.docDate || '',
                  description: extracted?.description?.trim() || '',
                  source: ingestForm.source || 'Batch Multi-Upload',
                  senderName: isUploaderMode
                    ? cleanUploaderEmail || 'আপলোডার'
                    : isSerialItem
                    ? 'এডমিন (সিরিয়াল ব্যাচ)'
                    : 'এডমিন (ব্যাচ অটো-প্রসেস)',
                  autoAnalyze: false,
                  savePendingOnServer: !isUploaderMode || isChallengeForUploader,
                  publishDirectToVault: isUploaderMode && !isChallengeForUploader,
                  ...(isChallengeForUploader
                    ? {
                        isDuplicateChallenge: true,
                        duplicateChallengeReason: batchChallengeNote,
                        matchedExistingDocId: target.duplicateInfo?.matchedId || undefined,
                        matchedExistingTitle: target.duplicateInfo?.matchedTitle || undefined,
                        matchedExistingMemoNo: target.duplicateInfo?.matchedMemoNo || undefined,
                        matchedExistingDocDate: target.duplicateInfo?.matchedDocDate || undefined,
                        matchedDuplicateReason: target.duplicateInfo?.reason || undefined
                      }
                    : {}),
                  existingDocs: shouldForceIgnore || Boolean(extracted) ? undefined : existingPayloadForPart,
                  ignoreDuplicate: shouldForceIgnore,
                  ...(partLockedCreatedAt ? { createdAt: partLockedCreatedAt } : {})
                },
                {
                  maxAttempts: consecutiveArchiveFailures >= 1 ? 3 : 5,
                  congestedMode: consecutiveArchiveFailures >= 1,
                  shouldStop: () => batchAbortRef.current,
                  onAttemptChange: (_attempt, _max, label) => {
                    updateItem(target.localId, { statusText: totalParts > 1 ? `${partSuffixLabel.trim()}: ${label}` : label });
                  }
                }
              );

              if (data.rateLimited || data.timedOut) {
                hadRateLimit = true;
              }

              if (!shouldForceIgnore && data.duplicateDetected && data.duplicateInfo) {
                updateItem(target.localId, {
                  status: 'duplicate',
                  statusText: undefined,
                  title: data.extractedData?.title || baseTitle,
                  fileHash: partFileHash,
                  visualHash: partVisualHash,
                  pageVisualHashes: partPageVisualHashes.some(Boolean) ? partPageVisualHashes : undefined,
                  duplicateInfo: data.duplicateInfo,
                  extractedData: data.extractedData || extracted,
                  preparedParts
                });
                markedDuplicate = true;
                break;
              }

              if (
                !data.success ||
                !data.uploadedToArchive ||
                (!data.pendingDocument && !(data.publishedToVault && data.vaultDocument))
              ) {
                isPermanentFailure = Boolean(data.isPermanentError);
                throw new Error(data.error || 'Archive.org-এ আপলোড সম্পন্ন হয়নি।');
              }

              if (data.publishedToVault && data.vaultDocument) {
                const { fileData: _omitVaultFileData, ...cleanVault } = data.vaultDocument;
                const vaultDoc = {
                  ...cleanVault,
                  archiveId: data.archiveId || cleanVault.archiveId || cleanId,
                  archiveUrl: data.archiveUrl || cleanVault.archiveUrl || `https://archive.org/details/${cleanId}`,
                  archiveDownloadUrl: data.archiveDownloadUrl || cleanVault.archiveDownloadUrl,
                  originalFileName: data.originalFileName || cleanVault.originalFileName || part.file.name,
                  fileHash: cleanVault.fileHash || partFileHash || undefined,
                  visualHash: cleanVault.visualHash || partVisualHash || undefined,
                  pageVisualHashes:
                    Array.isArray(cleanVault.pageVisualHashes) && cleanVault.pageVisualHashes.some(Boolean)
                      ? cleanVault.pageVisualHashes
                      : partPageVisualHashes.some(Boolean)
                      ? partPageVisualHashes
                      : undefined,
                  pageCount: cleanVault.pageCount || partPageCount || undefined,
                  canonicalMemoDigits: cleanVault.canonicalMemoDigits || partCanonMemo || undefined,
                  contentSignature: cleanVault.contentSignature || partSignature || undefined,
                  createdAt: partLockedCreatedAt || cleanVault.createdAt,
                  status: 'approved' as const
                };

                if (dataUrl) {
                  setSessionPreviewMap(prev => ({ ...prev, [vaultDoc.id]: dataUrl }));
                }
                await persistVaultDocUpdate(vaultDoc, dataUrl || undefined, Boolean(data.savedToSupabaseOnServer && !partLockedCreatedAt));

                completedPartIndices.add(pIdx);
                lastCreatedVaultDoc = vaultDoc;
                updateItem(target.localId, {
                  completedPartIndices: Array.from(completedPartIndices)
                });
              } else if (data.pendingDocument) {
                const { fileData: _omitFileData, ...cleanPending } = data.pendingDocument;
                const pendingDoc: PendingDoc = {
                  ...cleanPending,
                  archiveId: data.archiveId || cleanPending.archiveId || cleanId,
                  archiveUrl: data.archiveUrl || cleanPending.archiveUrl || `https://archive.org/details/${cleanId}`,
                  archiveDownloadUrl: data.archiveDownloadUrl || cleanPending.archiveDownloadUrl,
                  originalFileName: data.originalFileName || cleanPending.originalFileName || part.file.name,
                  fileHash: cleanPending.fileHash || partFileHash || undefined,
                  visualHash: cleanPending.visualHash || partVisualHash || undefined,
                  pageVisualHashes:
                    Array.isArray(cleanPending.pageVisualHashes) && cleanPending.pageVisualHashes.some(Boolean)
                      ? cleanPending.pageVisualHashes
                      : partPageVisualHashes.some(Boolean)
                      ? partPageVisualHashes
                      : undefined,
                  pageCount: cleanPending.pageCount || partPageCount || undefined,
                  canonicalMemoDigits: cleanPending.canonicalMemoDigits || partCanonMemo || undefined,
                  contentSignature: cleanPending.contentSignature || partSignature || undefined,
                  createdAt: partLockedCreatedAt || cleanPending.createdAt,
                  cloudSynced: Boolean(data.savedToSupabaseOnServer && !partLockedCreatedAt),
                  status: 'pending'
                };

                if (dataUrl) {
                  setSessionPreviewMap(prev => ({ ...prev, [pendingDoc.id]: dataUrl }));
                }

                if (isSupabaseConfigured && (!data.savedToSupabaseOnServer || Boolean(partLockedCreatedAt))) {
                  const supaRes = await saveEntryToSupabase(pendingDoc);
                  if (!supaRes.ok) {
                    throw new Error(
                      `এডমিনের ক্লাউড ডাটাবেজে সংরক্ষণ করা যায়নি (${supaRes.errorMessage || 'Supabase ত্রুটি'})।`
                    );
                  }
                  pendingDoc.cloudSynced = true;
                }

                const nextPending = [pendingDoc, ...pendingDocsRef.current.filter(d => d.id !== pendingDoc.id)].sort(
                  (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                );
                pendingDocsRef.current = nextPending;
                setPendingDocs(nextPending);
                try {
                  localStorage.setItem(
                    'pending_audit_documents',
                    JSON.stringify(stripFileDataFromPendingList(filterVisiblePendingDocs(nextPending)))
                  );
                } catch (e) {}
                onPendingCountChange(filterVisiblePendingDocs(nextPending).length);

                completedPartIndices.add(pIdx);
                lastCreatedPending = pendingDoc;
                if (isChallengeForUploader) {
                  lastCreatedWasChallenge = true;
                }
                updateItem(target.localId, {
                  completedPartIndices: Array.from(completedPartIndices)
                });
              }

              // একাধিক পর্বের মাঝে Archive.org-সেফ বিরতি
              if (!batchAbortRef.current && pIdx < totalParts - 1) {
                if (data.rateLimited || data.timedOut) {
                  for (let sec = 20; sec > 0 && !batchAbortRef.current; sec--) {
                    updateItem(target.localId, {
                      statusText: `Archive.org কুলডাউন (${toBengaliDigits(sec)} সে.) শেষে পরবর্তী পর্ব...`
                    });
                    await sleepAbortable(1000);
                  }
                } else {
                  await sleepAbortable(3200);
                }
              }
            }

            if (markedDuplicate) {
              consecutiveArchiveFailures = 0;
              continue;
            }
            if (batchAbortRef.current) {
              continue;
            }

            if (lastCreatedPending || lastCreatedVaultDoc) {
              consecutiveArchiveFailures = 0;
              const doneDocTitle =
                lastCreatedPending?.title || lastCreatedVaultDoc?.title || target.title || '';
              if (isUploaderMode && lastCreatedPending && lastCreatedPending.cloudSynced === true) {
                syncedUploaderPendingTitles.push(doneDocTitle);
              }
              const doneArchiveId =
                lastCreatedPending?.archiveId || lastCreatedVaultDoc?.archiveId || '';
              if (lastCreatedWasChallenge) {
                setBatchChallengeReasons(prev => {
                  const next = { ...prev };
                  delete next[target.localId];
                  return next;
                });
              }
              if (lastCreatedVaultDoc && !lastCreatedPending) {
                if (lastCreatedWasChallenge) {
                  setBatchChallengeReasons(prev => {
                    const next = { ...prev };
                    delete next[target.localId];
                    return next;
                  });
                }
                removeApprovedFromBatchQueue({ localId: target.localId, archiveId: doneArchiveId });
                setIngestSuccess(`✅ "${doneDocTitle || target.file.name}" মূল ভল্টে অনুমোদিত ও যুক্ত হয়েছে।`);
              } else {
                updateItem(target.localId, {
                  status: 'done',
                  statusText: isUploaderMode
                    ? lastCreatedVaultDoc && !lastCreatedWasChallenge
                      ? 'সরাসরি মূল ভল্টে যুক্ত হয়েছে'
                      : 'এডমিনের অনুমোদনের অপেক্ষায় আছে'
                    : undefined,
                  title:
                    totalParts > 1
                      ? `${(extracted?.title && extracted.title.trim()) || target.title || doneDocTitle} (${toBengaliDigits(totalParts)} পর্ব সম্পন্ন)`
                      : doneDocTitle,
                  archiveId: doneArchiveId,
                  duplicateInfo: undefined,
                  extractedData: extracted,
                  pageCue: pageCue ?? null,
                  preparedParts: undefined,
                  completedPartIndices: Array.from(completedPartIndices)
                });
              }
            }
          } catch (err: any) {
            const errMsg = err?.message || 'আপলোড ব্যর্থ হয়েছে';
            const lowerErr = errMsg.toLowerCase();
            if (
              lowerErr.includes('503') ||
              lowerErr.includes('429') ||
              lowerErr.includes('504') ||
              lowerErr.includes('408') ||
              lowerErr.includes('502') ||
              lowerErr.includes('timeout') ||
              lowerErr.includes('সাড়া পাওয়া যায়নি') ||
              lowerErr.includes('সাময়িকভাবে ব্যস্ত') ||
              lowerErr.includes('বেশি অনুরোধ') ||
              lowerErr.includes('অতিরিক্ত চাপ') ||
              lowerErr.includes('slowdown') ||
              lowerErr.includes('reduce your request rate') ||
              lowerErr.includes('rate limit') ||
              lowerErr.includes('too many requests')
            ) {
              hadRateLimit = true;
            }
            if (hadRateLimit) {
              consecutiveArchiveFailures += 1;
            }
            const failedItem: BatchQueueItem = {
              ...target,
              status: 'error',
              statusText: undefined,
              title: resolvedTitle || target.title,
              extractedData: extracted,
              pageCue: pageCue ?? null,
              preparedParts,
              completedPartIndices: Array.from(completedPartIndices),
              error: errMsg
            };
            updateItem(target.localId, {
              status: 'error',
              statusText: undefined,
              title: resolvedTitle || target.title,
              extractedData: extracted,
              pageCue: pageCue ?? null,
              preparedParts,
              completedPartIndices: Array.from(completedPartIndices),
              error: errMsg
            });
            if (!isPermanentFailure && !batchAbortRef.current) {
              transientFailed.push(failedItem);
            }
          }

          // Archive.org-সেফ বিরতি (ম্যানুয়ালি না থামানো পর্যন্ত কাজ চলতে থাকবে)
          const nextPendingInPass = pendingTargets[globalIndex + 1];
          if (!batchAbortRef.current && nextPendingInPass) {
            if (hadRateLimit) {
              const cooldownSec =
                consecutiveArchiveFailures >= 3 ? 120 : consecutiveArchiveFailures === 2 ? 90 : 30;
              await waitWithCircuitCountdown(
                cooldownSec,
                lotIdx,
                totalLots,
                lotRangeLabel,
                (sec) =>
                  consecutiveArchiveFailures >= 2
                    ? `Archive.org সার্ভার বর্তমানে ধীর/ব্যস্ত — ${toBengaliDigits(sec)} সে. বিরতি শেষে সংযোগ যাচাই করে পরবর্তী ফাইল চলবে...`
                    : `Archive.org সুরক্ষায় ${toBengaliDigits(sec)} সে. কুলডাউন শেষে পরবর্তী ফাইল শুরু হবে...`,
                nextPendingInPass
              );
              if (!batchAbortRef.current) {
                updateItem(nextPendingInPass.localId, {
                  status: 'uploading',
                  statusText: 'Archive.org সার্ভারের সাড়া যাচাই করা হচ্ছে...'
                });
                const probe = await checkArchiveReachability();
                if (!probe.reachable && !batchAbortRef.current && consecutiveArchiveFailures >= 2) {
                  await waitWithCircuitCountdown(
                    60,
                    lotIdx,
                    totalLots,
                    lotRangeLabel,
                    (sec) =>
                      `Archive.org এখনও ধীর — আরও ${toBengaliDigits(sec)} সে. অপেক্ষা শেষে পুনরায় চেষ্টা চলবে...`,
                    nextPendingInPass
                  );
                }
              }
            } else if (i < lotItems.length - 1) {
              await sleepAbortable(3500);
            }
          }
        }

        // ৫টি ফাইলের দল (Lot) শেষ হলে পরের দলের আগে ৪৫ সেকেন্ড Archive.org-সেফ লট কুলডাউন
        if (!batchAbortRef.current && lotIdx < totalLots - 1) {
          const nextLotFirst = pendingTargets[lotStart + LOT_SIZE];
          for (let sec = LOT_COOLDOWN_SEC; sec > 0 && !batchAbortRef.current; sec--) {
            setBatchLotStatus({
              currentLot: lotIdx + 1,
              totalLots,
              cooldownRemainingSec: sec,
              lotRangeLabel
            });
            if (nextLotFirst) {
              updateItem(nextLotFirst.localId, {
                status: 'uploading',
                statusText: `দল ${toBengaliDigits(lotIdx + 1)}/${toBengaliDigits(totalLots)} শেষ — পরের ৫টির আগে বিরতি (${toBengaliDigits(sec)} সে.)...`
              });
            }
            await sleepAbortable(1000);
          }
          if (batchAbortRef.current && nextLotFirst) {
            updateItem(nextLotFirst.localId, {
              status: nextLotFirst.status === 'uploading' ? 'queued' : nextLotFirst.status,
              statusText: undefined
            });
          }
        }
      }

      return transientFailed;
    };

    const runAutoRecoveryPass = async (initialFailed: BatchQueueItem[]) => {
      let failedToRecover = initialFailed.filter(item =>
        batchItemsRef.current.some(live => live.localId === item.localId && live.status !== 'done' && live.status !== 'duplicate')
      );
      let recoveryRound = 1;

      while (failedToRecover.length > 0 && !batchAbortRef.current) {
        const waitSec = recoveryRound === 1 ? (consecutiveArchiveFailures >= 2 ? 90 : 45) : 120;
        for (let sec = waitSec; sec > 0 && !batchAbortRef.current; sec--) {
          const countdownMsg = `Archive.org স্বাভাবিক হতে ${toBengaliDigits(sec)} সে. বিরতি — স্বয়ংক্রিয় পুনঃচেষ্টা (রাউন্ড ${toBengaliDigits(recoveryRound)})...`;
          setBatchLotStatus({
            currentLot: 1,
            totalLots: 1,
            cooldownRemainingSec: sec,
            lotRangeLabel: `${toBengaliDigits(failedToRecover.length)}টি`,
            customStatusMessage: countdownMsg
          });
          failedToRecover.forEach(item => {
            if (batchItemsRef.current.some(live => live.localId === item.localId && live.status !== 'done')) {
              updateItem(item.localId, {
                status: 'uploading',
                statusText: countdownMsg
              });
            }
          });
          await sleepAbortable(1000);
        }

        if (batchAbortRef.current) {
          failedToRecover.forEach(item => {
            if (batchItemsRef.current.some(live => live.localId === item.localId)) {
              updateItem(item.localId, {
                status: 'error',
                statusText: undefined
              });
            }
          });
          return;
        }

        const probe = await checkArchiveReachability();
        if (!probe.reachable && !batchAbortRef.current) {
          for (let sec = 45; sec > 0 && !batchAbortRef.current; sec--) {
            const probeMsg = `Archive.org সাড়া যাচাই শেষে আরও ${toBengaliDigits(sec)} সে. নিরাপদ বিরতি (রাউন্ড ${toBengaliDigits(recoveryRound)})...`;
            setBatchLotStatus({
              currentLot: 1,
              totalLots: 1,
              cooldownRemainingSec: sec,
              lotRangeLabel: `${toBengaliDigits(failedToRecover.length)}টি`,
              customStatusMessage: probeMsg
            });
            failedToRecover.forEach(item => {
              if (batchItemsRef.current.some(live => live.localId === item.localId && live.status !== 'done')) {
                updateItem(item.localId, {
                  status: 'uploading',
                  statusText: probeMsg
                });
              }
            });
            await sleepAbortable(1000);
          }
          if (batchAbortRef.current) {
            failedToRecover.forEach(item => {
              if (batchItemsRef.current.some(live => live.localId === item.localId)) {
                updateItem(item.localId, {
                  status: 'error',
                  statusText: undefined
                });
              }
            });
            return;
          }
        }

        const activeRetryItems = failedToRecover.filter(item =>
          batchItemsRef.current.some(live => live.localId === item.localId && live.status !== 'done' && live.status !== 'duplicate')
        );
        if (activeRetryItems.length === 0) break;

        failedToRecover = await processPass(activeRetryItems);
        failedToRecover = failedToRecover.filter(item =>
          batchItemsRef.current.some(live => live.localId === item.localId && live.status !== 'done' && live.status !== 'duplicate')
        );
        recoveryRound += 1;
      }
    };

    try {
      // রাউন্ড ১: ৫টি করে অটো-লটে সব ফাইল প্রসেস করা (ব্যর্থ ফাইল থাকলে ম্যানুয়ালি না থামানো পর্যন্ত স্বয়ংক্রিয় পুনঃচেষ্টা চলবে)
      const failedInitial = await processPass(itemsToProcess);
      await runAutoRecoveryPass(failedInitial);

      // চলমান আপলোডের মাঝখানে এডমিন নতুন ডকুমেন্ট যুক্ত করলে একটির পর একটি স্বয়ংক্রিয়ভাবে চালানো (Auto-Queue Drain)
      while (!batchAbortRef.current) {
        const newlyQueued = batchItemsRef.current.filter(
          it => it.status === 'queued' && !attemptedLocalIds.has(it.localId)
        );
        if (newlyQueued.length === 0) break;
        newlyQueued.forEach(it => attemptedLocalIds.add(it.localId));

        for (let sec = 3; sec > 0 && !batchAbortRef.current; sec--) {
          setBatchLotStatus({
            currentLot: 1,
            totalLots: 1,
            cooldownRemainingSec: sec,
            lotRangeLabel: `${toBengaliDigits(newlyQueued.length)}টি`,
            customStatusMessage: `সারিতে নতুন যুক্ত ${toBengaliDigits(newlyQueued.length)}টি ডকুমেন্ট ${toBengaliDigits(sec)} সে. পর স্বয়ংক্রিয়ভাবে শুরু হচ্ছে...`
          });
          await sleepAbortable(1000);
        }
        if (batchAbortRef.current) break;

        const extraFailed = await processPass(newlyQueued);
        await runAutoRecoveryPass(extraFailed);
      }

      if (isUploaderMode && syncedUploaderPendingTitles.length > 0) {
        setUploaderCelebration({
          key: Date.now(),
          docTitle:
            syncedUploaderPendingTitles.length === 1
              ? syncedUploaderPendingTitles[0]
              : `${toBengaliDigits(syncedUploaderPendingTitles.length)}টি ডকুমেন্ট`
        });
      }
    } finally {
      if (wakeLockHeartbeatTimer) {
        clearInterval(wakeLockHeartbeatTimer);
        wakeLockHeartbeatTimer = null;
      }
      if (keepAliveCanvasTimer) {
        clearInterval(keepAliveCanvasTimer);
        keepAliveCanvasTimer = null;
      }
      if (keepAliveVideo) {
        try {
          keepAliveVideo.pause();
          keepAliveVideo.srcObject = null;
          keepAliveVideo.remove();
        } catch (e) {}
        keepAliveVideo = null;
      }
      if (keepAliveStream) {
        try {
          keepAliveStream.getTracks().forEach(t => t.stop());
        } catch (e) {}
        keepAliveStream = null;
      }
      if (keepAliveAudioCtx) {
        try {
          void keepAliveAudioCtx.close();
        } catch (e) {}
        keepAliveAudioCtx = null;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleWindowWakeInteraction);
        window.removeEventListener('pointerdown', handleWindowWakeInteraction);
      }
      if (batchAbortRef.current) {
        const cleaned = batchItemsRef.current.map(it =>
          it.status === 'uploading'
            ? { ...it, status: (it.error ? 'error' : 'queued') as BatchItemStatus, statusText: undefined }
            : it
        );
        batchItemsRef.current = cleaned;
        setBatchItems(cleaned);
      }
      setBatchLotStatus(null);
      setIsWakeLockActive(false);
      if (wakeLockSentinel) {
        try {
          await wakeLockSentinel.release();
        } catch (e) {}
        wakeLockSentinel = null;
      }
      isBatchRunningRef.current = false;
      setIsBatchRunning(false);
    }

    if (!batchAbortRef.current) {
      await runSerialMissingPageCheck(batchItemsRef.current);
    }
  };

  // সিরিয়াল লক মোডে আপলোডের আগে সিরিয়াল ওপরে/নিচে সাজানো
  const moveSerialBatchItem = (idx: number, direction: -1 | 1) => {
    if (isBatchRunning) return;
    const base = batchItemsRef.current.length > 0 ? batchItemsRef.current : batchItems;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= base.length) return;
    const a = base[idx];
    const b = base[targetIdx];
    if (!a || !b || a.status !== 'queued' || b.status !== 'queued') return;
    const next = [...base];
    next[idx] = {
      ...b,
      serialPosition: a.serialPosition,
      lockedCreatedAt: a.lockedCreatedAt
    };
    next[targetIdx] = {
      ...a,
      serialPosition: b.serialPosition,
      lockedCreatedAt: b.lockedCreatedAt
    };
    batchItemsRef.current = next;
    setBatchItems(next);
  };

  // ব্যর্থ বা বাদ পড়া কোনো নির্দিষ্ট সিরিয়াল নম্বরের জায়গায় ম্যানুয়ালি নতুন ফাইল বসিয়ে আপলোড
  const handleManualReplaceBatchItem = (localId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isBatchRunning) return;
    const base = batchItemsRef.current.length > 0 ? batchItemsRef.current : batchItems;
    const existingItem = base.find(it => it.localId === localId);
    if (!existingItem) return;

    const replacedItem: BatchQueueItem = {
      ...existingItem,
      file,
      sizeLabel: `${(file.size / 1024).toFixed(1)} KB`,
      status: 'queued',
      statusText: undefined,
      title: undefined,
      archiveId: undefined,
      error: undefined,
      duplicateInfo: undefined,
      preparedParts: undefined,
      completedPartIndices: [],
      pageCue: undefined,
      extractedData: undefined
    };

    const next = base.map(it => (it.localId === localId ? replacedItem : it));
    batchItemsRef.current = next;
    setBatchItems(next);
    void runBatchUploadQueue([replacedItem]);
  };

  const removeApprovedFromBatchQueue = (match: {
    localId?: string;
    archiveId?: string;
    fileHash?: string;
  }) => {
    const base = batchItemsRef.current.length > 0 ? batchItemsRef.current : batchItems;
    if (base.length === 0) return;
    const targetArchiveId = match.archiveId ? String(match.archiveId).trim() : '';
    const next = base.filter(it => {
      if (match.localId && it.localId === match.localId) return false;
      if (it.status === 'done') {
        if (targetArchiveId && it.archiveId && String(it.archiveId).trim() === targetArchiveId) return false;
        if (match.fileHash && it.fileHash && it.fileHash === match.fileHash) return false;
      }
      return true;
    });
    if (next.length === base.length) return;
    batchItemsRef.current = next;
    setBatchItems(next);
    setBatchPreScanProgress(prev =>
      prev ? { ...prev, total: next.length, dupCount: next.filter(it => it.status === 'duplicate').length } : null
    );
    if (next.length === 0) {
      batchPreScanAbortRef.current = true;
      setBatchPreScanProgress(null);
      setBatchUploadMode(null);
      setSerialCheckResult(null);
      setIsCheckingSerialPages(false);
    }
  };

  const handleRemoveBatchItem = (localId: string) => {
    const base = batchItemsRef.current.length > 0 ? batchItemsRef.current : batchItems;
    const targetToRemove = base.find(it => it.localId === localId);
    if (!targetToRemove) return;
    if (isBatchRunning && (targetToRemove.status === 'uploading' || targetToRemove.status === 'done')) return;
    const nextRaw = base.filter(it => it.localId !== localId);
    const next = nextRaw.map(it =>
      it.status === 'duplicate' && it.duplicateInfo?.matchSource === 'batch_intra' && it.duplicateInfo?.matchedId === localId
        ? { ...it, status: 'queued' as BatchItemStatus, duplicateInfo: undefined }
        : it
    );
    batchItemsRef.current = next;
    setBatchItems(next);
    setBatchPreScanProgress(prev =>
      prev ? { ...prev, total: next.length, dupCount: next.filter(it => it.status === 'duplicate').length } : null
    );
    if (next.length === 0) {
      batchPreScanAbortRef.current = true;
      setBatchPreScanProgress(null);
      setBatchUploadMode(null);
      setSerialCheckResult(null);
      setIsCheckingSerialPages(false);
    }
  };

  const handleRemoveAllDuplicateBatchItems = () => {
    if (isBatchRunning) return;
    const base = batchItemsRef.current.length > 0 ? batchItemsRef.current : batchItems;
    const next = base.filter(it => it.status !== 'duplicate');
    batchItemsRef.current = next;
    setBatchItems(next);
    setBatchPreScanProgress(prev => (prev ? { ...prev, total: next.length, dupCount: 0 } : null));
    if (next.length === 0) {
      batchPreScanAbortRef.current = true;
      setBatchPreScanProgress(null);
      setBatchUploadMode(null);
    }
  };

  const handleReplaceVaultDocFromBatchItem = async (item: BatchQueueItem) => {
    if (isBatchRunning || replacingBatchItemId || !item.duplicateInfo || item.duplicateInfo.location === 'pending') return;
    const matchedDoc = resolveMatchedExistingDoc(item.duplicateInfo);
    if (!matchedDoc || !matchedDoc.id || matchedDoc.id === '__matched_prev__') {
      setIngestError('পূর্ববর্তী মূল নথির আইডি পাওয়া যায়নি; অপেক্ষমাণ তালিকায় জমা করে প্রতিস্থাপন করুন।');
      return;
    }

    setReplacingBatchItemId(item.localId);
    setIngestError(null);
    const updateBatchItemState = (patch: Partial<BatchQueueItem>) => {
      const next = (batchItemsRef.current.length > 0 ? batchItemsRef.current : batchItems).map(it =>
        it.localId === item.localId ? { ...it, ...patch } : it
      );
      batchItemsRef.current = next;
      setBatchItems(next);
    };

    try {
      updateBatchItemState({ status: 'uploading', statusText: 'পূর্বের নথি আপডেট/প্রতিস্থাপন চলছে...' });
      const dataUrl = item.preparedParts?.[0]?.dataUrl || (await readFileAsDataUrl(item.file));
      const fileBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const mimeType =
        item.preparedParts?.[0]?.mimeType ||
        item.file.type ||
        (item.file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
      const fileHash = item.fileHash || (await computeFileContentHash(dataUrl));
      const pageVisualHashes =
        Array.isArray(item.pageVisualHashes) && item.pageVisualHashes.some(Boolean)
          ? item.pageVisualHashes
          : await computeAllPdfPageVisualHashes(dataUrl, mimeType);
      const visualHash =
        item.visualHash ||
        pageVisualHashes.find(Boolean) ||
        (await computeVisualPerceptualHash(dataUrl, mimeType));
      const itemPageCount =
        item.pageCount ||
        (await getDocumentPageCount(dataUrl, mimeType)) ||
        (pageVisualHashes.length > 0 ? pageVisualHashes.length : undefined);
      const cleanId =
        `bd_audit_${item.file.name.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 22)}_${Date.now()}`;

      const data = await uploadToArchiveWithSmartRetry(
        {
          fileBase64,
          fileName: item.file.name,
          mimeType,
          archiveId: cleanId,
          fileHash: fileHash || undefined,
          visualHash: visualHash || undefined,
          pageVisualHashes: pageVisualHashes.some(Boolean) ? pageVisualHashes : undefined,
          pageCount: itemPageCount || undefined,
          title: item.extractedData?.title || item.title || matchedDoc.title || item.file.name,
          category: item.extractedData?.category || matchedDoc.category || 'সার্কুলার',
          authority: item.extractedData?.authority || matchedDoc.authority || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
          memoNo: item.extractedData?.memoNo || matchedDoc.memoNo || '',
          docDate: item.extractedData?.docDate || matchedDoc.docDate || '',
          description: item.extractedData?.description || matchedDoc.description || '',
          source: 'Vault Batch Replace',
          senderName: 'এডমিন প্রতিস্থাপন',
          autoAnalyze: !item.extractedData?.title,
          savePendingOnServer: false,
          ignoreDuplicate: true
        },
        {
          maxAttempts: 5,
          onAttemptChange: (_a, _m, label) => updateBatchItemState({ statusText: label })
        }
      );

      if (!data.success || !data.uploadedToArchive) {
        throw new Error(data.error || 'Archive.org-এ আপলোড সম্পন্ন হয়নি।');
      }

      if (data.pendingDocument?.id) {
        fetch('/api/agent/pending-documents', {
          method: 'POST',
          headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ deleteId: data.pendingDocument.id })
        }).catch(() => {});
      }

      const ext = data.extractedData || item.extractedData || {};
      const mergedVaultDoc = mergeReplacementDocFields(matchedDoc, {
        id: matchedDoc.id,
        title: ext.title || item.title,
        category: ext.category,
        authority: ext.authority,
        memoNo: ext.memoNo,
        docDate: ext.docDate,
        description: ext.description,
        archiveId: data.archiveId || cleanId,
        archiveUrl: data.archiveUrl || `https://archive.org/details/${cleanId}`,
        archiveDownloadUrl: data.archiveDownloadUrl,
        originalFileName: data.originalFileName || item.file.name,
        fileHash,
        visualHash,
        pageVisualHashes: pageVisualHashes.some(Boolean) ? pageVisualHashes : undefined,
        pageCount: itemPageCount,
        canonicalMemoDigits: extractCanonicalMemoDigits(ext.memoNo || matchedDoc.memoNo || ''),
        contentSignature: buildContentSignatureText(ext.contentSignature) || item.contentSignature
      });

      await persistVaultDocUpdate(mergedVaultDoc, dataUrl || undefined);
      removeApprovedFromBatchQueue({ localId: item.localId, archiveId: mergedVaultDoc.archiveId });
      setIngestSuccess(`✅ পূর্বের নথি "${mergedVaultDoc.title}" সফলভাবে আপডেট ও অনুমোদিত হয়েছে!`);
    } catch (err: any) {
      updateBatchItemState({
        status: 'duplicate',
        statusText: undefined,
        error: err?.message || 'পূর্বের নথি আপডেট করা যায়নি।'
      });
    } finally {
      setReplacingBatchItemId(null);
    }
  };

  // ২ বা ততোধিক ফাইল সিলেক্ট করার পর এডমিন যেকোনো একটি মোডে ক্লিক করা মাত্রই আপলোড শুরু করা
  const handleSelectBatchModeAndStart = async (chosenMode: BatchUploadMode) => {
    if (isBatchRunning || isMergingSinglePdf || batchItems.length === 0) return;
    batchPreScanAbortRef.current = true;
    setBatchPreScanProgress(null);
    setSerialCheckResult(null);
    setIsCheckingSerialPages(false);

    const currentItems = batchItemsRef.current.length > 0 ? batchItemsRef.current : batchItems;

    // একই সার্কুলারের সব পাতা → ১টি একক PDF ফাইলে কনভার্ট ও আপলোড (তালিকার একটি পাতাও বাদ দেওয়া হবে না)
    if (chosenMode === 'merged_pdf') {
      if (currentItems.length === 0) {
        setIngestError('একক PDF তৈরির জন্য কোনো ফাইল পাওয়া যায়নি।');
        return;
      }

      const sourceIds = new Set(currentItems.map(it => it.localId));
      setIsMergingSinglePdf(true);
      setSinglePdfMergeStatus('নির্বাচিত সব পাতা মিলে ১টি একক PDF তৈরি হচ্ছে...');
      setIngestError(null);
      setIngestSuccess(null);

      try {
        const merged = await mergeFilesToSinglePdf(
          currentItems.map((it) => it.file),
          (msg) => setSinglePdfMergeStatus(msg)
        );

        const mergedItem: BatchQueueItem = {
          localId: `merged_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          file: merged.file,
          sizeLabel: `${(merged.file.size / 1024).toFixed(1)} KB (${toBengaliDigits(merged.pageCount)} পাতা → ১টি একক PDF)`,
          status: 'queued',
          completedPartIndices: [],
          uploadMode: 'merged_pdf',
          pageCount: merged.pageCount
        };

        const extraOutsideSource = batchItemsRef.current.filter(
          it => !sourceIds.has(it.localId)
        );
        const nextQueue = [...extraOutsideSource, mergedItem];
        const queuedToRun = nextQueue.filter(it => it.status === 'queued');

        setBatchUploadMode(
          extraOutsideSource.some(it => it.uploadMode !== 'merged_pdf') ? 'independent' : 'merged_pdf'
        );
        batchItemsRef.current = nextQueue;
        setBatchItems(nextQueue);
        setIsMergingSinglePdf(false);
        setSinglePdfMergeStatus(null);
        if (queuedToRun.length > 0) {
          void runBatchUploadQueue(queuedToRun);
        }
      } catch (err: any) {
        setIsMergingSinglePdf(false);
        setSinglePdfMergeStatus(null);
        setIngestError(err?.message || 'ফাইলগুলো একত্রিত করে একক PDF তৈরি করা যায়নি।');
      }
      return;
    }

    setBatchUploadMode(chosenMode);
    const isSerialMode = chosenMode === 'serial';
    const serialBaseTs = Date.now();

    const configuredItems: BatchQueueItem[] = currentItems.map((item, idx) => {
      // সিরিয়াল-লক মোডে একই ব্যাচের মধ্যকার পেজ ভিজ্যুয়াল মিল (<৯৭%) হলে ডুপ্লিকেট হিসেবে আটকাবেনা
      const releaseSerialIntraPage =
        isSerialMode &&
        item.status === 'duplicate' &&
        item.duplicateInfo?.matchSource === 'batch_intra' &&
        (item.duplicateInfo.similarityPercent || 0) < 97;

      return {
        ...item,
        status: releaseSerialIntraPage ? ('queued' as BatchItemStatus) : item.status,
        duplicateInfo: releaseSerialIntraPage ? undefined : item.duplicateInfo,
        uploadMode: chosenMode,
        ...(isSerialMode
          ? {
              serialPosition: idx + 1,
              serialTotal: currentItems.length,
              lockedCreatedAt: new Date(serialBaseTs - idx * 5000).toISOString()
            }
          : {
              serialPosition: undefined,
              serialTotal: undefined,
              lockedCreatedAt: undefined
            })
      };
    });

    batchItemsRef.current = configuredItems;
    setBatchItems(configuredItems);
    const itemsToStart = configuredItems.filter(it => it.status === 'queued');
    if (itemsToStart.length > 0) {
      void runBatchUploadQueue(itemsToStart);
    }
  };

  // চলমান সারিতে নতুন ডকুমেন্ট নিরাপদে যুক্ত করা (চলমান কাজ কোনোভাবেই ব্যাহত না করে)
  const appendItemsToActiveQueue = (newItems: BatchQueueItem[]) => {
    if (newItems.length === 0) return;
    const base = batchItemsRef.current.length > 0 ? batchItemsRef.current : batchItems;
    const next = [...base, ...newItems];
    batchItemsRef.current = next;
    setBatchItems(next);
    if (!isBatchRunningRef.current && !isMergingSinglePdf) {
      const queuedToStart = next.filter(it => it.status === 'queued');
      if (queuedToStart.length > 0) {
        void runBatchUploadQueue(queuedToStart);
      }
    }
  };

  // প্রি-স্ক্যান হেল্পার (মূল ব্যাচ ও চলমান অবস্থায় নতুন প্রস্তুতি-বক্স উভয়ের জন্য)
  const runPreScanForList = async (
    scanTargets: BatchQueueItem[],
    abortRefObj: React.MutableRefObject<boolean>,
    itemsRefObj: React.MutableRefObject<BatchQueueItem[]>,
    setItemsFn: React.Dispatch<React.SetStateAction<BatchQueueItem[]>>,
    setProgressFn: React.Dispatch<React.SetStateAction<{ scanned: number; total: number; dupCount: number } | null>>
  ) => {
    let vaultSnapshot: any[] = [];
    if (Array.isArray(vaultDocuments) && vaultDocuments.length > 0) {
      vaultSnapshot = vaultDocuments;
    } else {
      try {
        vaultSnapshot = JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]');
      } catch (err) {}
    }

    const seenHashes = new Map<string, BatchQueueItem>();
    const seenVisuals: { item: BatchQueueItem; pageVisualHashes: string[] }[] = [];
    let dupCount = 0;

    setProgressFn({ scanned: 0, total: scanTargets.length, dupCount: 0 });

    for (let i = 0; i < scanTargets.length; i++) {
      if (abortRefObj.current) return;
      const item = scanTargets[i];
      if (item.file.size <= 15 * 1024 * 1024) {
        try {
          const dataUrl = await readFileAsDataUrl(item.file);
          if (abortRefObj.current) return;
          const fileHash = await computeFileContentHash(dataUrl);
          const detectedMime =
            item.file.type || (item.file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
          const pageVisualHashes = await computeAllPdfPageVisualHashes(dataUrl, detectedMime);
          const visualHash = pageVisualHashes.find(Boolean) || '';
          const itemPageCount =
            (await getDocumentPageCount(dataUrl, detectedMime)) ||
            (pageVisualHashes.length > 0 ? pageVisualHashes.length : undefined);
          const fallbackName = item.file.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ').trim();

          let detectedDup: DuplicateMatchInfo | null = null;

          const vaultPendingDup = checkIsDuplicate(
            {
              title: fallbackName,
              fileHash,
              visualHash,
              pageVisualHashes: pageVisualHashes.some(Boolean) ? pageVisualHashes : undefined
            },
            vaultSnapshot,
            pendingDocsRef.current
          );
          if (vaultPendingDup.isDuplicate && vaultPendingDup.matchedDoc) {
            detectedDup = {
              isDuplicate: true,
              matchedId: vaultPendingDup.matchedDoc.id,
              matchedTitle: vaultPendingDup.matchedDoc.title,
              matchedMemoNo: vaultPendingDup.matchedDoc.memoNo,
              matchedDocDate: vaultPendingDup.matchedDoc.docDate,
              location: vaultPendingDup.location,
              similarityPercent: vaultPendingDup.similarityPercent,
              matchedPageNumber: vaultPendingDup.matchedPageNumber,
              matchedTotalPages: vaultPendingDup.matchedTotalPages,
              incomingPageNumber: vaultPendingDup.incomingPageNumber,
              reason: vaultPendingDup.reason || 'প্রি-স্ক্যানে পূর্ববর্তী নথির সাথে মিল পাওয়া গেছে।'
            };
          } else if (fileHash && seenHashes.has(fileHash)) {
            const orig = seenHashes.get(fileHash)!;
            detectedDup = {
              isDuplicate: true,
              matchedId: orig.localId,
              matchedTitle: orig.file.name,
              location: 'pending',
              similarityPercent: 100,
              matchSource: 'batch_intra',
              reason: `একই ব্যাচের পূর্ববর্তী ফাইল (${orig.file.name})-এর সাথে হুবহু ১০০% মিল পাওয়া গেছে`
            };
          } else if (pageVisualHashes.some(Boolean)) {
            for (const prevVis of seenVisuals) {
              const vis = findBestVisualPageMatch(pageVisualHashes, { pageVisualHashes: prevVis.pageVisualHashes });
              if (vis.sim >= 0.93) {
                const pct = Math.round(vis.sim * 100);
                detectedDup = {
                  isDuplicate: true,
                  matchedId: prevVis.item.localId,
                  matchedTitle: prevVis.item.file.name,
                  location: 'pending',
                  similarityPercent: pct,
                  matchSource: 'batch_intra',
                  matchedPageNumber: vis.matchedPageNumber,
                  matchedTotalPages: vis.matchedTotalPages,
                  incomingPageNumber: vis.incomingPageNumber,
                  reason: `একই ব্যাচের ফাইল (${prevVis.item.file.name})-এর ${toBengaliDigits(vis.matchedPageNumber)} নম্বর পেজের সাথে ভিজ্যুয়াল মিল ${toBengaliDigits(pct)}%`
                };
                break;
              }
            }
          }

          if (!detectedDup) {
            if (fileHash) seenHashes.set(fileHash, item);
            if (pageVisualHashes.some(Boolean)) seenVisuals.push({ item, pageVisualHashes });
          } else {
            dupCount += 1;
          }

          if (!abortRefObj.current) {
            const updatedList = (itemsRefObj.current.length > 0 ? itemsRefObj.current : []).map(curr => {
              if (curr.localId !== item.localId) return curr;
              if (curr.status !== 'queued' || curr.uploadMode) return curr;
              return {
                ...curr,
                fileHash: fileHash || curr.fileHash,
                visualHash: visualHash || curr.visualHash,
                ...(pageVisualHashes.some(Boolean) ? { pageVisualHashes } : {}),
                ...(itemPageCount ? { pageCount: itemPageCount } : {}),
                ...(detectedDup
                  ? {
                      status: 'duplicate' as BatchItemStatus,
                      duplicateInfo: detectedDup
                    }
                  : {})
              };
            });
            itemsRefObj.current = updatedList;
            setItemsFn(updatedList);
          }
        } catch (scanErr) {
          console.warn('Pre-scan error for item:', item.file.name, scanErr);
        }
      }

      if (!abortRefObj.current) {
        setProgressFn({ scanned: i + 1, total: scanTargets.length, dupCount });
      }
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  };

  // চলমান আপলোডের পাশাপাশি নতুন প্রস্তুতি-বক্সের (Staging) অ্যাকশন হ্যান্ডলারসমূহ
  const moveStagedBatchItem = (idx: number, direction: -1 | 1) => {
    const base = stagedBatchItemsRef.current.length > 0 ? stagedBatchItemsRef.current : stagedBatchItems;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= base.length) return;
    const a = base[idx];
    const b = base[targetIdx];
    if (!a || !b || a.status !== 'queued' || b.status !== 'queued') return;
    const next = [...base];
    next[idx] = b;
    next[targetIdx] = a;
    stagedBatchItemsRef.current = next;
    setStagedBatchItems(next);
  };

  const handleRemoveStagedBatchItem = (localId: string) => {
    const base = stagedBatchItemsRef.current.length > 0 ? stagedBatchItemsRef.current : stagedBatchItems;
    const nextRaw = base.filter(it => it.localId !== localId);
    const next = nextRaw.map(it =>
      it.status === 'duplicate' && it.duplicateInfo?.matchSource === 'batch_intra' && it.duplicateInfo?.matchedId === localId
        ? { ...it, status: 'queued' as BatchItemStatus, duplicateInfo: undefined }
        : it
    );
    stagedBatchItemsRef.current = next;
    setStagedBatchItems(next);
    setStagedPreScanProgress(prev =>
      prev ? { ...prev, total: next.length, dupCount: next.filter(it => it.status === 'duplicate').length } : null
    );
    if (next.length === 0) {
      stagedPreScanAbortRef.current = true;
      setStagedPreScanProgress(null);
    }
  };

  const handleRemoveAllDuplicateStagedItems = () => {
    const base = stagedBatchItemsRef.current.length > 0 ? stagedBatchItemsRef.current : stagedBatchItems;
    const next = base.filter(it => it.status !== 'duplicate');
    stagedBatchItemsRef.current = next;
    setStagedBatchItems(next);
    setStagedPreScanProgress(prev => (prev ? { ...prev, total: next.length, dupCount: 0 } : null));
    if (next.length === 0) {
      stagedPreScanAbortRef.current = true;
      setStagedPreScanProgress(null);
    }
  };

  const handleConfirmStagedBatchMode = async (chosenMode: BatchUploadMode) => {
    if (isMergingStagedPdf) return;
    const currentStaged = stagedBatchItemsRef.current.length > 0 ? stagedBatchItemsRef.current : stagedBatchItems;
    if (currentStaged.length === 0) return;

    stagedPreScanAbortRef.current = true;
    setStagedPreScanProgress(null);
    setIngestError(null);

    if (chosenMode === 'merged_pdf') {
      const snapshotToRestore = [...currentStaged];
      stagedBatchItemsRef.current = [];
      setStagedBatchItems([]);
      setIsMergingStagedPdf(true);
      setStagedPdfMergeStatus('পূর্বের সারি অক্ষত রেখে নতুন ডকুমেন্টের ১টি একক PDF তৈরি হচ্ছে...');

      try {
        const merged = await mergeFilesToSinglePdf(
          snapshotToRestore.map(it => it.file),
          msg => setStagedPdfMergeStatus(msg)
        );
        const mergedItem: BatchQueueItem = {
          localId: `merged_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          file: merged.file,
          sizeLabel: `${(merged.file.size / 1024).toFixed(1)} KB (${toBengaliDigits(merged.pageCount)} পাতা → ১টি একক PDF)`,
          status: 'queued',
          completedPartIndices: [],
          uploadMode: 'merged_pdf',
          pageCount: merged.pageCount
        };
        setIsMergingStagedPdf(false);
        setStagedPdfMergeStatus(null);
        appendItemsToActiveQueue([mergedItem]);
        setTimeout(() => {
          batchPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
      } catch (err: any) {
        setIsMergingStagedPdf(false);
        setStagedPdfMergeStatus(null);
        stagedBatchItemsRef.current = snapshotToRestore;
        setStagedBatchItems(snapshotToRestore);
        setIngestError(err?.message || 'নতুন ফাইলগুলো একত্রিত করে একক PDF তৈরি করা যায়নি।');
      }
      return;
    }

    // ভিন্ন ভিন্ন ডকুমেন্ট অথবা সিরিয়াল অনুযায়ী → পূর্বের সারি অক্ষত রেখে নিরাপদে সারিতে যুক্ত করা
    const isSerialMode = chosenMode === 'serial';
    const serialBaseTs = Date.now();
    stagedBatchItemsRef.current = [];
    setStagedBatchItems([]);

    const configured: BatchQueueItem[] = currentStaged.map((item, idx) => {
      const releaseSerialIntraPage =
        isSerialMode &&
        item.status === 'duplicate' &&
        item.duplicateInfo?.matchSource === 'batch_intra' &&
        (item.duplicateInfo.similarityPercent || 0) < 97;

      return {
        ...item,
        status: releaseSerialIntraPage ? ('queued' as BatchItemStatus) : item.status,
        duplicateInfo: releaseSerialIntraPage ? undefined : item.duplicateInfo,
        uploadMode: chosenMode,
        ...(isSerialMode
          ? {
              serialPosition: idx + 1,
              serialTotal: currentStaged.length,
              lockedCreatedAt: new Date(serialBaseTs - idx * 5000).toISOString()
            }
          : {
              serialPosition: undefined,
              serialTotal: undefined,
              lockedCreatedAt: undefined
            })
      };
    });

    if (isSerialMode) {
      setBatchUploadMode(prev => prev ?? 'serial');
    }
    appendItemsToActiveQueue(configured);
    setTimeout(() => {
      batchPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  // Fast Ingest via File Picker (Supports single OR multiple files!)
  const handleFastIngestFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;
    e.target.value = '';
    if (postSubmitTabTimerRef.current) {
      clearTimeout(postSubmitTabTimerRef.current);
      postSubmitTabTimerRef.current = null;
    }
    setActiveTab('fast_ingest');

    const hasActiveBatchOrMerge =
      isBatchRunningRef.current || isBatchRunning || isMergingSinglePdf || isMergingStagedPdf;
    const existingBatchList = batchItemsRef.current.length > 0 ? batchItemsRef.current : batchItems;
    const existingStagedList =
      stagedBatchItemsRef.current.length > 0 ? stagedBatchItemsRef.current : stagedBatchItems;
    const hasExistingQueueOrDraft =
      hasActiveBatchOrMerge ||
      hasActiveSingleWork ||
      existingBatchList.length > 0 ||
      existingStagedList.length > 0;

    // চলমান আপলোড/এআই কাজ অথবা পূর্বের সারিতে সম্পন্ন/অপেক্ষমাণ/ডুপ্লিকেট নথি থাকলে: পূর্বেরগুলো ১০০% অক্ষত রেখে নতুন ফাইল প্রস্তুত/যুক্ত করা
    if (hasExistingQueueOrDraft) {
      if (files.length === 1) {
        const singleFile = files[0];
        const isMainQueueAwaitingInitialMode =
          existingBatchList.length > 1 &&
          !hasActiveBatchOrMerge &&
          !batchUploadMode &&
          existingBatchList.every(
            it => (it.status === 'queued' || it.status === 'duplicate') && !it.uploadMode
          );

        const queuedSingleItem: BatchQueueItem = {
          localId: `batch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          file: singleFile,
          sizeLabel: `${(singleFile.size / 1024).toFixed(1)} KB`,
          status: 'queued',
          ...(isMainQueueAwaitingInitialMode ? {} : { uploadMode: 'independent' as BatchUploadMode })
        };
        if (fileInputRef.current) fileInputRef.current.value = '';
        setIngestError(null);

        if (isMainQueueAwaitingInitialMode) {
          const nextAwaiting = [...existingBatchList, queuedSingleItem];
          batchItemsRef.current = nextAwaiting;
          setBatchItems(nextAwaiting);
        } else {
          appendItemsToActiveQueue([queuedSingleItem]);
        }

        setTimeout(() => {
          batchPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
        return;
      }

      // ২ বা ততোধিক ফাইল হলে আলাদা "প্রস্তুতি বক্স (Staging)"-এ খোলা হবে যাতে পূর্বেরগুলোর কোনো ক্ষতি না হয় এবং ↑ / ↓ ও ৩টি মোড বেছে সারিতে যুক্ত করা যায়
      stagedPreScanAbortRef.current = true;
      setStagedPreScanProgress(null);
      setIngestError(null);

      const orderedFiles = [...files].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      );
      const stageTs = Date.now();
      const newStagedItems: BatchQueueItem[] = orderedFiles.map((file, idx) => ({
        localId: `staged_${stageTs}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        sizeLabel: `${(file.size / 1024).toFixed(1)} KB`,
        status: 'queued'
      }));

      const combinedStaged = [...existingStagedList, ...newStagedItems];
      stagedBatchItemsRef.current = combinedStaged;
      setStagedBatchItems(combinedStaged);
      if (fileInputRef.current) fileInputRef.current.value = '';

      stagedPreScanAbortRef.current = false;
      void runPreScanForList(
        combinedStaged,
        stagedPreScanAbortRef,
        stagedBatchItemsRef,
        setStagedBatchItems,
        setStagedPreScanProgress
      );

      setTimeout(() => {
        stagedPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
      return;
    }

    // Multi-file Batch Upload Mode (২ বা ততোধিক ফাইলে মোড সিলেক্ট না করা পর্যন্ত আপলোড শুরু হবে না)
    if (files.length > 1) {
      if (aiAbortRef.current) {
        aiAbortRef.current.abort();
        aiAbortRef.current = null;
      }
      aiRetrySkipRef.current = null;
      batchPreScanAbortRef.current = true;
      setIsAnalyzingAI(false);
      setAiRetryNotice(null);
      setAiSuccessMessage(null);
      setAiWarningMessage(null);
      setAiDuplicateMatch(null);
      setIgnoreSingleDuplicate(false);
      setSingleDuplicateChallengeReason('');
      setDirectServerNotice(null);
      setIngestError(null);
      setIngestSuccess(null);
      setRawSelectedFile(null);
      setSelectedFileMeta(null);
      cachedFileDataUrlRef.current = '';
      cachedFileHashRef.current = '';
      cachedVisualHashRef.current = '';
      cachedPageVisualHashesRef.current = [];
      cachedPageCountRef.current = undefined;
      cachedContentSignatureRef.current = '';
      setBatchUploadMode(null);
      setIsMergingSinglePdf(false);
      setSinglePdfMergeStatus(null);
      setBatchPreScanProgress(null);
      setSerialCheckResult(null);
      setIsCheckingSerialPages(false);

      const orderedFiles = [...files].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      );
      const batchTs = Date.now();

      const newItems: BatchQueueItem[] = orderedFiles.map((file, idx) => ({
        localId: `batch_${batchTs}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        sizeLabel: `${(file.size / 1024).toFixed(1)} KB`,
        status: 'queued'
      }));

      batchItemsRef.current = newItems;
      setBatchItems(newItems);
      if (fileInputRef.current) fileInputRef.current.value = '';

      // স্তর ৫: আপলোড শুরুর আগেই দ্রুত প্রি-স্ক্যান (SHA-256 + 256-bit Visual dHash + ভল্ট/ব্যাচ-ভিত্তিক মিল যাচাই)
      batchPreScanAbortRef.current = false;
      void runPreScanForList(
        newItems,
        batchPreScanAbortRef,
        batchItemsRef,
        setBatchItems,
        setBatchPreScanProgress
      );

      setTimeout(() => {
        if (batchPanelRef.current) {
          batchPanelRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 120);
      return;
    }

    // একক ফাইল (১টি ফাইল সিলেক্ট করলেও আলাদা সেকশন না খুলে একই একক তালিকায় #১ হিসেবে যুক্ত হয়ে আপলোড হবে)
    const file = files[0];
    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
      aiAbortRef.current = null;
    }
    aiRetrySkipRef.current = null;
    batchPreScanAbortRef.current = true;
    setIsAnalyzingAI(false);
    setAiRetryNotice(null);
    setAiSuccessMessage(null);
    setAiWarningMessage(null);
    setAiDuplicateMatch(null);
    setIgnoreSingleDuplicate(false);
    setSingleDuplicateChallengeReason('');
    setDirectServerNotice(null);
    setIngestError(null);
    setIngestSuccess(null);
    setRawSelectedFile(null);
    setSelectedFileMeta(null);
    cachedFileDataUrlRef.current = '';
    cachedFileHashRef.current = '';
    cachedVisualHashRef.current = '';
    cachedPageVisualHashesRef.current = [];
    cachedPageCountRef.current = undefined;
    cachedContentSignatureRef.current = '';
    setIsMergingSinglePdf(false);
    setSinglePdfMergeStatus(null);
    setBatchPreScanProgress(null);
    setSerialCheckResult(null);
    setIsCheckingSerialPages(false);

    const queuedSingleItem: BatchQueueItem = {
      localId: `batch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      file,
      sizeLabel: `${(file.size / 1024).toFixed(1)} KB`,
      status: 'queued',
      uploadMode: 'independent'
    };

    setBatchUploadMode('independent');
    batchItemsRef.current = [queuedSingleItem];
    setBatchItems([queuedSingleItem]);
    if (fileInputRef.current) fileInputRef.current.value = '';
    void runBatchUploadQueue([queuedSingleItem]);

    setTimeout(() => {
      batchPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  // Re-run automatic AI reading on already-selected single file without re-picking from disk
  const handleRetrySingleAiAnalysis = async () => {
    if (!rawSelectedFile || isAnalyzingAI || isDirectServerSending) return;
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
      const dataUrl = cachedFileDataUrlRef.current || (await readFileAsDataUrl(rawSelectedFile));
      cachedFileDataUrlRef.current = dataUrl;
      const singleFileHash = cachedFileHashRef.current || (await computeFileContentHash(dataUrl));
      cachedFileHashRef.current = singleFileHash;
      const singlePageVisualHashes = cachedPageVisualHashesRef.current.some(Boolean)
        ? cachedPageVisualHashesRef.current
        : await computeAllPdfPageVisualHashes(dataUrl, rawSelectedFile.type);
      cachedPageVisualHashesRef.current = singlePageVisualHashes;
      const singleVisualHash = cachedVisualHashRef.current || singlePageVisualHashes.find(Boolean) || '';
      cachedVisualHashRef.current = singleVisualHash;
      if (!cachedPageCountRef.current) {
        cachedPageCountRef.current =
          (await getDocumentPageCount(dataUrl, rawSelectedFile.type)) ||
          (singlePageVisualHashes.length > 0 ? singlePageVisualHashes.length : undefined);
      }

      if (controller.signal.aborted) return;

      const activeSizeKb = (rawSelectedFile.size / 1024).toFixed(1);
      const autoArchiveId =
        ingestForm.archiveIdOrLink ||
        `bd_audit_${rawSelectedFile.name.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 25)}_${Date.now()}`;
      const singleFallbackTitle =
        rawSelectedFile.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ').trim() || 'সরকারি সার্কুলার';
      const singleVaultList = Array.isArray(vaultDocuments) && vaultDocuments.length > 0
        ? vaultDocuments
        : (() => {
            try {
              return JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]');
            } catch {
              return [];
            }
          })();

      const existingPayloadForSingle = buildExistingDocsPayload();
      const aiResult = await analyzeDocumentWithAIWithAutoRetry({
        fileBase64: dataUrl,
        fileName: rawSelectedFile.name,
        mimeType: rawSelectedFile.type || (rawSelectedFile.name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
        visualHash: singleVisualHash,
        pageVisualHashes: singlePageVisualHashes.some(Boolean) ? singlePageVisualHashes : undefined,
        existingDocs: existingPayloadForSingle,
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
        const singleContentSig = buildContentSignatureText(aiResult.data.contentSignature);
        cachedContentSignatureRef.current = singleContentSig;
        const singleCanonDigits = extractCanonicalMemoDigits(aiResult.data.memoNo || '');

        setIngestForm(prev => ({
          ...prev,
          title: aiResult.data!.title || prev.title,
          category: aiResult.data!.category || prev.category,
          authority: aiResult.data!.authority || prev.authority,
          memoNo: aiResult.data!.memoNo || prev.memoNo,
          docDate: aiResult.data!.docDate || prev.docDate,
          description: aiResult.data!.description || `ফাইল: ${rawSelectedFile.name} (আকার: ${activeSizeKb} KB)`,
          archiveIdOrLink: prev.archiveIdOrLink || autoArchiveId
        }));
        setAiSuccessMessage('✨ এআই সফলভাবে ডকুমেন্টের আসল বিষয় ও তথ্য পূরণ করেছে');
        setAiWarningMessage(null);
        if (aiResult.duplicateMatch && aiResult.duplicateMatch.isDuplicate) {
          setAiDuplicateMatch(aiResult.duplicateMatch);
          setIgnoreSingleDuplicate(false);
        } else {
          const ruleSingleDup = checkIsDuplicate(
            {
              title: aiResult.data.title || singleFallbackTitle,
              memoNo: aiResult.data.memoNo,
              docDate: aiResult.data.docDate,
              fileHash: singleFileHash,
              visualHash: singleVisualHash,
              pageVisualHashes: singlePageVisualHashes.some(Boolean) ? singlePageVisualHashes : undefined,
              canonicalMemoDigits: singleCanonDigits,
              contentSignature: singleContentSig
            },
            singleVaultList,
            pendingDocsRef.current
          );
          if (ruleSingleDup.isDuplicate && ruleSingleDup.matchedDoc) {
            setAiDuplicateMatch({
              isDuplicate: true,
              matchedId: ruleSingleDup.matchedDoc.id,
              matchedTitle: ruleSingleDup.matchedDoc.title,
              matchedMemoNo: ruleSingleDup.matchedDoc.memoNo,
              matchedDocDate: ruleSingleDup.matchedDoc.docDate,
              location: ruleSingleDup.location,
              similarityPercent: ruleSingleDup.similarityPercent,
              matchedPageNumber: ruleSingleDup.matchedPageNumber,
              matchedTotalPages: ruleSingleDup.matchedTotalPages,
              incomingPageNumber: ruleSingleDup.incomingPageNumber,
              reason: ruleSingleDup.reason || 'পূর্ববর্তী নথির সাথে মিল পাওয়া গেছে।'
            });
            setIgnoreSingleDuplicate(false);
          } else if (aiResult.data.title || aiResult.data.memoNo || singleFileHash || singleVisualHash || singlePageVisualHashes.some(Boolean)) {
            const fullDup = await verifyFullVaultDuplicateClient({
              extractedTitle: aiResult.data.title || singleFallbackTitle,
              memoNo: aiResult.data.memoNo,
              docDate: aiResult.data.docDate,
              category: aiResult.data.category,
              authority: aiResult.data.authority,
              fileHash: singleFileHash,
              visualHash: singleVisualHash,
              pageVisualHashes: singlePageVisualHashes.some(Boolean) ? singlePageVisualHashes : undefined,
              canonicalMemoDigits: singleCanonDigits,
              contentSignature: singleContentSig,
              existingDocs: existingPayloadForSingle,
              fileBase64: dataUrl,
              fileName: rawSelectedFile.name,
              mimeType: rawSelectedFile.type || '',
              signal: controller.signal,
              onPhaseChange: (msg) => {
                if (!controller.signal.aborted) setAiSuccessMessage(msg);
              }
            });
            if (controller.signal.aborted) return;
            setAiSuccessMessage('✨ এআই সফলভাবে ডকুমেন্টের আসল বিষয় ও তথ্য পূরণ করেছে');
            if (fullDup && fullDup.isDuplicate) {
              setAiDuplicateMatch(fullDup);
              setIgnoreSingleDuplicate(false);
            }
          }
        }
      } else if (aiResult.error) {
        const errStr = String(aiResult.error);
        if (errStr.includes('503') || errStr.includes('high demand') || errStr.includes('UNAVAILABLE') || aiResult.retriesExhausted) {
          setAiWarningMessage('⚠️ জেমিনি সার্ভারে টানা উচ্চ চাপ (High Demand) থাকায় স্বয়ংক্রিয় পুনঃচেষ্টার পরও বিশ্লেষণ সম্পন্ন হয়নি। নিচের “আবার স্বয়ংক্রিয় চেষ্টা শুরু করুন” অথবা “সরাসরি সার্ভারে পাঠান” বাটন ব্যবহার করুন।');
        } else {
          setAiWarningMessage(`⚠️ এআই বিশ্লেষণ সম্পন্ন হয়নি: ${aiResult.error}`);
        }
      }
    } catch {
      if (!controller.signal.aborted) {
        setAiWarningMessage('⚠️ এআই নথিটি পড়তে পারেনি। অনুগ্রহ করে আবার চেষ্টা করুন বা সরাসরি সার্ভারে পাঠান।');
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsAnalyzingAI(false);
        setAiRetryNotice(null);
        aiRetrySkipRef.current = null;
      }
    }
  };

  return (
    <div ref={hubContainerRef} className="w-full space-y-4 animate-in fade-in duration-200">
      {/* Main Page Container - 100% Full Width */}
      <div className="bg-white rounded-2xl shadow-xl w-full border border-slate-200 overflow-hidden flex flex-col">
        
        {/* Page Header Banner */}
        <div className="px-6 md:px-8 py-3.5 bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0 shadow-sm">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 flex items-center justify-center transition-all cursor-pointer shrink-0 active:scale-95 shadow-xs"
              title="অডিট ক্রাইটেরিয়া ভল্টে ফিরে যান"
              aria-label="ভল্টে ফিরে যান"
            >
              <ChevronLeft size={20} strokeWidth={2.5} />
            </button>
            <div className="w-11 h-11 rounded-2xl bg-amber-400/20 border border-amber-300/30 flex items-center justify-center text-amber-300 shadow-inner shrink-0">
              <Sparkles size={22} className="animate-pulse" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg sm:text-xl font-black tracking-wide text-white">
                  {isUploaderMode ? 'আপলোডার ডকুমেন্ট আপলোড প্যানেল' : 'সার্কুলার প্রসেসর ও অনুমোদন হাব'}
                </h2>
                {isUploaderMode ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-indigo-500/25 text-indigo-200 border border-indigo-300/30">
                    {cleanUploaderEmail || 'অনুমোদিত আপলোডার'}
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                    সুপাবেজ ক্লাউড সংযুক্ত
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-300 font-medium mt-0.5">
                {isUploaderMode
                  ? 'নতুন ডকুমেন্ট সরাসরি মূল ভল্টে যুক্ত হবে। সম্ভাব্য ডুপ্লিকেট শনাক্ত হলে পাশাপাশি দেখে বাতিল বা এডমিনের অনুমোদনের জন্য পাঠাতে পারবেন।'
                  : 'হোয়াটসঅ্যাপ ও মেসেঞ্জারের সার্কুলার এখানে অপেক্ষমাণ তালিকায় জমা থাকে। এডমিন অনুমোদন দিলে তা মূল ভল্টে প্রকাশিত হয়।'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            {onMinimize && (
              <button
                type="button"
                onClick={onMinimize}
                className="px-3.5 py-2 rounded-xl bg-indigo-500/30 hover:bg-indigo-500/45 text-white flex items-center gap-1.5 text-xs font-black transition-all cursor-pointer border border-indigo-300/30 active:scale-95"
                title="চলমান আপলোড চালু রেখে ছোট (মিনিমাইজ) করুন ও অন্য কাজ করুন"
              >
                <Minimize2 size={14} />
                <span>মিনিমাইজ</span>
              </button>
            )}
            <button 
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white flex items-center gap-2 text-xs font-bold transition-all cursor-pointer border border-white/10"
              title="ভল্টে ফিরে যান"
            >
              <ArrowLeft size={14} />
              <span>ভল্টে ফিরুন</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-2 shrink-0 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-2">
            {isUploaderMode ? (
              <>
                <button
                  onClick={() => setActiveTab('fast_ingest')}
                  className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer shrink-0 ${
                    activeTab === 'fast_ingest'
                      ? 'bg-emerald-600 text-white shadow-md shadow-emerald-500/20'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  <Upload size={14} />
                  ডকুমেন্ট আপলোড
                </button>
                <button
                  onClick={() => setActiveTab('pending')}
                  className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer shrink-0 ${
                    activeTab === 'pending'
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  <Clock size={14} />
                  আমার অপেক্ষমাণ ডকুমেন্ট
                  {visiblePendingDocs.length > 0 && (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                      activeTab === 'pending' ? 'bg-white text-blue-700' : 'bg-amber-500 text-white'
                    }`}>
                      {toBengaliDigits(visiblePendingDocs.length)}
                    </span>
                  )}
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => setActiveTab(prev => (prev === 'pending' ? 'fast_ingest' : 'pending'))}
                  className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer shrink-0 ${
                    activeTab === 'pending'
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  <Clock size={14} />
                  অপেক্ষমাণ সার্কুলার তালিকা
                  {pendingDocs.length > 0 && (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                      activeTab === 'pending' ? 'bg-white text-blue-700' : 'bg-rose-500 text-white'
                    }`}>
                      {toBengaliDigits(pendingDocs.length)}
                    </span>
                  )}
                </button>

                <button
                  onClick={() => setActiveTab(prev => (prev === 'archive_guide' ? 'fast_ingest' : 'archive_guide'))}
                  className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer shrink-0 ${
                    activeTab === 'archive_guide'
                      ? 'bg-purple-600 text-white shadow-md shadow-purple-500/20'
                      : 'bg-white text-purple-700 hover:bg-purple-50 border border-purple-200'
                  }`}
                >
                  <Key size={14} />
                  Archive.org গাইড ও সহায়তা
                </button>
              </>
            )}
          </div>

          <button
            onClick={loadPendingDocs}
            disabled={isLoading}
            className="p-2 rounded-xl text-slate-500 hover:text-blue-600 hover:bg-white transition-all cursor-pointer border border-transparent hover:border-slate-200 shrink-0 ml-2"
            title="রিফ্রেশ করুন"
          >
            <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
          </button>
        </div>

        {/* Page Body */}
        <div className="p-4 md:p-5 space-y-4 w-full">
          
          {/* TAB 1: PENDING DOCUMENTS */}
          {activeTab === 'pending' && (
            <div className="space-y-4">
              {pendingSyncNotice && (
                <div className="p-3 bg-rose-50 border border-rose-300 rounded-2xl flex items-center justify-between gap-2 text-xs font-bold text-rose-900">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={15} className="text-rose-600 shrink-0" />
                    <span>{pendingSyncNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadPendingDocs()}
                    className="px-3 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black shrink-0 cursor-pointer"
                  >
                    পুনরায় সিঙ্ক করুন
                  </button>
                </div>
              )}
              {visiblePendingDocs.length === 0 ? (
                <div className="text-center py-8 md:py-10 px-4 bg-slate-50/70 border-2 border-dashed border-slate-200 rounded-3xl space-y-4">
                  <div className="w-16 h-16 mx-auto rounded-3xl bg-blue-100 text-blue-600 flex items-center justify-center shadow-inner">
                    <CheckCircle2 size={32} />
                  </div>
                  <h3 className="text-base font-black text-slate-800">
                    {isUploaderMode
                      ? 'বর্তমানে এডমিনের অনুমোদনের অপেক্ষায় আপনার কোনো ডকুমেন্ট নেই!'
                      : 'বর্তমানে কোনো অপেক্ষমাণ সার্কুলার নেই!'}
                  </h3>
                  <div>
                    <input
                      type="file"
                      accept=".pdf,image/*"
                      multiple
                      onChange={handleFastIngestFile}
                      className="hidden"
                      id="pending-empty-upload-file"
                    />
                    <label
                      htmlFor="pending-empty-upload-file"
                      className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl text-xs font-black shadow-md transition-all cursor-pointer active:scale-95"
                    >
                      <Upload size={14} /> ফাইল আপলোড
                    </label>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-600 pb-1">
                    {isUploaderMode ? (
                      <>
                        <span>আমার অপেক্ষমাণ ডকুমেন্ট: <strong className="text-blue-700 font-black">{toBengaliDigits(visiblePendingDocs.length)} টি</strong></span>
                        <span className="text-[11px] text-slate-500">আপনার প্রেরিত ডকুমেন্টগুলো বর্তমানে এডমিনের চূড়ান্ত অনুমোদনের অপেক্ষায় রয়েছে</span>
                      </>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          <span>মোট অপেক্ষমাণ সার্কুলার: <strong className="text-blue-700 font-black">{toBengaliDigits(visiblePendingDocs.length)} টি</strong></span>
                          {visiblePendingDocs.some(d => d.uploadedByRole === 'uploader' || d.isDuplicateChallenge) && (
                            <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-black">
                              আপলোডারের প্রেরিত: {toBengaliDigits(visiblePendingDocs.filter(d => d.uploadedByRole === 'uploader' || d.isDuplicateChallenge).length)} টি
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-400">অনুমোদনের পর এটি সাথে সাথে অডিট ক্রাইটেরিয়া লাইব্রেরিতে যুক্ত হবে</span>
                      </>
                    )}
                  </div>

                  {visiblePendingDocs.map((doc) => {
                    const isEditing = !isUploaderMode && editingDocId === doc.id;
                    const isPreviewing = previewId === doc.id;

                    const vaultList = Array.isArray(vaultDocuments) && vaultDocuments.length > 0
                      ? vaultDocuments
                      : JSON.parse(localStorage.getItem('audit_criteria_documents') || '[]');

                    const cardCandidate = isEditing ? { ...doc, ...editForm } : doc;
                    const dupCheck = !isUploaderMode
                      ? checkIsDuplicate(cardCandidate, vaultList, pendingDocs, doc.id)
                      : { isDuplicate: false as const };

                    return (
                      <div 
                        key={doc.id}
                        className={`bg-white border-2 rounded-2xl p-5 shadow-sm hover:shadow-md transition-all space-y-3 relative ${
                          !isUploaderMode && (dupCheck.isDuplicate || doc.isDuplicateChallenge)
                            ? 'border-amber-300 ring-2 ring-amber-100'
                            : 'border-slate-200'
                        }`}
                      >
                        {/* Top Badges & Source */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-blue-100 text-blue-700 uppercase">
                              {doc.category || 'সার্কুলার'}
                            </span>
                            {isUploaderMode ? (
                              <span className="px-2.5 py-0.5 rounded-lg text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                                <Clock size={10} /> এডমিনের অনুমোদনের অপেক্ষায় আছে
                              </span>
                            ) : (
                              <>
                                {doc.isDuplicateChallenge && (
                                  <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-indigo-100 text-indigo-800 border border-indigo-300 flex items-center gap-1">
                                    <AlertTriangle size={10} className="text-indigo-600" /> ডুপ্লিকেট চ্যালেঞ্জ (যাচাই প্রয়োজন)
                                  </span>
                                )}
                                {dupCheck.isDuplicate ? (
                                  <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-300 flex items-center gap-1">
                                    <AlertTriangle size={10} className="text-amber-600" /> ডুপ্লিকেট সার্কুলার
                                  </span>
                                ) : !doc.isDuplicateChallenge ? (
                                  <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 flex items-center gap-1">
                                    <Clock size={10} /> এডমিন অনুমোদন প্রয়োজন
                                  </span>
                                ) : null}
                                {doc.uploadedByEmail && (
                                  <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-purple-50 text-purple-800 border border-purple-200">
                                    আপলোডার: {doc.uploadedByEmail}
                                  </span>
                                )}
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-2 text-[11px] text-slate-400 font-medium">
                            <span className="flex items-center gap-1 text-slate-500 font-bold">
                              <Smartphone size={12} className="text-emerald-600" />
                              উৎস: {doc.source || 'WhatsApp/Messenger'}
                            </span>
                          </div>
                        </div>

                        {isUploaderMode && (
                          <div className={`p-3 border rounded-xl flex items-start justify-between gap-2 text-xs font-bold ${
                            doc.cloudSynced === false
                              ? 'bg-rose-50 border-rose-300 text-rose-950'
                              : 'bg-amber-50 border-amber-200 text-amber-950'
                          }`}>
                            <div className="flex items-start gap-2">
                              <Clock size={15} className={`${doc.cloudSynced === false ? 'text-rose-600' : 'text-amber-600'} shrink-0 mt-0.5`} />
                              <div className="space-y-0.5 leading-relaxed">
                                {doc.cloudSynced === false ? (
                                  <p>⚠️ এই ডকুমেন্টটি এখনো এডমিনের ক্লাউড ডাটাবেজে পৌঁছায়নি। ডানপাশের বাটনে ক্লিক করে পুনরায় পাঠান।</p>
                                ) : (
                                  <p>ডকুমেন্টটি বর্তমানে এডমিনের অনুমোদনের অপেক্ষায় আছে। এডমিন যাচাই করে অনুমোদন দিলে এটি মূল ভল্টে প্রকাশিত হবে।</p>
                                )}
                                {doc.duplicateChallengeReason && (
                                  <p className="text-[11px] text-slate-700 font-medium">
                                    আপনার লিখিত কারণ: &ldquo;{doc.duplicateChallengeReason}&rdquo;
                                  </p>
                                )}
                              </div>
                            </div>
                            {doc.cloudSynced === false && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await saveEntryToSupabase(doc);
                                  if (res.ok) {
                                    const nextList = pendingDocs.map(d =>
                                      d.id === doc.id ? { ...d, cloudSynced: true } : d
                                    );
                                    setPendingDocs(nextList);
                                    try {
                                      localStorage.setItem(
                                        'pending_audit_documents',
                                        JSON.stringify(stripFileDataFromPendingList(filterVisiblePendingDocs(nextList)))
                                      );
                                    } catch {}
                                    setPendingSyncNotice(null);
                                    setUploaderCelebration({ key: Date.now(), docTitle: doc.title });
                                  } else {
                                    setPendingSyncNotice(
                                      `পুনরায় পাঠানো যায়নি (${res.errorMessage || 'Supabase ত্রুটি'})।`
                                    );
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black shrink-0 cursor-pointer"
                              >
                                এডমিনের কাছে পুনরায় পাঠান
                              </button>
                            )}
                          </div>
                        )}

                        {!isUploaderMode && doc.isDuplicateChallenge && (
                          <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-950 space-y-1">
                            <p className="font-black text-indigo-900">
                              আপলোডারের পাঠানো ডুপ্লিকেট চ্যালেঞ্জ{doc.uploadedByEmail ? ` (${doc.uploadedByEmail})` : ''}
                            </p>
                            {doc.matchedExistingTitle && (
                              <p className="text-[11px] font-bold text-slate-700">
                                যে নথির সাথে মিলেছিল: &ldquo;{doc.matchedExistingTitle}&rdquo;
                                {doc.matchedExistingMemoNo ? ` • স্মারক: ${doc.matchedExistingMemoNo}` : ''}
                                {doc.matchedExistingDocDate ? ` • তারিখ: ${doc.matchedExistingDocDate}` : ''}
                              </p>
                            )}
                            {doc.matchedDuplicateReason && (
                              <p className="text-[11px] font-medium text-indigo-800">
                                মিলের কারণ: {doc.matchedDuplicateReason}
                              </p>
                            )}
                            <p className="text-[11px] font-bold text-slate-800 bg-white/80 px-2.5 py-1.5 rounded-lg border border-indigo-100">
                              আপলোডারের বক্তব্য: {doc.duplicateChallengeReason ? `"${doc.duplicateChallengeReason}"` : 'লিখিত কারণ দেওয়া হয়নি'}
                            </p>
                          </div>
                        )}

                        {/* Duplicate Alert Banner */}
                        {!isUploaderMode && dupCheck.isDuplicate && (
                          <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl flex items-start gap-2.5 text-xs text-amber-900 font-bold animate-in fade-in duration-200">
                            <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                            <div className="leading-relaxed">
                              <span className="font-black text-amber-800">⚠️ ডাবল এন্ট্রি শনাক্ত: </span>
                              {dupCheck.location === 'pending' ? (
                                <span>
                                  {dupCheck.reason}! এই অপেক্ষমাণ তালিকায় আরেকটি কপি রয়েছে (অন্য কপির নাম: &quot;{dupCheck.matchedDoc?.title}&quot;)। &ldquo;মিলিয়ে দেখুন&rdquo; দিয়ে যাচাই করে অতিরিক্ত কপিটি ডিলিট করুন।
                                </span>
                              ) : (
                                <span>
                                  {dupCheck.reason}! ভল্টে ইতিমধ্যে বিদ্যমান রয়েছে (পূর্বে সংরক্ষিত নথির নাম: &quot;{dupCheck.matchedDoc?.title}&quot;)।
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Document Info */}
                        {isEditing ? (
                          <div className="space-y-2.5 pt-1">
                            <div>
                              <label className="text-[11px] font-black text-slate-600 block mb-1">সার্কুলারের বিষয় / শিরোনাম:</label>
                              <input 
                                type="text"
                                value={editForm.title ?? doc.title}
                                onChange={e => setEditForm(prev => ({ ...prev, title: e.target.value }))}
                                className="w-full px-3 py-2 border rounded-xl font-bold text-xs outline-none focus:border-blue-500 bg-slate-50"
                              />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <div>
                                <label className="text-[11px] font-black text-slate-600 block mb-1">মন্ত্রণালয় / কর্তৃপক্ষ:</label>
                                <input 
                                  type="text"
                                  value={editForm.authority ?? doc.authority}
                                  onChange={e => setEditForm(prev => ({ ...prev, authority: e.target.value }))}
                                  className="w-full px-3 py-2 border rounded-xl font-bold text-xs outline-none focus:border-blue-500 bg-slate-50"
                                />
                              </div>
                              <div>
                                <label className="text-[11px] font-black text-slate-600 block mb-1">স্মারক নম্বর:</label>
                                <input 
                                  type="text"
                                  value={editForm.memoNo ?? doc.memoNo}
                                  onChange={e => setEditForm(prev => ({ ...prev, memoNo: e.target.value }))}
                                  className="w-full px-3 py-2 border rounded-xl font-bold text-xs outline-none focus:border-blue-500 bg-slate-50"
                                />
                              </div>
                              <div>
                                <label className="text-[11px] font-black text-slate-600 block mb-1">জারির তারিখ:</label>
                                <input 
                                  type="date"
                                  value={editForm.docDate ?? doc.docDate}
                                  onChange={e => setEditForm(prev => ({ ...prev, docDate: e.target.value }))}
                                  className="w-full px-3 py-2 border rounded-xl font-bold text-xs outline-none focus:border-blue-500 bg-slate-50"
                                />
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <h4 className="text-sm sm:text-base font-black text-slate-900 leading-snug">
                              {doc.title}
                            </h4>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-100">
                              <div className="flex items-center gap-1.5">
                                <Building size={13} className="text-slate-400 shrink-0" />
                                <span className="font-bold truncate" title={doc.authority || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার'}>
                                  {doc.authority || 'বাংলাদেশ সরকার'}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <Hash size={13} className="text-slate-400 shrink-0" />
                                <span className="font-bold truncate" title={doc.memoNo || 'স্মারক নং অপ্রাপ্ত'}>
                                  স্মারক: {doc.memoNo || 'অপ্রাপ্ত'}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <Calendar size={13} className="text-slate-400 shrink-0" />
                                <span className="font-bold">
                                  তারিখ: {doc.docDate || 'অনির্দিষ্ট'}
                                </span>
                              </div>
                            </div>

                            {doc.description && (
                              <p className="text-[11.5px] text-slate-500 font-medium leading-relaxed italic">
                                “{doc.description}”
                              </p>
                            )}

                            {/* Archive.org Link Badge & Preview */}
                            <div className="flex items-center justify-between text-xs pt-1">
                              {!isUploaderMode ? (
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Archive.org আইডি:</span>
                                  <code className="px-2 py-0.5 rounded bg-purple-50 text-purple-700 font-mono text-[11px] font-bold border border-purple-200">
                                    {doc.archiveId}
                                  </code>
                                </div>
                              ) : (
                                <div className="text-[11px] font-bold text-slate-400">
                                  জমার তারিখ: {doc.createdAt ? formatDateBN(String(doc.createdAt).split('T')[0]) : 'সাম্প্রতিক'}
                                </div>
                              )}
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setPreviewId(isPreviewing ? null : doc.id)}
                                  className="text-[11px] font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
                                >
                                  {isPreviewing ? <EyeOff size={12} /> : <Eye size={12} />}
                                  {isPreviewing ? 'প্রিভিউ বন্ধ করুন' : 'ডকুমেন্ট প্রিভিউ'}
                                </button>
                                {!isUploaderMode && (
                                  <a 
                                    href={`https://archive.org/details/${doc.archiveId}`} 
                                    target="_blank" 
                                    rel="noopener noreferrer"
                                    className="text-[11px] font-bold text-slate-500 hover:text-blue-600 flex items-center gap-1"
                                  >
                                    <ExternalLink size={12} /> ভিউয়ারে দেখুন
                                  </a>
                                )}
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Embed Preview if active */}
                        {isPreviewing && (
                          <div className="mt-3 border-2 border-slate-200 rounded-xl overflow-hidden bg-slate-900 h-80 transition-all flex items-center justify-center">
                            <PendingDocPreview doc={doc} sessionDataUrl={sessionPreviewMap[doc.id]} />
                          </div>
                        )}

                        {/* Action Buttons (Admin Only — Uploaders cannot edit, delete, or approve) */}
                        {!isUploaderMode && (
                          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                            {isEditing ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingDocId(null);
                                    setEditForm({});
                                  }}
                                  className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                                >
                                  বাতিল
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleApprove(doc)}
                                  className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-black shadow-md cursor-pointer flex items-center gap-1.5"
                                >
                                  <Check size={14} /> আপডেট ও সরাসরি অনুমোদন দিন
                                </button>
                              </>
                            ) : (
                              <>
                                <div className="relative inline-flex">
                                  {confirmDeleteDocId === doc.id && (
                                    <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 z-30 w-56 bg-white border-2 border-rose-300 rounded-xl shadow-xl p-3 text-center space-y-2.5 animate-in fade-in zoom-in-95 duration-150">
                                      <p className="text-[11px] font-black text-slate-800 leading-snug">
                                        আপনি কি এই সার্কুলারটি ডিলিট করতে চান?
                                      </p>
                                      <div className="flex items-center justify-center gap-2">
                                        <button
                                          type="button"
                                          onClick={() => void handleReject(doc.id)}
                                          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black shadow-xs transition-all cursor-pointer active:scale-95"
                                        >
                                          হ্যাঁ, ডিলিট
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteDocId(null)}
                                          className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition-all cursor-pointer"
                                        >
                                          না
                                        </button>
                                      </div>
                                      <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-[5px] w-2.5 h-2.5 bg-white border-r-2 border-b-2 border-rose-300 rotate-45" />
                                    </div>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteDocId(confirmDeleteDocId === doc.id ? null : doc.id)}
                                    className="px-3 py-1.5 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 transition-all cursor-pointer flex items-center gap-1 border border-transparent hover:border-rose-200"
                                  >
                                    <Trash2 size={13} /> ডিলিট
                                  </button>
                                </div>
                                {dupCheck.isDuplicate && (
                                  <button
                                    type="button"
                                    onClick={() => openPendingQueueComparison(doc, dupCheck)}
                                    className="px-3 py-1.5 rounded-lg text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 transition-all cursor-pointer flex items-center gap-1 border border-indigo-200"
                                  >
                                    <Eye size={13} /> মিলিয়ে দেখুন
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingDocId(doc.id);
                                    setEditForm({
                                      title: doc.title,
                                      authority: doc.authority,
                                      memoNo: doc.memoNo,
                                      docDate: doc.docDate
                                    });
                                  }}
                                  className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100 transition-all cursor-pointer flex items-center gap-1 border border-slate-200"
                                >
                                  <Edit2 size={13} /> এডিট
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleApprove(doc)}
                                  className={`px-4 py-2 text-white rounded-xl text-xs font-black shadow-lg transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
                                    dupCheck.isDuplicate
                                      ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-600/20'
                                      : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20'
                                  }`}
                                >
                                  {dupCheck.isDuplicate ? (
                                    dupCheck.location === 'pending' ? (
                                      <>
                                        <AlertTriangle size={14} /> সতর্কতা সহ অনুমোদন দিন
                                      </>
                                    ) : (
                                      <>
                                        <RefreshCw size={14} /> পূর্বের নথি আপডেট/প্রতিস্থাপন করুন
                                      </>
                                    )
                                  ) : (
                                    <>
                                      <CheckCircle2 size={14} /> অনুমোদন দিন (ভল্টে প্রকাশ করুন)
                                    </>
                                  )}
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TOP COLLECTION HUB: MANUAL UPLOAD (LEFT) + AI OFFICIAL INBOX (RIGHT FOR ADMIN) */}
          {(activeTab === 'fast_ingest' || (!isUploaderMode && activeTab === 'ai_inbox')) && (
            <div className={!isUploaderMode ? 'grid grid-cols-1 lg:grid-cols-2 gap-4' : ''}>
              {/* Left / Only Card: Quick file drop */}
              <div className="bg-gradient-to-br from-emerald-50 to-teal-50/50 p-6 rounded-3xl border-2 border-dashed border-emerald-300 text-center flex flex-col items-center justify-center space-y-3">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-lg shadow-emerald-600/20">
                  <Smartphone size={26} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 mb-1">
                    ফাইল বা সার্কুলার সিলেক্ট করুন
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    হোয়াটসঅ্যাপ বা মেসেঞ্জার থেকে পাওয়া <strong className="text-emerald-700">এক বা একাধিক সার্কুলার ফাইল</strong> (PDF বা ছবি) একসাথে বাছতে পারবেন—প্রতিটি স্বয়ংক্রিয়ভাবে AI দিয়ে পড়া ও Archive.org-এ আপলোড হবে।
                  </p>
                </div>

                <div className="pt-1">
                  <input 
                    type="file"
                    ref={fileInputRef}
                    accept=".pdf,image/*"
                    multiple
                    onChange={handleFastIngestFile}
                    className="hidden"
                    id="fast-ingest-file"
                  />
                  <label
                    htmlFor="fast-ingest-file"
                    onClick={() => {
                      if (activeTab === 'ai_inbox') {
                        setActiveTab('fast_ingest');
                      }
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl text-xs font-black shadow-md transition-all cursor-pointer active:scale-95"
                  >
                    <Upload size={14} />{' '}
                    {hasActiveBackgroundWork
                      ? 'চলমানের পাশাপাশি নতুন ফাইল যুক্ত করুন'
                      : batchItems.length > 0 || stagedBatchItems.length > 0
                      ? 'সারির সাথে নতুন ফাইল যুক্ত করুন'
                      : 'ফাইল আপলোড'}
                  </label>
                </div>
              </div>

              {/* Right Card (Admin Only): AI সরকারি ইনবক্স */}
              {!isUploaderMode && (() => {
                const inboxSummary = buildAiInboxCardSummary(aiInboxItems);
                return (
                <div
                  className={`p-6 rounded-3xl border-2 text-center flex flex-col items-center justify-center space-y-3 transition-all ${
                    activeTab === 'ai_inbox'
                      ? 'bg-gradient-to-br from-blue-50 to-slate-50 border-blue-500 shadow-md shadow-blue-500/10'
                      : 'bg-gradient-to-br from-slate-50 to-blue-50/50 border-dashed border-slate-300 hover:border-blue-400'
                  }`}
                >
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-900 text-emerald-400 flex items-center justify-center shadow-lg shadow-slate-900/20">
                    <Sparkles size={26} />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center justify-center gap-2 mb-1">
                      <h3 className="text-base font-black text-slate-900">
                        AI সরকারি ইনবক্স
                      </h3>
                      {hasActiveAiInboxWork && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-black">
                          <Loader2 size={11} className="animate-spin" />
                          <span>
                            আপলোড চলছে (
                            {toBengaliDigits(
                              aiInboxQueue.filter((q) => q.status === 'done').length
                            )}
                            /{toBengaliDigits(aiInboxQueue.length)})
                          </span>
                        </span>
                      )}
                      {aiInboxItems.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black">
                          {toBengaliDigits(aiInboxItems.length)}টি
                        </span>
                      )}
                    </div>
                    {aiInboxItems.length > 0 && inboxSummary.latestArrivalText && (
                      <div className="flex items-center justify-center mb-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-white/90 border border-slate-200/90 text-[11px] font-semibold text-slate-600 shadow-xs">
                          <Clock size={11} className="text-emerald-600 shrink-0" />
                          <span>সর্বশেষ সংগ্রহ:</span>
                          <span className="font-bold text-slate-800 tabular-nums">
                            {inboxSummary.latestArrivalText.replace(/\s*:\s*/, ' · ')}
                          </span>
                        </span>
                      </div>
                    )}
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      {aiInboxItems.length > 0 ? (
                        inboxSummary.pubDatesText ? (
                          <>
                            ইনবক্সে থাকা ডকুমেন্টগুলো <strong className="text-slate-700">{inboxSummary.institutionsText}</strong> থেকে <strong className="text-slate-700">{inboxSummary.pubDatesText} খ্রি:</strong> তারিখে পাবলিশ হয়েছে—অনুমোদনের আগে Archive.org-এ আপলোড হয় না।
                          </>
                        ) : (
                          <>
                            ইনবক্সে থাকা ডকুমেন্টগুলো <strong className="text-slate-700">{inboxSummary.institutionsText}</strong> থেকে সংগৃহীত নতুন সার্কুলার ও গেজেট—অনুমোদনের আগে Archive.org-এ আপলোড হয় না।
                          </>
                        )
                      ) : (
                        <>
                          বাংলাদেশ ব্যাংক, সরকারি ব্যাংক ও সকল মন্ত্রণালয়ের পোর্টাল থেকে <strong className="text-slate-700">AI এজেন্ট দিয়ে নতুন সার্কুলার ও গেজেট</strong> খুঁজে আনুন—অনুমোদনের আগে Archive.org-এ আপলোড হয় না।
                        </>
                      )}
                    </p>
                  </div>

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setActiveTab(prev => (prev === 'ai_inbox' ? 'fast_ingest' : 'ai_inbox'))}
                      className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl text-xs font-black shadow-md transition-all cursor-pointer active:scale-95 ${
                        activeTab === 'ai_inbox'
                          ? 'bg-blue-600 hover:bg-blue-700 text-white'
                          : 'bg-slate-900 hover:bg-slate-800 text-white'
                      }`}
                    >
                      <Sparkles size={14} className="text-emerald-400" />
                      <span>
                        {activeTab === 'ai_inbox'
                          ? 'ইনবক্স খোলা আছে · আপলোড ফর্মে ফিরুন'
                          : 'AI সরকারি ইনবক্স খুলুন'}
                      </span>
                    </button>
                  </div>
                </div>
                );
              })()}
            </div>
          )}

          {/* TAB 2: FAST INGEST / 1-CLICK MOBILE SHARE */}
          {activeTab === 'fast_ingest' && (
            <div className="space-y-6">

              {/* চলমান আপলোডের পাশাপাশি নতুন ডকুমেন্ট প্রস্তুতি বক্স (Staging Draft Box) */}
              {(stagedBatchItems.length > 0 || isMergingStagedPdf) && (() => {
                const stagedDupItems = stagedBatchItems.filter(it => it.status === 'duplicate');
                return (
                  <div
                    ref={stagedPanelRef}
                    className="bg-white border-2 border-emerald-300 rounded-3xl p-5 space-y-4 shadow-sm scroll-mt-20 animate-in fade-in duration-200"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-100 pb-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                          {isMergingStagedPdf ? <Loader2 size={16} className="animate-spin" /> : <Layers size={16} />}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-xs font-black text-slate-900">
                              নতুন ডকুমেন্ট প্রস্তুতি ({toBengaliDigits(stagedBatchItems.length)}টি ফাইল)
                            </h4>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                              {isBatchRunning || isMergingSinglePdf
                                ? 'চলমান কাজের পাশাপাশি নিরাপদ সারি'
                                : 'পূর্বের সারি অক্ষত রেখে নতুন প্রস্তুতি'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 font-bold mt-0.5">
                            {isMergingStagedPdf
                              ? (stagedPdfMergeStatus || 'পরবর্তী ডকুমেন্টের একক PDF পেছনে প্রস্তুত হচ্ছে — এটি শেষ হলেই স্বয়ংক্রিয় সারিতে যুক্ত হবে...')
                              : 'পূর্বের সারি অক্ষত রেখেই ↑ / ↓ দিয়ে পাতার ক্রম ঠিক করে নিচের যেকোনো একটি অপশন থেকে আপলোড করুন।'}
                          </p>
                        </div>
                      </div>
                      {!isMergingStagedPdf && (
                        <button
                          type="button"
                          onClick={() => {
                            stagedPreScanAbortRef.current = true;
                            setStagedPreScanProgress(null);
                            stagedBatchItemsRef.current = [];
                            setStagedBatchItems([]);
                          }}
                          className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                          title="নতুন প্রস্তুতি বাতিল করুন"
                        >
                          <X size={15} />
                        </button>
                      )}
                    </div>

                    {isMergingStagedPdf && (
                      <div className="p-3.5 rounded-2xl bg-emerald-50 border-2 border-emerald-200 text-emerald-950 flex items-center gap-2.5 text-xs font-black animate-in fade-in">
                        <Loader2 size={16} className="animate-spin text-emerald-600 shrink-0" />
                        <span>{stagedPdfMergeStatus || 'সব পাতা মিলে ১টি একক PDF তৈরি হচ্ছে...'}</span>
                      </div>
                    )}

                    {stagedBatchItems.length > 0 && (
                      <>
                        <div className="p-4 rounded-2xl bg-emerald-50/60 border-2 border-emerald-200 space-y-3">
                          {(stagedPreScanProgress || stagedDupItems.length > 0) && (
                            <div className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs font-bold ${
                              stagedDupItems.length > 0
                                ? 'bg-amber-50 border-amber-300 text-amber-950'
                                : 'bg-white border-emerald-200 text-emerald-900'
                            }`}>
                              <div className="flex items-center gap-2">
                                {stagedPreScanProgress && stagedPreScanProgress.scanned < stagedPreScanProgress.total ? (
                                  <Loader2 size={14} className="animate-spin text-emerald-600 shrink-0" />
                                ) : stagedDupItems.length > 0 ? (
                                  <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                                ) : (
                                  <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                                )}
                                <span>
                                  {stagedPreScanProgress && stagedPreScanProgress.scanned < stagedPreScanProgress.total
                                    ? `প্রি-স্ক্যান চলছে: ${toBengaliDigits(stagedPreScanProgress.scanned)}/${toBengaliDigits(stagedPreScanProgress.total)}টি ফাইল যাচাই হয়েছে${stagedDupItems.length > 0 ? ` (${toBengaliDigits(stagedDupItems.length)}টি ডুপ্লিকেট ধরা পড়েছে)` : ''}...`
                                    : stagedDupItems.length > 0
                                    ? `প্রি-স্ক্যানে ${toBengaliDigits(stagedDupItems.length)}টি ডুপ্লিকেট ফাইল ধরা পড়েছে (স্বয়ংক্রিয়ভাবে চিহ্নিত ও আলাদা রাখা হয়েছে)।`
                                    : `প্রি-স্ক্যান সম্পন্ন: নির্বাচিত ${toBengaliDigits(stagedBatchItems.length)}টি ফাইলে কোনো ডুপ্লিকেট নেই।`}
                                </span>
                              </div>
                              {stagedDupItems.length > 0 && (
                                <button
                                  type="button"
                                  onClick={handleRemoveAllDuplicateStagedItems}
                                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black transition-all cursor-pointer flex items-center gap-1"
                                >
                                  <Trash2 size={11} /> সব ডুপ্লিকেট বাদ দিন ({toBengaliDigits(stagedDupItems.length)})
                                </button>
                              )}
                            </div>
                          )}

                          <p className="text-xs font-black text-slate-800 text-center">
                            ধরন নির্বাচন করুন — পূর্বের তালিকার কোনো ক্ষতি না করেই নতুনগুলো সারিতে যুক্ত হয়ে আপলোড শুরু হবে:
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
                            <button
                              type="button"
                              disabled={isMergingStagedPdf}
                              onClick={() => void handleConfirmStagedBatchMode('independent')}
                              className="p-3.5 rounded-2xl border-2 border-emerald-300 bg-white hover:border-emerald-500 hover:bg-emerald-50/40 shadow-xs hover:shadow-md transition-all cursor-pointer active:scale-[0.99] text-left group disabled:opacity-50"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-black text-slate-900 flex items-center gap-1.5 group-hover:text-emerald-800">
                                  <Layers size={15} className="text-emerald-600 shrink-0" />
                                  আলাদা ডকুমেন্ট
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black shrink-0">
                                  সারিতে দিন
                                </span>
                              </div>
                              <p className="text-[11px] font-bold text-slate-500 mt-1.5 leading-snug">
                                ভিন্ন ভিন্ন নথি হলে পূর্বের সারি অক্ষত রেখে আলাদা আলাদা ডকুমেন্ট হিসেবে আপলোড হবে।
                              </p>
                            </button>

                            <button
                              type="button"
                              disabled={isMergingStagedPdf}
                              onClick={() => void handleConfirmStagedBatchMode('merged_pdf')}
                              className="p-3.5 rounded-2xl border-2 border-indigo-300 bg-white hover:border-indigo-500 hover:bg-indigo-50/40 shadow-xs hover:shadow-md transition-all cursor-pointer active:scale-[0.99] text-left group disabled:opacity-50"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-black text-slate-900 flex items-center gap-1.5 group-hover:text-indigo-800">
                                  <FileText size={15} className="text-indigo-600 shrink-0" />
                                  ১টি একক PDF
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-black shrink-0">
                                  ১ ফাইলে দিন
                                </span>
                              </div>
                              <p className="text-[11px] font-bold text-slate-500 mt-1.5 leading-snug">
                                শুধু এই নির্বাচিত পাতাগুলো মিলে ১টি একক PDF তৈরি হয়ে সারিতে যুক্ত ও আপলোড হবে।
                              </p>
                            </button>

                            <button
                              type="button"
                              disabled={isMergingStagedPdf}
                              onClick={() => void handleConfirmStagedBatchMode('serial')}
                              className="p-3.5 rounded-2xl border-2 border-amber-300 bg-white hover:border-amber-500 hover:bg-amber-50/40 shadow-xs hover:shadow-md transition-all cursor-pointer active:scale-[0.99] text-left group disabled:opacity-50"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-black text-slate-900 flex items-center gap-1.5 group-hover:text-amber-800">
                                  <Hash size={15} className="text-amber-600 shrink-0" />
                                  সিরিয়াল অনুযায়ী
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black shrink-0">
                                  সিরিয়াল লক
                                </span>
                              </div>
                              <p className="text-[11px] font-bold text-slate-500 mt-1.5 leading-snug">
                                সাজানো ↑ / ↓ ক্রম ধরে পেজ-বাই-পেজ আলাদা সিরিয়াল লক হয়ে আপলোড ও মিসিং পেজ যাচাই হবে।
                              </p>
                            </button>
                          </div>
                        </div>

                        <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                          {stagedBatchItems.map((item, idx) => (
                            <div
                              key={item.localId}
                              className={`p-2.5 rounded-2xl border flex items-center justify-between gap-3 text-xs ${
                                item.status === 'duplicate'
                                  ? 'bg-amber-50/90 border-amber-300'
                                  : 'bg-slate-50 border-slate-200'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="w-6 h-6 rounded-md bg-white border border-slate-200 text-[10px] font-black text-slate-700 flex items-center justify-center shrink-0">
                                  #{toBengaliDigits(idx + 1)}
                                </span>
                                <div className="min-w-0">
                                  <p className="font-black text-slate-800 truncate">{item.file.name}</p>
                                  <p className="text-[10px] font-bold text-slate-500">{item.sizeLabel}</p>
                                  {item.status === 'duplicate' && item.duplicateInfo && (
                                    <p className="text-[10px] font-bold text-amber-800 mt-0.5 truncate">
                                      ⚠️ {item.duplicateInfo.reason}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {item.status === 'queued' && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={idx === 0}
                                      onClick={() => moveStagedBatchItem(idx, -1)}
                                      className="p-1 rounded-md bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                                      title="এক ধাপ ওপরে নিন"
                                    >
                                      <ArrowUp size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === stagedBatchItems.length - 1}
                                      onClick={() => moveStagedBatchItem(idx, 1)}
                                      className="p-1 rounded-md bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                                      title="এক ধাপ নিচে নিন"
                                    >
                                      <ArrowDown size={12} />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveStagedBatchItem(item.localId)}
                                  className="p-1 rounded-md bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="তালিকা থেকে বাদ দিন"
                                >
                                  <X size={12} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                );
              })()}

              {/* Multi-File Batch Upload Progress Queue */}
              {batchItems.length > 0 && (() => {
                const isSerialBatch = batchItems.some(it => it.uploadMode === 'serial');
                const allMergedPdfBatch = batchItems.length > 0 && batchItems.every(it => it.uploadMode === 'merged_pdf');
                const isMergedPdfBatch = allMergedPdfBatch || (batchUploadMode === 'merged_pdf' && batchItems.length === 1);
                const hasAnyMergedItem = batchItems.some(it => it.uploadMode === 'merged_pdf');
                const failedBatchItems = batchItems.filter(it => it.status === 'error');
                const preScanDupItems = batchItems.filter(it => it.status === 'duplicate');
                const awaitingModeChoice =
                  batchItems.length > 1 &&
                  !isBatchRunning &&
                  !isMergingSinglePdf &&
                  !batchUploadMode &&
                  batchItems.every(it => (it.status === 'queued' || it.status === 'duplicate') && !it.uploadMode);

                return (
                <div
                  ref={batchPanelRef}
                  className="bg-white border-2 border-indigo-200 rounded-3xl p-5 space-y-4 shadow-sm scroll-mt-20 animate-in fade-in duration-200"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                        isBatchRunning || isMergingSinglePdf ? 'bg-indigo-600 text-white' : awaitingModeChoice ? 'bg-amber-500 text-white' : 'bg-emerald-600 text-white'
                      }`}>
                        {isBatchRunning || isMergingSinglePdf ? <Loader2 size={16} className="animate-spin" /> : awaitingModeChoice ? <Layers size={16} /> : <CheckCircle2 size={16} />}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-xs font-black text-slate-900">
                            {isMergedPdfBatch
                              ? 'একক PDF কনভার্ট ও আপলোড'
                              : isSerialBatch
                              ? 'সিরিয়াল-লক ব্যাচ আপলোড'
                              : hasAnyMergedItem
                              ? 'একক PDF ও স্বয়ংক্রিয় আপলোড সারি'
                              : batchItems.length === 1
                              ? 'ফাইল আপলোড ও প্রসেস'
                              : 'একাধিক ফাইল ব্যাচ আপলোড'}{' '}
                            ({toBengaliDigits(batchItems.filter(i => i.status === 'done').length)}/{toBengaliDigits(batchItems.length)} সম্পন্ন)
                          </h4>
                          {(isMergedPdfBatch || hasAnyMergedItem) && (
                            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-black">
                              {isMergedPdfBatch ? 'একক PDF মোড' : 'চলমান সারি (Auto-Queue)'}
                            </span>
                          )}
                          {isSerialBatch && (
                            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-black">
                              সিরিয়াল লক সক্রিয়
                            </span>
                          )}
                          {batchLotStatus && (
                            <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-black">
                              দল {toBengaliDigits(batchLotStatus.currentLot)}/{toBengaliDigits(batchLotStatus.totalLots)} (#{batchLotStatus.lotRangeLabel})
                            </span>
                          )}
                          {isBatchRunning && isWakeLockActive && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                              স্ক্রিন সজাগ আছে (ডুয়াল-লক সক্রিয়)
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 font-bold mt-0.5">
                          {isMergingSinglePdf
                            ? (singlePdfMergeStatus || 'সবগুলো পাতা সাজানো ক্রম অনুযায়ী ১টি একক PDF ফাইলে রূপান্তর করা হচ্ছে...')
                            : batchLotStatus && batchLotStatus.customStatusMessage
                            ? batchLotStatus.customStatusMessage
                            : batchLotStatus && batchLotStatus.cooldownRemainingSec > 0
                            ? `দল ${toBengaliDigits(batchLotStatus.currentLot)}/${toBengaliDigits(batchLotStatus.totalLots)} সম্পন্ন — Archive.org সুরক্ষায় পরের ৫টির আগে ${toBengaliDigits(batchLotStatus.cooldownRemainingSec)} সেকেন্ড বিরতি চলছে...`
                            : isBatchRunning && isMergedPdfBatch
                            ? 'সবগুলো পাতা মিলে তৈরি ১টি একক PDF ফাইল AI দিয়ে পড়ে সরাসরি Archive.org-এ জমা হচ্ছে...'
                            : isBatchRunning
                            ? '৫টি করে অটো-লট ও ৪৫ সে. বিরতি মেনে একটির পর একটি ফাইল AI দিয়ে পড়ে সরাসরি Archive.org-এ জমা হচ্ছে...'
                            : awaitingModeChoice
                            ? `${toBengaliDigits(batchItems.length)}টি ফাইল যুক্ত হয়েছে — প্রয়োজনে ↑ / ↓ দিয়ে পাতার ক্রম ঠিক করে নিচের একটি অপশনে ক্লিক করুন।`
                            : 'ব্যাচ প্রসেস শেষ হয়েছে। সম্পন্ন হওয়া নথিগুলো "অপেক্ষমাণ নথি" ট্যাবে জমা হয়েছে।'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {onMinimize && (isBatchRunning || isMergingSinglePdf || isMergingStagedPdf || batchItems.length > 0) && (
                        <button
                          type="button"
                          onClick={onMinimize}
                          className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-[11px] font-black transition-all cursor-pointer flex items-center gap-1"
                          title="চলমান আপলোড ব্যাকগ্রাউন্ডে চালু রেখে অ্যাপের অন্য কাজ করুন"
                        >
                          <Minimize2 size={12} /> মিনিমাইজ
                        </button>
                      )}
                      {isBatchRunning && (
                        <button
                          type="button"
                          onClick={() => { batchAbortRef.current = true; }}
                          className="px-3 py-1.5 bg-rose-100 hover:bg-rose-200 text-rose-800 rounded-xl text-[11px] font-black transition-all cursor-pointer"
                        >
                          বাকিগুলো থামান
                        </button>
                      )}
                      {!isBatchRunning && !isMergingSinglePdf && !awaitingModeChoice && batchItems.some(i => i.status === 'error' || i.status === 'queued') && (
                        <button
                          type="button"
                          onClick={() => void runBatchUploadQueue(batchItems)}
                          className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-black transition-all cursor-pointer flex items-center gap-1"
                        >
                          <RefreshCw size={12} /> বাকি/ব্যর্থ ফাইল আবার চালান
                        </button>
                      )}
                      {!isBatchRunning && !isMergingSinglePdf && batchItems.some(i => i.status === 'done') && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('pending')}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-black transition-all cursor-pointer flex items-center gap-1"
                        >
                          <ArrowRight size={12} /> অপেক্ষমাণ তালিকায় যান
                        </button>
                      )}
                      {!isBatchRunning && !isMergingSinglePdf && (
                        <button
                          type="button"
                          onClick={() => {
                            batchPreScanAbortRef.current = true;
                            setBatchPreScanProgress(null);
                            batchItemsRef.current = [];
                            setBatchItems([]);
                            setBatchUploadMode(null);
                            setIsMergingSinglePdf(false);
                            setSinglePdfMergeStatus(null);
                            setSerialCheckResult(null);
                            setIsCheckingSerialPages(false);
                          }}
                          className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                          title="তালিকা পরিষ্কার করুন"
                        >
                          <X size={15} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* একক PDF তৈরির লাইভ অগ্রগতি */}
                  {isMergingSinglePdf && (
                    <div className="p-3.5 rounded-2xl bg-indigo-50 border-2 border-indigo-200 text-indigo-900 flex items-center gap-2.5 text-xs font-black animate-in fade-in">
                      <Loader2 size={16} className="animate-spin text-indigo-600 shrink-0" />
                      <span>{singlePdfMergeStatus || 'সব পাতা মিলে ১টি একক PDF তৈরি হচ্ছে...'}</span>
                    </div>
                  )}

                  {/* ২ বা ততোধিক ফাইল সিলেক্ট করার পর মোড নির্বাচন (সিলেক্ট করা মাত্রই আপলোড শুরু হবে) */}
                  {awaitingModeChoice && (
                    <div className="p-4 rounded-2xl bg-indigo-50/70 border-2 border-indigo-200 space-y-3 animate-in fade-in duration-200">
                      {(batchPreScanProgress || preScanDupItems.length > 0) && (
                        <div className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs font-bold ${
                          preScanDupItems.length > 0
                            ? 'bg-amber-50 border-amber-300 text-amber-950'
                            : 'bg-white border-indigo-200 text-indigo-900'
                        }`}>
                          <div className="flex items-center gap-2">
                            {batchPreScanProgress && batchPreScanProgress.scanned < batchPreScanProgress.total ? (
                              <Loader2 size={14} className="animate-spin text-indigo-600 shrink-0" />
                            ) : preScanDupItems.length > 0 ? (
                              <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                            ) : (
                              <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                            )}
                            <span>
                              {batchPreScanProgress && batchPreScanProgress.scanned < batchPreScanProgress.total
                                ? `প্রি-স্ক্যান চলছে: ${toBengaliDigits(batchPreScanProgress.scanned)}/${toBengaliDigits(batchPreScanProgress.total)}টি ফাইল যাচাই হয়েছে${preScanDupItems.length > 0 ? ` (${toBengaliDigits(preScanDupItems.length)}টি ডুপ্লিকেট ধরা পড়েছে)` : ''}...`
                                : preScanDupItems.length > 0
                                ? `প্রি-স্ক্যানে ${toBengaliDigits(preScanDupItems.length)}টি ডুপ্লিকেট ফাইল ধরা পড়েছে (স্বয়ংক্রিয়ভাবে চিহ্নিত ও আলাদা রাখা হয়েছে)।`
                                : `প্রি-স্ক্যান সম্পন্ন: নির্বাচিত ${toBengaliDigits(batchItems.length)}টি ফাইলে কোনো প্রি-আপলোড ডুপ্লিকেট নেই।`}
                            </span>
                          </div>
                          {preScanDupItems.length > 0 && (
                            <button
                              type="button"
                              onClick={handleRemoveAllDuplicateBatchItems}
                              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black transition-all cursor-pointer flex items-center gap-1"
                            >
                              <Trash2 size={11} /> সব ডুপ্লিকেট বাদ দিন ({toBengaliDigits(preScanDupItems.length)})
                            </button>
                          )}
                        </div>
                      )}

                      <p className="text-xs font-black text-slate-800 text-center">
                        আপলোডের ধরন নির্বাচন করুন — যেকোনো একটিতে ক্লিক করা মাত্রই আপলোড শুরু হবে:
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
                        <button
                          type="button"
                          disabled={isMergingSinglePdf}
                          onClick={() => void handleSelectBatchModeAndStart('independent')}
                          className="p-3.5 rounded-2xl border-2 border-emerald-300 bg-white hover:border-emerald-500 hover:bg-emerald-50/40 shadow-xs hover:shadow-md transition-all cursor-pointer active:scale-[0.99] text-left group disabled:opacity-50"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black text-slate-900 flex items-center gap-1.5 group-hover:text-emerald-800">
                              <Layers size={15} className="text-emerald-600 shrink-0" />
                              আলাদা ডকুমেন্ট
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black shrink-0">
                              শুরু করুন
                            </span>
                          </div>
                          <p className="text-[11px] font-bold text-slate-500 mt-1.5 leading-snug">
                            আলাদা আলাদা নথি হলে ৫টি করে অটো-লট ও ৪৫ সে. বিরতিতে সবগুলো আপলোড হবে।
                          </p>
                        </button>

                        <button
                          type="button"
                          disabled={isMergingSinglePdf}
                          onClick={() => void handleSelectBatchModeAndStart('merged_pdf')}
                          className="p-3.5 rounded-2xl border-2 border-indigo-300 bg-white hover:border-indigo-500 hover:bg-indigo-50/40 shadow-xs hover:shadow-md transition-all cursor-pointer active:scale-[0.99] text-left group disabled:opacity-50"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black text-slate-900 flex items-center gap-1.5 group-hover:text-indigo-800">
                              <FileText size={15} className="text-indigo-600 shrink-0" />
                              ১টি একক PDF
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-black shrink-0">
                              ১ ফাইলে আপলোড
                            </span>
                          </div>
                          <p className="text-[11px] font-bold text-slate-500 mt-1.5 leading-snug">
                            সবগুলো পাতা (↑ / ↓ ক্রমে) ১টি একক PDF ফাইলে রূপান্তর হয়ে একবারেই Archive.org-এ আপলোড হবে।
                          </p>
                        </button>

                        <button
                          type="button"
                          disabled={isMergingSinglePdf}
                          onClick={() => void handleSelectBatchModeAndStart('serial')}
                          className="p-3.5 rounded-2xl border-2 border-amber-300 bg-white hover:border-amber-500 hover:bg-amber-50/40 shadow-xs hover:shadow-md transition-all cursor-pointer active:scale-[0.99] text-left group disabled:opacity-50"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black text-slate-900 flex items-center gap-1.5 group-hover:text-amber-800">
                              <Hash size={15} className="text-amber-600 shrink-0" />
                              সিরিয়াল অনুযায়ী
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black shrink-0">
                              সিরিয়াল লক
                            </span>
                          </div>
                          <p className="text-[11px] font-bold text-slate-500 mt-1.5 leading-snug">
                            সাজানো ↑ / ↓ ক্রম ধরে পেজ-বাই-পেজ সিরিয়াল লক হয়ে আপলোড ও মিসিং পেজ যাচাই হবে।
                          </p>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* সিরিয়াল-লক আপলোড শেষে এআই মিসিং-পেজ যাচাইয়ের ফলাফল (সবুজ / লাল মেসেজ) */}
                  {!isBatchRunning && isSerialBatch && isCheckingSerialPages && (
                    <div className="p-3.5 rounded-2xl bg-indigo-50 border-2 border-indigo-200 text-indigo-900 flex items-center gap-2.5 text-xs font-black animate-in fade-in">
                      <Loader2 size={16} className="animate-spin text-indigo-600 shrink-0" />
                      <span>🤖 এআই সবগুলো পেজের ক্রম ও মিসিং পেজ আছে কিনা যাচাই করছে...</span>
                    </div>
                  )}

                  {!isBatchRunning && isSerialBatch && !isCheckingSerialPages && serialCheckResult && (
                    serialCheckResult.success ? (
                      serialCheckResult.hasMissingPages ? (
                        <div className="p-4 rounded-2xl bg-rose-50 border-2 border-rose-400 text-rose-950 space-y-2 shadow-xs animate-in fade-in">
                          <div className="flex items-start gap-2.5">
                            <AlertTriangle size={18} className="text-rose-600 shrink-0 mt-0.5" />
                            <div className="space-y-1 flex-1 min-w-0">
                              <p className="text-xs font-black text-rose-900">
                                {serialCheckResult.summaryMessage || 'সতর্কতা: সিরিয়াল সার্কুলারে পেজ মিসিং পাওয়া গেছে!'}
                              </p>
                              {Array.isArray(serialCheckResult.missingItems) && serialCheckResult.missingItems.length > 0 && (
                                <ul className="space-y-1 pt-0.5">
                                  {serialCheckResult.missingItems.map((m, mIdx) => (
                                    <li key={mIdx} className="text-[11px] font-bold text-rose-800 flex items-start gap-1.5">
                                      <span className="text-rose-600 font-black shrink-0">•</span>
                                      <span>{m.message}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-400 text-emerald-950 shadow-xs animate-in fade-in">
                          <div className="flex items-start gap-2.5">
                            <CheckCircle2 size={18} className="text-emerald-600 shrink-0 mt-0.5" />
                            <div className="space-y-0.5">
                              <p className="text-xs font-black text-emerald-900">
                                কোনো পেজ মিসিং নেই — সবগুলো পেজ সম্পূর্ণ রয়েছে
                              </p>
                              <p className="text-[11px] font-bold text-emerald-800">
                                {serialCheckResult.summaryMessage || 'এআই যাচাইয়ে সবগুলো সিরিয়াল পেজের ধারাবাহিকতা সঠিক পাওয়া গেছে।'}
                              </p>
                            </div>
                          </div>
                        </div>
                      )
                    ) : (
                      <div className="p-3.5 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-950 flex flex-wrap items-center justify-between gap-2 animate-in fade-in">
                        <div className="flex items-center gap-2 text-xs font-bold">
                          <AlertCircle size={16} className="text-amber-600 shrink-0" />
                          <span>{serialCheckResult.error || 'এআই পেজ যাচাই সম্পন্ন করতে পারেনি।'}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void runSerialMissingPageCheck(batchItems)}
                          className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black cursor-pointer flex items-center gap-1"
                        >
                          <RefreshCw size={11} /> পুনরায় যাচাই করুন
                        </button>
                      </div>
                    )
                  )}

                  {/* ব্যর্থ হওয়া ফাইলের সিরিয়াল নম্বর স্পষ্টভাবে জানানো */}
                  {!isBatchRunning && failedBatchItems.length > 0 && (
                    <div className="p-3.5 rounded-2xl bg-rose-50 border-2 border-rose-200 text-rose-900 space-y-1">
                      <div className="flex items-start gap-2">
                        <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <p className="text-xs font-black">
                            সতর্কতা: মোট {toBengaliDigits(batchItems.length)}টি ফাইলের মধ্যে{' '}
                            {failedBatchItems
                              .map(f => `#${toBengaliDigits(f.serialPosition || (batchItems.findIndex(x => x.localId === f.localId) + 1))}`)
                              .join(', ')}{' '}
                            নম্বর ফাইলটি আপলোড হয়নি!
                          </p>
                          <p className="text-[11px] font-bold text-rose-700">
                            {isSerialBatch
                              ? 'নিচের ব্যর্থ হওয়া নম্বরের পাশে "ম্যানুয়ালি ফাইল দিন" বা "পুনরায় চেষ্টা" বাটনে ক্লিক করলে সেটি ঠিক তার আসল সিরিয়াল জায়গাতেই (মাঝখানে) বসে যাবে।'
                              : 'নিচের ব্যর্থ হওয়া ফাইলগুলোতে "পুনরায় চেষ্টা" অথবা "ম্যানুয়ালি ফাইল দিন" বাটনে ক্লিক করে আলাদাভাবে আপলোড করতে পারেন।'}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {batchItems.map((item, idx) => (
                      <div
                        key={item.localId}
                        className={`p-3 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                          item.status === 'done'
                            ? 'bg-emerald-50/70 border-emerald-200'
                            : item.status === 'uploading'
                            ? 'bg-indigo-50/90 border-indigo-300'
                            : item.status === 'duplicate'
                            ? 'bg-amber-50/90 border-amber-300'
                            : item.status === 'error'
                            ? 'bg-rose-50/80 border-rose-200'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <span className="w-6 h-6 rounded-md bg-white border border-slate-200 text-[10px] font-black text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                            #{toBengaliDigits(item.serialPosition || idx + 1)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="font-black text-slate-800 truncate">
                              {item.title || item.file.name}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-slate-500">
                              <span className="truncate max-w-[200px]">{item.file.name}</span>
                              <span>• {item.sizeLabel}</span>
                              {item.archiveId && <span className="text-emerald-700 font-mono">ID: {item.archiveId}</span>}
                            </div>
                            {item.status === 'duplicate' && item.duplicateInfo && (
                              <div className="mt-1.5 w-full p-2 rounded-xl bg-amber-100/80 border border-amber-300 text-amber-950 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className="text-[11px] font-black">
                                    ⚠️ এটি পূর্বেই আপলোড করা হয়েছে (
                                    {item.duplicateInfo.matchSource === 'batch_intra'
                                      ? 'একই ব্যাচের ফাইল'
                                      : item.duplicateInfo.location === 'pending'
                                      ? 'অপেক্ষমাণ তালিকায়'
                                      : 'মূল ভল্টে'}
                                    )
                                  </p>
                                  {typeof item.duplicateInfo.similarityPercent === 'number' && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-amber-200 text-amber-950 text-[10px] font-black">
                                      {toBengaliDigits(item.duplicateInfo.similarityPercent)}% মিল
                                    </span>
                                  )}
                                  {typeof item.duplicateInfo.matchedPageNumber === 'number' && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-amber-200 text-amber-950 text-[10px] font-black">
                                      পূর্বের পেজ #{toBengaliDigits(item.duplicateInfo.matchedPageNumber)}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] font-bold">
                                  পূর্বের শিরোনাম: &ldquo;{item.duplicateInfo.matchedTitle}&rdquo;
                                  {item.duplicateInfo.matchedDocDate ? ` • তারিখ: ${item.duplicateInfo.matchedDocDate}` : ''}
                                </p>
                                <p className="text-[10px] text-amber-800">{item.duplicateInfo.reason}</p>
                              </div>
                            )}
                            {item.error && (
                              <p className="text-[11px] font-bold text-rose-700 mt-1 break-words">{item.error}</p>
                            )}
                          </div>
                        </div>

                        <div className="shrink-0 flex flex-wrap items-center gap-1.5 self-end sm:self-center">
                          {awaitingModeChoice && (item.status === 'queued' || item.status === 'duplicate') && (
                            <div className="flex items-center gap-1 mr-1">
                              {item.status === 'queued' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => moveSerialBatchItem(idx, -1)}
                                    className="p-1 rounded-md bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                                    title="এক ধাপ ওপরে নিন"
                                  >
                                    <ArrowUp size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === batchItems.length - 1}
                                    onClick={() => moveSerialBatchItem(idx, 1)}
                                    className="p-1 rounded-md bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                                    title="এক ধাপ নিচে নিন"
                                  >
                                    <ArrowDown size={12} />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => handleRemoveBatchItem(item.localId)}
                                className="p-1 rounded-md bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="তালিকা থেকে বাদ দিন"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          )}
                          {item.status === 'queued' && (
                            <div className="flex items-center gap-1.5">
                              <span className="px-2.5 py-1 rounded-lg bg-slate-200 text-slate-700 text-[10px] font-black">
                                অপেক্ষায়...
                              </span>
                              {!awaitingModeChoice && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveBatchItem(item.localId)}
                                  className="p-1 rounded-md bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="শুরু হওয়ার আগে সারি থেকে সরিয়ে দিন"
                                >
                                  <X size={12} />
                                </button>
                              )}
                            </div>
                          )}
                          {item.status === 'uploading' && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-black">
                              <Loader2 size={11} className="animate-spin" /> {item.statusText || 'AI ও Archive.org...'}
                            </span>
                          )}
                          {item.status === 'done' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-black">
                              <CheckCircle2 size={11} /> {item.statusText || 'সম্পন্ন'}
                            </span>
                          )}
                          {item.status === 'duplicate' && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openBatchDuplicateComparison(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-[10px] font-black shadow-xs transition-all cursor-pointer active:scale-95"
                                title="পূর্বের নথি ও বর্তমান ফাইল পাশাপাশি মিলিয়ে দেখুন"
                              >
                                <Eye size={11} /> পাশাপাশি দেখুন
                              </button>
                              <button
                                type="button"
                                disabled={replacingBatchItemId === item.localId}
                                onClick={() => handleRemoveBatchItem(item.localId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-100 hover:bg-rose-200 disabled:opacity-50 text-rose-800 border border-rose-200 text-[10px] font-black shadow-xs transition-all cursor-pointer active:scale-95"
                                title="ডুপ্লিকেট ফাইলটি তালিকা থেকে বাতিল করুন"
                              >
                                <Trash2 size={11} /> বাতিল
                              </button>
                              {!isUploaderMode &&
                                item.duplicateInfo?.location === 'vault' &&
                                item.duplicateInfo.matchedId &&
                                item.duplicateInfo.matchSource !== 'batch_intra' && (
                                  <button
                                    type="button"
                                    disabled={isBatchRunning || replacingBatchItemId === item.localId}
                                    onClick={() => void handleReplaceVaultDocFromBatchItem(item)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-[10px] font-black shadow-xs transition-all cursor-pointer active:scale-95"
                                    title="নতুন ফাইল ও তথ্য দিয়ে পূর্বের মূল ভল্ট নথিটি নিরাপদে আপডেট করুন"
                                  >
                                    {replacingBatchItemId === item.localId ? (
                                      <Loader2 size={11} className="animate-spin" />
                                    ) : (
                                      <RefreshCw size={11} />
                                    )}
                                    পূর্বের নথি আপডেট করুন
                                  </button>
                                )}
                              {!isUploaderMode ? (
                                <button
                                  type="button"
                                  disabled={isBatchRunning || replacingBatchItemId === item.localId}
                                  onClick={() => void runBatchUploadQueue([item], new Set([item.localId]))}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-[10px] font-black shadow-xs transition-all cursor-pointer active:scale-95"
                                  title="সতর্কবার্তা উপেক্ষা করে এটি আলাদা নথি হিসেবে Archive.org-এ আপলোড করুন"
                                >
                                  <Upload size={11} /> উপেক্ষা করে আপলোড করুন
                                </button>
                              ) : (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={batchChallengeReasons[item.localId] || ''}
                                    onChange={(ev) =>
                                      setBatchChallengeReasons(prev => ({
                                        ...prev,
                                        [item.localId]: ev.target.value
                                      }))
                                    }
                                    disabled={isBatchRunning}
                                    placeholder="কেন ডুপ্লিকেট নয়? (ঐচ্ছিক)"
                                    className="px-2.5 py-1 rounded-xl border border-amber-300 bg-white text-[10px] font-bold text-slate-800 outline-none focus:border-indigo-500 w-44 sm:w-52"
                                  />
                                  <button
                                    type="button"
                                    disabled={isBatchRunning || replacingBatchItemId === item.localId}
                                    onClick={() => void runBatchUploadQueue([item], new Set([item.localId]))}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[10px] font-black shadow-xs transition-all cursor-pointer active:scale-95"
                                    title="এই ডকুমেন্টটি এডমিনের চূড়ান্ত যাচাই ও অনুমোদনের জন্য পাঠান"
                                  >
                                    <Send size={11} /> এডমিনের অনুমোদনের জন্য পাঠান
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                          {item.status === 'error' && (
                            <>
                              {!isBatchRunning && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void runBatchUploadQueue([item])}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-black transition-all cursor-pointer active:scale-95"
                                    title="এই ফাইলটি পুনরায় চেষ্টা করুন"
                                  >
                                    <RefreshCw size={10} /> পুনরায় চেষ্টা
                                  </button>
                                  <label
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-black transition-all cursor-pointer active:scale-95"
                                    title="এই সিরিয়াল জায়গায় ম্যানুয়ালি নতুন ফাইল বসিয়ে আপলোড করুন"
                                  >
                                    <Upload size={10} /> ম্যানুয়ালি ফাইল দিন
                                    <input
                                      type="file"
                                      accept=".pdf,image/*"
                                      className="hidden"
                                      onChange={(ev) => handleManualReplaceBatchItem(item.localId, ev)}
                                    />
                                  </label>
                                </>
                              )}
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-black">
                                <AlertCircle size={11} /> ব্যর্থ
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                );
              })()}

              {/* Ingest Form */}
              <form 
                ref={ingestFormRef} 
                onSubmit={handleFastIngestSubmit} 
                className="bg-white border-2 border-slate-200 rounded-3xl p-6 space-y-4 shadow-sm scroll-mt-20"
              >
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                  <span className="w-6 h-6 rounded-lg bg-blue-100 text-blue-700 font-black text-xs flex items-center justify-center">১</span>
                  <h4 className="text-xs font-black text-slate-800 uppercase tracking-wide">
                    সার্কুলারের তথ্য প্রদান করুন
                  </h4>
                </div>

                {/* সংযুক্ত ডকুমেন্টের স্ট্যাটাস ও আইকন - যাতে এডমিন স্পষ্ট বুঝতে পারেন ডকুমেন্ট যুক্ত হয়েছে */}
                {selectedFileMeta && (
                  <div className="p-3.5 bg-emerald-50/90 border-2 border-emerald-300 rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-sm animate-in fade-in slide-in-from-top-2 duration-300">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-md shadow-emerald-600/25 shrink-0">
                        <FileText size={20} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-black text-emerald-800 uppercase tracking-wide flex items-center gap-1">
                            <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />
                            ডকুমেন্ট যুক্ত হয়েছে
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-200/80 text-emerald-800 font-bold">
                            {selectedFileMeta.size}
                          </span>
                        </div>
                        <p className="text-xs font-black text-slate-800 truncate" title={selectedFileMeta.name}>
                          {selectedFileMeta.name}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleDirectServerAutoIngest}
                        disabled={isDirectServerSending || isSubmittingIngest}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-xl text-[11px] font-black shadow-sm transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                        title="ফর্ম পূরণের অপেক্ষা না করে সরাসরি সার্ভারে পাঠান—সার্ভারে পৌঁছানোর পর কম্পিউটার অফ করলেও কাজ চলবে"
                      >
                        {isDirectServerSending ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                        <span>{isDirectServerSending ? 'সার্ভারে পাঠানো হচ্ছে...' : 'সরাসরি সার্ভারে পাঠান (অটো)'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleClearSingleSelectedFile}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                        title="ডকুমেন্ট সরান"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </div>
                )}

                {directServerNotice && (
                  <div className="p-3 bg-indigo-50 border border-indigo-300 rounded-2xl flex items-start gap-2.5 text-xs font-bold text-indigo-900 animate-in fade-in">
                    <Loader2 size={16} className="animate-spin text-indigo-600 shrink-0 mt-0.5" />
                    <span>{directServerNotice}</span>
                  </div>
                )}

                {/* AI Analysis Loader & Status */}
                {isAnalyzingAI && (
                  <div className="p-3 bg-blue-50/90 border border-blue-300 rounded-2xl flex flex-wrap items-center justify-between gap-2.5 text-xs font-black text-blue-800">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin shrink-0"></div>
                      <span>
                        {aiRetryNotice
                          ? `⏳ জেমিনি সার্ভারে উচ্চ চাপ রয়েছে — ${toBengaliDigits(aiRetryNotice.remainingSec)} সেকেন্ড পর স্বয়ংক্রিয়ভাবে পুনরায় চেষ্টা করা হবে (চেষ্টা ${toBengaliDigits(aiRetryNotice.attempt)}/${toBengaliDigits(aiRetryNotice.maxAttempts)})...`
                          : '🤖 এআই ডকুমেন্টটি পড়ছে ও পূর্ববর্তী নথির সাথে মিল যাচাই করছে...'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {aiRetryNotice && (
                        <button
                          type="button"
                          onClick={() => aiRetrySkipRef.current?.()}
                          className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-black transition-all cursor-pointer flex items-center gap-1 shadow-xs"
                          title="সময় শেষ হওয়ার আগেই এখনই পুনরায় চেষ্টা করুন"
                        >
                          <RefreshCw size={12} />
                          <span>এখনই চেষ্টা করুন</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleDirectServerAutoIngest}
                        disabled={isDirectServerSending}
                        className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-black transition-all cursor-pointer flex items-center gap-1 shadow-xs"
                      >
                        <ArrowRight size={12} />
                        <span>অপেক্ষা না করে সরাসরি সার্ভারে পাঠান</span>
                      </button>
                    </div>
                  </div>
                )}

                {aiSuccessMessage && !isAnalyzingAI && (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-300 rounded-2xl flex items-center gap-2 text-xs font-black text-emerald-800 animate-in fade-in">
                    <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                    <span>{aiSuccessMessage}</span>
                  </div>
                )}

                {/* Smart AI Duplicate Warning Card with 3-Action Admin Decision Flow */}
                {aiDuplicateMatch && !isAnalyzingAI && (
                  <div className={`p-4 rounded-2xl border-2 space-y-2.5 animate-in fade-in shadow-sm ${
                    ignoreSingleDuplicate
                      ? 'bg-sky-50 border-sky-300 text-sky-950'
                      : 'bg-amber-50 border-amber-400 text-amber-950'
                  }`}>
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle size={20} className={`${ignoreSingleDuplicate ? 'text-sky-600' : 'text-amber-600'} shrink-0 mt-0.5`} />
                      <div className="space-y-1 flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-xs font-black">
                            {ignoreSingleDuplicate
                              ? '✓ সতর্কবার্তা উপেক্ষা করা হয়েছে — এডমিন এটিকে আলাদা নথি হিসেবে আপলোডের অনুমতি দিয়েছেন'
                              : '⚠️ সতর্কতা: এই ডকুমেন্টটি পূর্বেই আপলোড করা হয়েছে!'}
                          </p>
                          {typeof aiDuplicateMatch.similarityPercent === 'number' && !ignoreSingleDuplicate && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-200 text-amber-950 text-[10px] font-black">
                              {toBengaliDigits(aiDuplicateMatch.similarityPercent)}% মিল পাওয়া গেছে
                            </span>
                          )}
                          {typeof aiDuplicateMatch.matchedPageNumber === 'number' && !ignoreSingleDuplicate && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-200 text-amber-950 text-[10px] font-black">
                              পূর্বের পেজ #{toBengaliDigits(aiDuplicateMatch.matchedPageNumber)}
                            </span>
                          )}
                        </div>
                        <div className="p-2.5 rounded-xl bg-white/80 border border-amber-200/80 text-xs space-y-0.5">
                          <p className="font-black text-slate-900">
                            পূর্বের আপলোডকৃত নথির শিরোনাম: &ldquo;{aiDuplicateMatch.matchedTitle}&rdquo;
                          </p>
                          <p className="text-[11px] font-bold text-slate-600">
                            অবস্থান: {aiDuplicateMatch.location === 'pending' ? 'অপেক্ষমাণ তালিকা' : 'মূল ক্রাইটেরিয়া ভল্ট'}
                            {aiDuplicateMatch.matchedMemoNo ? ` • স্মারক: ${aiDuplicateMatch.matchedMemoNo}` : ''}
                            {aiDuplicateMatch.matchedDocDate ? ` • তারিখ: ${aiDuplicateMatch.matchedDocDate}` : ''}
                          </p>
                          <p className="text-[11px] font-medium text-amber-900">
                            যাচাইয়ের কারণ: {aiDuplicateMatch.reason}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={openSingleDuplicateComparison}
                        className="px-3 py-2 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl text-[11px] font-black shadow-xs transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                        title="পূর্বের নথি ও বর্তমান ফাইল পাশাপাশি মিলিয়ে দেখুন"
                      >
                        <Eye size={13} />
                        <span>পাশাপাশি দেখুন</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleClearSingleSelectedFile}
                        disabled={isReplacingVaultFromSingle}
                        className="px-3 py-2 bg-rose-100 hover:bg-rose-200 disabled:opacity-50 text-rose-900 border border-rose-300 rounded-xl text-[11px] font-black shadow-xs transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                        title="আপলোড না করে বর্তমান ফাইলটি সরিয়ে ফেলুন"
                      >
                        <Trash2 size={13} />
                        <span>বাতিল করুন (ফাইল সরান)</span>
                      </button>
                      {!isUploaderMode && aiDuplicateMatch.location !== 'pending' && (
                        <button
                          type="button"
                          onClick={() => void handleReplaceVaultDocFromSingle()}
                          disabled={isReplacingVaultFromSingle || isSubmittingIngest}
                          className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-xl text-[11px] font-black shadow-xs transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                          title="নতুন ডকুমেন্ট ও তথ্য দিয়ে পূর্বের মূল নথিটি নিরাপদে আপডেট করুন"
                        >
                          {isReplacingVaultFromSingle ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <RefreshCw size={13} />
                          )}
                          <span>{isReplacingVaultFromSingle ? 'আপডেট হচ্ছে...' : 'পূর্বের নথি আপডেট করুন'}</span>
                        </button>
                      )}
                      {!isUploaderMode && (!ignoreSingleDuplicate ? (
                        <button
                          type="button"
                          onClick={() => {
                            setIgnoreSingleDuplicate(true);
                            setIngestError(null);
                          }}
                          disabled={isReplacingVaultFromSingle}
                          className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-[11px] font-black shadow-xs transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                        >
                          <CheckCircle2 size={13} />
                          <span>সতর্কবার্তা উপেক্ষা করে এটি আলাদা নথি হিসেবে আপলোড করুন</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setIgnoreSingleDuplicate(false)}
                          className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-[11px] font-black transition-all cursor-pointer"
                        >
                          পূর্বাবস্থায় ফিরুন
                        </button>
                      ))}
                    </div>

                    {isUploaderMode && (
                      <div className="pt-2 border-t border-amber-200/80 space-y-2">
                        <label className="text-[11px] font-black text-amber-950 block">
                          কেন এটি ডুপ্লিকেট নয়? (ঐচ্ছিক — চাইলে কারণ লিখে বা না লিখেও এডমিনের অনুমোদনের জন্য পাঠাতে পারবেন):
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={singleDuplicateChallengeReason}
                            onChange={e => setSingleDuplicateChallengeReason(e.target.value)}
                            disabled={isSubmittingIngest || isDirectServerSending}
                            placeholder="যেমন: এটি ভিন্ন স্মারক/সংশোধিত সার্কুলার (ঐচ্ছিক)"
                            className="flex-1 px-3 py-2 border border-amber-300 rounded-xl bg-white text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSubmitSingleDuplicateChallenge()}
                            disabled={isSubmittingIngest || isDirectServerSending}
                            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-xl text-[11px] font-black shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 shrink-0 active:scale-95"
                          >
                            {isSubmittingIngest ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                            <span>এডমিনের অনুমোদনের জন্য পাঠান</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {aiWarningMessage && !isAnalyzingAI && (
                  <div className="p-3 bg-amber-50 border border-amber-300 rounded-2xl flex flex-wrap items-start justify-between gap-2.5 text-xs font-bold text-amber-900 animate-in fade-in shadow-xs">
                    <div className="flex items-start gap-2.5 flex-1 min-w-0">
                      <AlertTriangle size={17} className="text-amber-600 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p>{aiWarningMessage}</p>
                        {!isUploaderMode && aiWarningMessage.includes('GEMINI_API_KEY') && (
                          <p className="text-[11px] text-amber-700 font-normal leading-relaxed">
                            📌 <strong>করণীয়:</strong> Vercel ড্যাশবোর্ডে <strong>Settings &gt; Environment Variables</strong>-এ গিয়ে <strong>GEMINI_API_KEY</strong> ভ্যারিয়েবলটি যোগ করুন, অথবা নিচে তথ্যগুলো ম্যানুয়ালি লিখে অপেক্ষমাণ তালিকায় জমা করুন।
                          </p>
                        )}
                      </div>
                    </div>
                    {rawSelectedFile && !aiWarningMessage.includes('GEMINI_API_KEY') && (
                      <button
                        type="button"
                        onClick={() => void handleRetrySingleAiAnalysis()}
                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[11px] font-black transition-all cursor-pointer flex items-center gap-1.5 shadow-xs shrink-0 active:scale-95"
                      >
                        <RefreshCw size={12} />
                        <span>আবার স্বয়ংক্রিয় চেষ্টা শুরু করুন</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-xs font-black text-slate-700 block">সার্কুলারের বিষয় / শিরোনাম *:</label>
                  <input 
                    type="text"
                    required
                    value={ingestForm.title}
                    onChange={e => setIngestForm(prev => ({ ...prev, title: e.target.value }))}
                    placeholder="যেমন: সরকারি কর্মকর্তা-কর্মচারীদের বিশেষ প্রণোদনা সংক্রান্ত সার্কুলার..."
                    className="w-full px-4 py-2.5 border rounded-xl font-bold text-xs outline-none focus:border-emerald-500 bg-slate-50"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-black text-slate-700 block">ক্যাটাগরি:</label>
                    <select
                      value={ingestForm.category}
                      onChange={e => setIngestForm(prev => ({ ...prev, category: e.target.value }))}
                      className="w-full px-3.5 py-2.5 border rounded-xl font-bold text-xs outline-none focus:border-emerald-500 bg-slate-50"
                    >
                      <option value="সার্কুলার">সার্কুলার</option>
                      <option value="গেজেট">গেজেট</option>
                      <option value="আদেশ">আদেশ</option>
                      <option value="নীতিমালা">নীতিমালা</option>
                      <option value="আইন">আইন</option>
                      <option value="অন্যান্য">অন্যান্য</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-black text-slate-700 block">মন্ত্রণালয় / কর্তৃপক্ষ:</label>
                    <input 
                      type="text"
                      value={ingestForm.authority}
                      onChange={e => setIngestForm(prev => ({ ...prev, authority: e.target.value }))}
                      placeholder="যেমন: অর্থ মন্ত্রণালয়"
                      className="w-full px-3.5 py-2.5 border rounded-xl font-bold text-xs outline-none focus:border-emerald-500 bg-slate-50"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-black text-slate-700 block">স্মারক নম্বর (ঐচ্ছিক):</label>
                    <input 
                      type="text"
                      value={ingestForm.memoNo}
                      onChange={e => setIngestForm(prev => ({ ...prev, memoNo: e.target.value }))}
                      placeholder="যেমন: ০৭.০০.০০০০..."
                      className="w-full px-3.5 py-2.5 border rounded-xl font-bold text-xs outline-none focus:border-emerald-500 bg-slate-50"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-black text-slate-700 block">জারির তারিখ:</label>
                    <input 
                      type="date"
                      value={ingestForm.docDate}
                      onChange={e => setIngestForm(prev => ({ ...prev, docDate: e.target.value }))}
                      className="w-full px-3.5 py-2.5 border rounded-xl font-bold text-xs outline-none focus:border-emerald-500 bg-slate-50"
                    />
                  </div>
                </div>

                {!isUploaderMode && (
                  <div className="space-y-1">
                    <label className="text-xs font-black text-slate-700 block flex items-center justify-between">
                      <span>Archive.org লিঙ্ক বা আইডি:</span>
                      <span className="text-[10px] text-slate-400 font-medium">খালি রাখলে স্বয়ংক্রিয় আইডি বসবে</span>
                    </label>
                    <div className="relative">
                      <input 
                        type="text"
                        value={ingestForm.archiveIdOrLink}
                        onChange={e => setIngestForm(prev => ({ ...prev, archiveIdOrLink: e.target.value }))}
                        placeholder="https://archive.org/details/your_file_id অথবা শুধু আইডি"
                        className="w-full pl-9 pr-3.5 py-2.5 border rounded-xl font-bold text-xs outline-none focus:border-emerald-500 bg-slate-50"
                      />
                      <Link2 size={15} className="absolute left-3 top-3 text-slate-400" />
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-xs font-black text-slate-700 block">সংক্ষিপ্ত বিবরণ / নোট:</label>
                  <textarea 
                    value={ingestForm.description}
                    onChange={e => setIngestForm(prev => ({ ...prev, description: e.target.value }))}
                    placeholder="সার্কুলারের প্রয়োজনীয় বিবরণ বা গ্রুপ থেকে কপি করা টেক্সট..."
                    className="w-full px-3.5 py-2.5 border rounded-xl font-bold text-xs outline-none focus:border-emerald-500 bg-slate-50 min-h-[70px]"
                  />
                </div>

                {ingestSuccess && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-bold flex items-center gap-2">
                    <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                    <span>{ingestSuccess}</span>
                  </div>
                )}

                {ingestError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-bold flex items-center gap-2">
                    <AlertCircle size={16} className="text-rose-600 shrink-0" />
                    <span>{ingestError}</span>
                  </div>
                )}

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={isIngestSubmitDisabled}
                    className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 text-white rounded-xl text-xs font-black shadow-lg shadow-emerald-600/20 transition-all cursor-pointer flex items-center gap-2 active:scale-95"
                  >
                    {isSubmittingIngest ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                    {isSubmittingIngest
                      ? (isUploaderMode
                          ? 'যাচাই ও আপলোড হচ্ছে...'
                          : rawSelectedFile
                          ? 'Archive.org-এ আপলোড হচ্ছে...'
                          : 'জমা হচ্ছে...')
                      : isUploaderMode
                      ? 'মূল ভল্টে আপলোড করুন'
                      : 'অপেক্ষমাণ তালিকায় জমা করুন (অনুমোদনের জন্য)'}
                  </button>
                </div>
              </form>

            </div>
          )}

          {/* TAB 2.5: OFFICIAL AI COLLECTOR INBOX (ADMIN ONLY) */}
          {!isUploaderMode && activeTab === 'ai_inbox' && (
            <OfficialAiInboxTab
              items={aiInboxItems}
              onItemsChange={(next) => {
                aiInboxItemsRef.current = next;
                setAiInboxItems(next);
              }}
              vaultDocuments={vaultDocuments}
              pendingDocs={pendingDocs}
              checkIsDuplicate={checkIsDuplicate}
              inboxQueue={aiInboxQueue}
              isQueueRunning={isAiInboxQueueRunning}
              queueBanner={aiInboxQueueBanner}
              onDismissQueueBanner={() => setAiInboxQueueBanner(null)}
              onQueueApproveItems={enqueueAiInboxItems}
              onRemoveFromQueue={removeAiInboxQueueItem}
              onStopQueue={stopAiInboxQueue}
              preparedPartsCacheRef={aiInboxPreparedCacheRef}
              onCompareItem={({ item, previousDoc, currentFileUrl, currentMimeType, reason }) => {
                setDuplicateComparisonPair({
                  previousDoc: previousDoc || {
                    id: '__no_vault_doc__',
                    title: 'ভল্টে কোনো পূর্ববর্তী নথি নেই',
                    category: 'সার্কুলার',
                    location: 'vault'
                  },
                  currentTitle: item.title,
                  currentOriginalTitle: item.authority || item.sourceDomain,
                  currentCategory: item.category || 'সার্কুলার',
                  currentMemoNo: item.memoNo || '',
                  currentDocDate: item.docDate || '',
                  currentFileUrl,
                  currentBadgeLabel: 'নতুন সংগৃহীত সার্কুলার (এআই ইনবক্স)',
                  modalSubtitle: '(বামে: ভল্ট/অপেক্ষমাণ নথি · ডানে: সংগৃহীত সরকারি PDF)',
                  currentMimeType,
                  currentFileName: `${item.title}.pdf`,
                  reason,
                  allowLeftSwitch: true
                });
              }}
            />
          )}

          {/* TAB 3: ARCHIVE.ORG GUIDE */}
          {!isUploaderMode && activeTab === 'archive_guide' && (
            <div className="space-y-5">
              <div className="bg-purple-50/70 border border-purple-200 rounded-2xl p-5 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
                    <Key size={18} />
                  </div>
                  <div>
                    <h4 className="text-xs font-black text-purple-900">Archive.org (ইন্টারনেট আর্কাইভ) লাইব্রেরি গাইড</h4>
                    <p className="text-[11px] text-purple-700 font-medium">ফাইল নিজস্ব ডাটাবেজে ভারী না রেখে archive.org-এ সংরক্ষণ করার নিয়ম:</p>
                  </div>
                </div>

                <div className="space-y-2 text-xs text-purple-950 font-medium bg-white p-4 rounded-xl border border-purple-100 leading-relaxed">
                  <p>১. <strong>archive.org</strong>-এ যেকোনো সরকারি সার্কুলার আপলোড করার পর যে লিংকটি পাওয়া যায় (যেমন: <code>https://archive.org/details/bd_circular_2026</code>), সেটির আইডি হলো <code>bd_circular_2026</code>।</p>
                  <p>২. আপনি মোবাইল থেকে সেই লিংকটি কপি করে ২য় ট্যাবে বসালেই সিস্টেম সেটিকে সনাক্ত করে আপনার অপেক্ষমাণ তালিকায় এনে রাখবে।</p>
                  <p>৩. এরপর আপনি শুধু <strong>[অনুমোদন দিন]</strong> চাপলেই এটি স্থায়ীভাবে ক্রাইটেরিয়া ভল্টে ঢুকে যাবে।</p>
                </div>

                <div className="pt-1">
                  <a 
                    href="https://archive.org/upload" 
                    target="_blank" 
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black transition-all shadow-md"
                  >
                    <ExternalLink size={13} /> archive.org/upload এ যান
                  </a>
                </div>
              </div>
            </div>
          )}

        </div>

        {/* Page Footer */}
        <div className="px-6 md:px-8 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 font-medium">
          <div className="flex items-center gap-2">
            <ShieldCheck size={16} className="text-emerald-600" />
            <span>
              {isUploaderMode
                ? 'নতুন ডকুমেন্ট সরাসরি ভল্টে যুক্ত হবে এবং ডুপ্লিকেট শনাক্ত হলে এডমিনের অনুমোদনের অপেক্ষায় থাকবে।'
                : 'এডমিনের চূড়ান্ত অনুমোদন ছাড়া কোনো ডকুমেন্ট সরাসরি ভল্টে দৃশ্যমান হবে না।'}
            </span>
          </div>
          <button
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl font-black text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95"
          >
            <ArrowLeft size={14} />
            <span>অডিট ক্রাইটেরিয়া ভল্টে ফিরে যান</span>
          </button>
        </div>

      </div>

      {/* Side-by-Side Duplicate Comparison Modal for Agent Batch & Single Ingest */}
      {duplicateComparisonPair && (() => {
        const prevDoc =
          (duplicateComparisonPair.allowLeftSwitch && inboxCompareOverrideDoc) ||
          duplicateComparisonPair.previousDoc ||
          {};
        const prevSessionData = (prevDoc.id && sessionPreviewMap[prevDoc.id]) || prevDoc.fileData || '';
        const prevCleanId = extractCleanId(prevDoc.archiveId || prevDoc.archiveUrl || '');
        const prevIsImg = Boolean(
          prevDoc.originalFileName && /\.(jpg|jpeg|png|webp|gif)$/i.test(prevDoc.originalFileName)
        );
        const prevDirectUrl =
          prevDoc.archiveDownloadUrl ||
          (prevCleanId && prevDoc.originalFileName
            ? `https://archive.org/download/${prevCleanId}/${encodeURIComponent(prevDoc.originalFileName)}`
            : '');
        const prevUploadDate = prevDoc.createdAt ? String(prevDoc.createdAt).split('T')[0] : '';

        const renderCollapsibleHeader = (role: 'previous' | 'current') => {
          const isPrev = role === 'previous';
          const badgeText = isPrev
            ? prevDoc.location === 'pending'
              ? 'পূর্বের ডকুমেন্ট (অপেক্ষমাণ তালিকা)'
              : 'পূর্বের ডকুমেন্ট (ভল্টে সংরক্ষিত)'
            : duplicateComparisonPair.currentBadgeLabel || 'বর্তমান ফাইল (নতুন আপলোড)';
          const catText = isPrev ? prevDoc.category || 'সার্কুলার' : duplicateComparisonPair.currentCategory || 'সার্কুলার';
          const subDateText = isPrev && prevUploadDate ? ` · আপলোড: ${formatDateBN(prevUploadDate)}` : '';
          const headingText = isPrev ? prevDoc.title || 'পূর্ববর্তী নথি' : duplicateComparisonPair.currentTitle;
          const memoText = isPrev ? prevDoc.memoNo : duplicateComparisonPair.currentMemoNo;
          const dateText = isPrev ? prevDoc.docDate : duplicateComparisonPair.currentDocDate;
          const origName = !isPrev ? duplicateComparisonPair.currentOriginalTitle : '';

          return (
            <div
              className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out shrink-0 ${
                showComparisonDetails ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
              }`}
            >
              <div className="min-h-0 overflow-hidden">
                <div
                  className={`px-4 py-2.5 border-b border-slate-200 space-y-1.5 ${
                    isPrev ? 'bg-blue-50/75' : 'bg-amber-50/75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span
                      className={`text-[11px] font-black uppercase tracking-wide whitespace-nowrap shrink-0 ${
                        isPrev ? 'text-blue-800' : 'text-amber-900'
                      }`}
                    >
                      {badgeText}
                    </span>
                    <span className="text-[11px] font-bold text-slate-500 whitespace-nowrap shrink-0">
                      {catText}{subDateText}
                    </span>
                  </div>

                  <h4
                    className="text-sm font-black text-slate-900 leading-snug truncate"
                    onMouseEnter={(e) => {
                      const el = e.currentTarget;
                      el.title = headingText && el.scrollWidth > el.clientWidth ? headingText : '';
                    }}
                  >
                    {headingText}
                  </h4>

                  <div className="flex items-center gap-3 min-h-[20px] min-w-0 text-[11px] font-bold text-slate-600">
                    {memoText && (
                      <span className="font-mono text-blue-700 whitespace-nowrap shrink-0">
                        স্মারক: {memoText}
                      </span>
                    )}
                    {dateText && (
                      <span className="whitespace-nowrap shrink-0">
                        তারিখ: {formatDateBN(dateText)}
                      </span>
                    )}
                    {origName && origName !== headingText && (
                      <span
                        className="block text-[11px] font-bold text-slate-500 truncate min-w-0 flex-1"
                        onMouseEnter={(e) => {
                          const el = e.currentTarget;
                          el.title = el.scrollWidth > el.clientWidth ? `ফাইল: ${origName}` : '';
                        }}
                      >
                        · ফাইল: {origName}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        };

        return (
          <div
            onClick={(e) => {
              e.stopPropagation();
              setDuplicateComparisonPair(null);
            }}
            className="fixed inset-0 z-[100050] flex items-center justify-center p-3 sm:p-6 bg-slate-950/85 backdrop-blur-md cursor-pointer animate-in fade-in duration-200"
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
                      {duplicateComparisonPair.modalSubtitle || '(বামে: পূর্বের নথি · ডানে: নতুন আপলোড ফাইল)'}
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
                      onClick={() => setDuplicateComparisonPair(null)}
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
                          duplicateComparisonPair.reason && el.scrollWidth > el.clientWidth
                            ? duplicateComparisonPair.reason
                            : '';
                      }}
                    >
                      {duplicateComparisonPair.reason}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-y-auto lg:overflow-hidden">
                {/* Left Pane: Existing Doc in Vault/Pending or Intra-Batch Preceding File */}
                <div className="flex flex-col min-h-0 h-full bg-white">
                  {renderCollapsibleHeader('previous')}
                  {duplicateComparisonPair.allowLeftSwitch && (vaultDocuments.length > 0 || pendingDocs.length > 0) && (
                    <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-black text-slate-600 whitespace-nowrap">
                        তুলনার জন্য ভল্টের নথি:
                      </span>
                      <select
                        aria-label="বাম পাশে তুলনার জন্য অন্য নথি বেছে নিন"
                        value={prevDoc?.id || ''}
                        onChange={(e) => {
                          const targetId = e.target.value;
                          const pool = [
                            ...pendingDocs.map((d) => ({ ...d, location: 'pending' })),
                            ...vaultDocuments.map((d) => ({ ...d, location: 'vault' }))
                          ];
                          const found = pool.find((d) => d.id === targetId);
                          if (found) {
                            setComparisonPrevImgError(false);
                            setInboxCompareOverrideDoc(found);
                          }
                        }}
                        className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500 cursor-pointer truncate"
                      >
                        {prevDoc?.id &&
                          ![...pendingDocs, ...vaultDocuments].some((d) => d.id === prevDoc.id) && (
                            <option value={prevDoc.id}>{prevDoc.title || 'নির্বাচিত নথি'}</option>
                          )}
                        {pendingDocs.length > 0 && (
                          <optgroup label="অপেক্ষমাণ তালিকা">
                            {pendingDocs.map((d) => (
                              <option key={`p_${d.id}`} value={d.id}>
                                {d.title} {d.docDate ? `(${d.docDate})` : ''}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {vaultDocuments.length > 0 && (
                          <optgroup label="মূল ভল্টের নথি">
                            {vaultDocuments.map((d) => (
                              <option key={`v_${d.id}`} value={d.id}>
                                {d.title} {d.docDate ? `(${d.docDate})` : ''}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </div>
                  )}
                  <div className="flex-1 min-h-[260px] bg-slate-900 p-2 sm:p-3 flex items-center justify-center overflow-auto">
                    {duplicateComparisonPair.previousFileUrl && duplicateComparisonPair.previousIsImage ? (
                      <img
                        src={duplicateComparisonPair.previousFileUrl}
                        alt={prevDoc.title || 'Previous document'}
                        className="max-h-full max-w-full object-contain mx-auto bg-white rounded shadow-md"
                      />
                    ) : duplicateComparisonPair.previousFileUrl ? (
                      <iframe
                        src={duplicateComparisonPair.previousFileUrl}
                        title={prevDoc.title || 'Previous document'}
                        className="w-full h-full border-0 rounded bg-white"
                      />
                    ) : prevSessionData && prevSessionData.startsWith('data:image/') ? (
                      <img
                        src={prevSessionData}
                        alt={prevDoc.title || 'Previous document'}
                        className="max-h-full max-w-full object-contain mx-auto bg-white rounded shadow-md"
                      />
                    ) : prevSessionData ? (
                      <iframe
                        src={prevSessionData}
                        title={prevDoc.title || 'Previous document'}
                        className="w-full h-full border-0 rounded bg-white"
                      />
                    ) : prevCleanId && prevIsImg && prevDirectUrl && !comparisonPrevImgError ? (
                      <img
                        src={prevDirectUrl}
                        alt={prevDoc.title || 'Previous document'}
                        className="max-h-full max-w-full object-contain mx-auto bg-white rounded shadow-md"
                        onError={() => setComparisonPrevImgError(true)}
                      />
                    ) : prevCleanId ? (
                      <iframe
                        src={`https://archive.org/embed/${prevCleanId}`}
                        title={prevDoc.title || 'Previous document'}
                        className="w-full h-full border-0 rounded bg-slate-950"
                      />
                    ) : (
                      <div className="text-center text-slate-400 text-xs font-bold px-6">
                        পূর্বের নথির প্রিভিউ লিংক পাওয়া যায়নি।
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Pane: Current New File to Upload */}
                <div className="flex flex-col min-h-0 h-full bg-white">
                  {renderCollapsibleHeader('current')}
                  <div className="flex-1 min-h-[260px] bg-slate-900 p-2 sm:p-3 flex items-center justify-center overflow-auto">
                    {duplicateComparisonPair.currentFileUrl &&
                    duplicateComparisonPair.currentMimeType.startsWith('image/') ? (
                      <img
                        src={duplicateComparisonPair.currentFileUrl}
                        alt={duplicateComparisonPair.currentFileName}
                        className="max-h-full max-w-full object-contain mx-auto bg-white rounded shadow-md"
                      />
                    ) : duplicateComparisonPair.currentFileUrl ? (
                      <iframe
                        src={duplicateComparisonPair.currentFileUrl}
                        title={duplicateComparisonPair.currentFileName}
                        className="w-full h-full border-0 rounded bg-white"
                      />
                    ) : duplicateComparisonPair.currentArchiveId &&
                      duplicateComparisonPair.currentDirectImgUrl &&
                      !comparisonCurrImgError ? (
                      <img
                        src={duplicateComparisonPair.currentDirectImgUrl}
                        alt={duplicateComparisonPair.currentTitle}
                        className="max-h-full max-w-full object-contain mx-auto bg-white rounded shadow-md"
                        onError={() => setComparisonCurrImgError(true)}
                      />
                    ) : duplicateComparisonPair.currentArchiveId ? (
                      <iframe
                        src={`https://archive.org/embed/${duplicateComparisonPair.currentArchiveId}`}
                        title={duplicateComparisonPair.currentTitle}
                        className="w-full h-full border-0 rounded bg-slate-950"
                      />
                    ) : (
                      <div className="text-center text-slate-400 text-xs font-bold px-6">
                        নতুন ফাইলের প্রিভিউ প্রদর্শনের জন্য পাওয়া যায়নি।
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {uploaderCelebration && (
        <UploaderPendingCelebration
          key={uploaderCelebration.key}
          docTitle={uploaderCelebration.docTitle}
          onClose={() => setUploaderCelebration(null)}
        />
      )}
    </div>
  );
};
