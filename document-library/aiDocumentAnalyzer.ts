import { renderDataUrlToGrayscaleGrid, renderPdfAllPagesToGrayscaleGrids } from "./browserFileOptimizer";
import { forceRefreshSupabaseAccessToken, getAuthHeaders } from "../lib/supabase";

export interface ExistingDocCheckItem {
  id?: string;
  title?: string;
  memoNo?: string;
  docDate?: string;
  authority?: string;
  description?: string;
  archiveId?: string;
  archiveUrl?: string;
  downloadUrl?: string;
  originalFileName?: string;
  fileHash?: string;
  visualHash?: string;
  pageVisualHashes?: string[];
  canonicalMemoDigits?: string;
  contentSignature?: string;
  location?: 'vault' | 'pending';
}

export interface DuplicateMatchInfo {
  isDuplicate: boolean;
  matchedId?: string;
  matchedTitle: string;
  matchedMemoNo?: string;
  matchedDocDate?: string;
  location?: 'vault' | 'pending';
  similarityPercent?: number;
  matchSource?: string;
  matchedPageNumber?: number;
  matchedTotalPages?: number;
  incomingPageNumber?: number;
  reason: string;
}

export interface DocumentAnalysisResult {
  title: string;
  category: string;
  authority: string;
  memoNo: string;
  docDate: string;
  description: string;
  contentSignature?: string;
}

export interface PageSequenceCue {
  printedPageLabel?: string;
  printedPageNumber?: number | null;
  totalPrintedPages?: number | null;
  openingSnippet?: string;
  closingSnippet?: string;
  hasOfficialHeader?: boolean;
  hasOfficialClosing?: boolean;
}

export interface AnalyzeDocumentResponse {
  success: boolean;
  isAiAnalyzed: boolean;
  apiKeyMissing?: boolean;
  timedOut?: boolean;
  retriesExhausted?: boolean;
  error?: string;
  data?: DocumentAnalysisResult;
  duplicateMatch?: DuplicateMatchInfo | null;
  pageCue?: PageSequenceCue | null;
}

export interface AiRetryCountdownStatus {
  attempt: number;
  maxAttempts: number;
  remainingSec: number;
  error?: string;
}

export interface SerialPageCheckInput {
  serialPosition: number;
  fileName: string;
  title?: string;
  status: string;
  pageCue?: PageSequenceCue | null;
}

export interface SerialMissingPageItem {
  type: "page_number" | "after_serial" | "before_first" | "after_last" | "upload_failed";
  missingPageNumber?: string;
  afterSerialPosition?: number;
  afterFileName?: string;
  beforeSerialPosition?: number;
  message: string;
}

export interface SerialPageCheckResponse {
  success: boolean;
  isAiChecked?: boolean;
  hasMissingPages?: boolean;
  summaryMessage?: string;
  missingItems?: SerialMissingPageItem[];
  error?: string;
}

export interface DocumentKeyTakeaway {
  summary: string;
  example?: string;
  isUnclear: boolean;
  unclearNote?: string;
  generatedAt: string;
}

export interface SummarizeDocumentResponse {
  success: boolean;
  apiKeyMissing?: boolean;
  timedOut?: boolean;
  error?: string;
  data?: DocumentKeyTakeaway;
}

const fetchWithTimeout = async (
  url: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> => {
  const { timeoutMs = 16000, ...fetchOpts } = options;
  const controller = new AbortController();
  const externalSignal = fetchOpts.signal;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...fetchOpts,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
};

const packCompactExistingDocsForUpload = (
  existingDocs?: ExistingDocCheckItem[],
  maxJsonBytes = 950 * 1024
): ExistingDocCheckItem[] | undefined => {
  if (!Array.isArray(existingDocs) || existingDocs.length === 0) return undefined;
  const packed: ExistingDocCheckItem[] = [];
  let usedBytes = 2; // '[]'
  const encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

  for (const d of existingDocs) {
    const hasAnyPageHash = Array.isArray(d?.pageVisualHashes) && d.pageVisualHashes.some(h => Boolean(String(h || "").trim()));
    if (!d || (!d.title && !d.memoNo && !d.fileHash && !d.visualHash && !hasAnyPageHash)) continue;
    const canonDigits =
      (d.canonicalMemoDigits && String(d.canonicalMemoDigits).replace(/\D/g, "").slice(0, 32)) ||
      (d.memoNo ? String(d.memoNo).replace(/[০-৯]/g, c => String("০১২৩৪৫৬৭৮৯".indexOf(c))).replace(/\D/g, "").slice(0, 32) : "");
    const compactPageHashes = hasAnyPageHash
      ? d.pageVisualHashes!.slice(0, 200).map(h => {
          const clean = String(h || "").trim().toLowerCase().slice(0, 64);
          return /^[0-9a-f]{16,64}$/.test(clean) ? clean : "";
        })
      : undefined;
    const compact: ExistingDocCheckItem = {
      id: d.id ? String(d.id).slice(0, 80) : undefined,
      title: d.title ? String(d.title).slice(0, 160) : undefined,
      memoNo: d.memoNo ? String(d.memoNo).slice(0, 80) : undefined,
      docDate: d.docDate ? String(d.docDate).slice(0, 24) : undefined,
      authority: d.authority ? String(d.authority).slice(0, 80) : undefined,
      fileHash: d.fileHash ? String(d.fileHash).trim().toLowerCase().slice(0, 64) : undefined,
      visualHash: d.visualHash ? String(d.visualHash).trim().toLowerCase().slice(0, 64) : undefined,
      ...(compactPageHashes ? { pageVisualHashes: compactPageHashes } : {}),
      canonicalMemoDigits: canonDigits || undefined,
      contentSignature: d.contentSignature ? String(d.contentSignature).slice(0, 120) : undefined,
      location: d.location === "pending" ? "pending" : "vault"
    };
    const serialized = JSON.stringify(compact);
    const entryBytes = encoder ? encoder.encode(serialized).length + 1 : serialized.length * 2 + 1;
    if (packed.length > 0 && usedBytes + entryBytes > maxJsonBytes) {
      break;
    }
    packed.push(compact);
    usedBytes += entryBytes;
  }

  return packed.length > 0 ? packed : undefined;
};

/**
 * Server-side Document Analyzer with strict timeout protection and AI semantic duplicate check.
 */
export async function analyzeDocumentWithAI(params: {
  fileBase64: string;
  fileName: string;
  mimeType: string;
  visualHash?: string;
  pageVisualHashes?: string[];
  existingDocs?: ExistingDocCheckItem[];
  extractPageCue?: boolean;
  signal?: AbortSignal;
}): Promise<AnalyzeDocumentResponse> {
  const { fileBase64, fileName, mimeType, visualHash, pageVisualHashes, existingDocs, extractPageCue, signal } = params;
  const rawBase64 = fileBase64.includes(",") ? fileBase64.split(",")[1] : fileBase64;
  let detectedMime = mimeType;
  if (!detectedMime) {
    if (fileName.toLowerCase().endsWith(".pdf")) detectedMime = "application/pdf";
    else if (fileName.toLowerCase().endsWith(".png")) detectedMime = "image/png";
    else if (fileName.toLowerCase().endsWith(".webp")) detectedMime = "image/webp";
    else detectedMime = "image/jpeg";
  }

  try {
    const res = await fetchWithTimeout("/api/agent/analyze-document", {
      method: "POST",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        fileBase64: rawBase64,
        fileName,
        mimeType: detectedMime,
        visualHash: visualHash || undefined,
        pageVisualHashes:
          Array.isArray(pageVisualHashes) && pageVisualHashes.some(Boolean) ? pageVisualHashes : undefined,
        existingDocs: packCompactExistingDocsForUpload(existingDocs),
        ...(extractPageCue ? { extractPageCue: true } : {})
      }),
      timeoutMs: 17000,
      signal
    });

    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const data = await res.json();
      if (data.apiKeyMissing) {
        return {
          success: false,
          isAiAnalyzed: false,
          apiKeyMissing: true,
          error: data.error || "GEMINI_API_KEY কনফিগার করা নেই।"
        };
      }
      if (data.success && data.data && data.isAiAnalyzed) {
        return {
          success: true,
          isAiAnalyzed: true,
          data: data.data,
          duplicateMatch: data.duplicateMatch || null,
          pageCue: data.pageCue || null
        };
      }
      return {
        success: false,
        isAiAnalyzed: false,
        apiKeyMissing: !!data.apiKeyMissing,
        error: data.error || "এআই ডকুমেন্টটি বিশ্লেষণ করতে পারেনি।"
      };
    }

    return {
      success: false,
      isAiAnalyzed: false,
      error: `সার্ভার থেকে অপ্রত্যাশিত উত্তর পাওয়া গেছে (HTTP ${res.status})। আপনি নিচে তথ্য লিখতে পারেন বা সরাসরি সার্ভারে পাঠাতে পারেন।`
    };
  } catch (apiErr: any) {
    if (apiErr?.name === "AbortError") {
      return {
        success: false,
        isAiAnalyzed: false,
        timedOut: true,
        error: "এআই রিডিংয়ে সময়সীমা (১৬ সেকেন্ড) অতিক্রম করেছে। আপনি সরাসরি তথ্য লিখতে পারেন অথবা “সরাসরি সার্ভারে পাঠান” বাটনে ক্লিক করতে পারেন।"
      };
    }
    return {
      success: false,
      isAiAnalyzed: false,
      error: apiErr?.message || "এআই সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।"
    };
  }
}

export const isTransientGeminiBusyError = (res?: AnalyzeDocumentResponse | null): boolean => {
  if (!res || res.apiKeyMissing) return false;
  const err = String(res.error || "");
  if (
    /free tier is not available|api_key_invalid|permission_denied|gemini_api_key|invalid_argument|\b403\b|\b401\b/i.test(
      err
    )
  ) {
    return false;
  }
  if (res.timedOut) return true;
  return /503|429|502|504|unavailable|high demand|overloaded|resource_exhausted|too many requests|rate limit|সময়সীমা|সময়সীমা|ব্যস্ত|উচ্চ চাপ|পুনরায় চেষ্টা|পুনরায় চেষ্টা|সংযোগ ব্যর্থ|failed to fetch|network/i.test(
    err
  );
};

/**
 * Automatic scheduled retry wrapper around analyzeDocumentWithAI for transient Gemini High Demand / 503 / 429 / timeout errors.
 * Uses wall-clock target timestamps so background/inactive browser tabs resume accurately on schedule.
 */
export async function analyzeDocumentWithAIWithAutoRetry(params: {
  fileBase64: string;
  fileName: string;
  mimeType: string;
  visualHash?: string;
  pageVisualHashes?: string[];
  existingDocs?: ExistingDocCheckItem[];
  extractPageCue?: boolean;
  signal?: AbortSignal;
  retryDelaysSec?: number[];
  onRetryStatus?: (status: AiRetryCountdownStatus | null) => void;
  registerSkipWait?: (skipFn: (() => void) | null) => void;
}): Promise<AnalyzeDocumentResponse> {
  const {
    retryDelaysSec = [10, 15, 25, 35, 45],
    onRetryStatus,
    registerSkipWait,
    signal,
    ...analyzeParams
  } = params;

  const clearWaitHooks = () => {
    registerSkipWait?.(null);
    onRetryStatus?.(null);
  };

  let lastRes = await analyzeDocumentWithAI({ ...analyzeParams, signal });
  if (lastRes.success && lastRes.data && lastRes.isAiAnalyzed) {
    clearWaitHooks();
    return lastRes;
  }
  if (signal?.aborted) {
    clearWaitHooks();
    return lastRes;
  }

  for (let retryIdx = 0; retryIdx < retryDelaysSec.length; retryIdx++) {
    if (!isTransientGeminiBusyError(lastRes) || signal?.aborted) {
      break;
    }

    const waitSec = Math.max(1, Math.round(retryDelaysSec[retryIdx]));
    const attemptNum = retryIdx + 1;
    const maxAttempts = retryDelaysSec.length;

    await new Promise<void>(resolve => {
      const targetMs = Date.now() + waitSec * 1000;
      let settled = false;
      let lastReportedSec = -1;

      const finish = () => {
        if (settled) return;
        settled = true;
        clearInterval(tickTimer);
        if (typeof document !== "undefined") {
          document.removeEventListener("visibilitychange", onTick);
        }
        if (signal) {
          signal.removeEventListener("abort", onAbort);
        }
        registerSkipWait?.(null);
        resolve();
      };

      const onAbort = () => finish();

      const onTick = () => {
        if (settled) return;
        if (signal?.aborted) {
          finish();
          return;
        }
        const rem = Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
        if (rem <= 0) {
          finish();
          return;
        }
        if (rem !== lastReportedSec) {
          lastReportedSec = rem;
          onRetryStatus?.({
            attempt: attemptNum,
            maxAttempts,
            remainingSec: rem,
            error: lastRes.error
          });
        }
      };

      registerSkipWait?.(finish);
      if (signal) {
        signal.addEventListener("abort", onAbort, { once: true });
      }
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", onTick);
      }
      const tickTimer = setInterval(onTick, 400);
      onTick();
    });

    onRetryStatus?.(null);

    if (signal?.aborted) {
      clearWaitHooks();
      return {
        success: false,
        isAiAnalyzed: false,
        error: lastRes.error
      };
    }

    lastRes = await analyzeDocumentWithAI({ ...analyzeParams, signal });
    if (lastRes.success && lastRes.data && lastRes.isAiAnalyzed) {
      clearWaitHooks();
      return lastRes;
    }
    if (signal?.aborted) {
      clearWaitHooks();
      return lastRes;
    }
  }

  clearWaitHooks();
  return {
    ...lastRes,
    retriesExhausted: isTransientGeminiBusyError(lastRes)
  };
}

export async function checkGeminiStatus(): Promise<{ active: boolean; model: string }> {
  try {
    const res = await fetchWithTimeout("/api/agent/gemini-status", { timeoutMs: 8000 });
    if (res.ok) {
      const data = await res.json();
      if (typeof data.active === "boolean") {
        return { active: data.active, model: data.model || "gemini-3.1-flash-lite" };
      }
    }
  } catch (e) {}

  return {
    active: false,
    model: "gemini-3.1-flash-lite"
  };
}

export async function testGeminiConnection(): Promise<{ success: boolean; message: string }> {
  try {
    const res = await fetchWithTimeout("/api/agent/gemini-status", {
      method: "POST",
      headers: await getAuthHeaders(),
      timeoutMs: 10000
    });
    if (res.ok) {
      const data = await res.json();
      if (data.success) {
        return { success: true, message: data.message || "জেমিনি এআই সফলভাবে সংযুক্ত এবং সক্রিয় রয়েছে।" };
      }
      return {
        success: false,
        message: data.message || data.error || "GEMINI_API_KEY সেট করা নেই বা সংযোগ ব্যর্থ হয়েছে।"
      };
    }
    return {
      success: false,
      message: `এপিআই সংযোগ ব্যর্থ (HTTP ${res.status})`
    };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      return {
        success: false,
        message: "জেমিনি এআই সংযোগ পরীক্ষায় সময় বেশি লাগছে (Timeout)।"
      };
    }
    return {
      success: false,
      message: "জেমিনি এআই সংযোগ ব্যর্থ: " + (err?.message || "অজানা ত্রুটি")
    };
  }
}

export interface ProcessDocumentRetryResult {
  success: boolean;
  uploadedToArchive?: boolean;
  publishedToVault?: boolean;
  vaultDocument?: any;
  duplicateDetected?: boolean;
  duplicateInfo?: DuplicateMatchInfo;
  extractedData?: Partial<DocumentAnalysisResult>;
  archiveId?: string;
  archiveUrl?: string;
  archiveDownloadUrl?: string;
  originalFileName?: string;
  savedToSupabaseOnServer?: boolean;
  pendingDocument?: any;
  error?: string;
  isPermanentError?: boolean;
  rateLimited?: boolean;
  timedOut?: boolean;
  attemptsUsed?: number;
}

export async function checkArchiveReachability(): Promise<{
  reachable: boolean;
  status?: number;
  latencyMs?: number;
}> {
  try {
    const resp = await fetchWithTimeout("/api/agent/process-document?probe=1&t=" + Date.now(), {
      method: "GET",
      headers: await getAuthHeaders(),
      cache: "no-store",
      timeoutMs: 6500
    });
    const data = await resp.json().catch(() => null);
    if (data && typeof data.archiveReachable === "boolean") {
      return {
        reachable: Boolean(data.archiveReachable),
        status: Number(data.status || resp.status),
        latencyMs: Number(data.latencyMs || 0)
      };
    }
    return { reachable: resp.ok, status: resp.status };
  } catch {
    return { reachable: false, status: 504 };
  }
}

export const isSiteAuthErrorText = (rawBody: string): boolean => {
  const text = String(rawBody || "").trim();
  if (!text || /<\?xml|<Error>|<Code>|<Message>|<Resource>/i.test(text)) return false;
  const lower = text.toLowerCase();
  return (
    lower.includes("লগইন") ||
    lower.includes("সেশন") ||
    lower.includes("টোকেন") ||
    lower.includes("মেয়াদোত্তীর্ণ") ||
    lower.includes("অ্যাক্সেস অনুমোদিত নয়") ||
    lower.includes("অননুমোদিত") ||
    lower.includes("অনুমোদিত এডমিন") ||
    lower.includes("supabase")
  );
};

export const formatArchiveErrorToBengali = (status: number, rawBody: string): string => {
  const text = String(rawBody || "").trim();
  const statusMatch = text.match(/\(HTTP\s*(\d{3})\)/i);
  const effectiveStatus = status || (statusMatch ? Number(statusMatch[1]) : 0);
  const codeMatch = text.match(/<Code>\s*([^<]+?)\s*<\/Code>/i);
  const xmlCode = (codeMatch ? codeMatch[1] : "").trim().toLowerCase();
  const lower = text.toLowerCase();
  const statusSuffix = effectiveStatus ? ` (HTTP ${effectiveStatus})` : "";
  const hasRawXml = /<\?xml|<Error>|<Code>|<Message>|<Resource>/i.test(text);

  // Never blame Archive.org Access/Secret Keys when our own site/Supabase login session returned 401/403
  if (isSiteAuthErrorText(text)) {
    return text.includes("HTTP") ? text : `${text.replace(/[।.]$/, "")}${statusSuffix}।`;
  }

  if (
    xmlCode === "slowdown" ||
    lower.includes("reduce your request rate") ||
    lower.includes("rate limit") ||
    lower.includes("too many requests") ||
    effectiveStatus === 429
  ) {
    return `একসাথে বেশি অনুরোধ যাওয়ায় Archive.org সার্ভার সাময়িকভাবে ব্যস্ত রয়েছে; কিছুক্ষণ বিরতি দিয়ে পুনরায় চেষ্টা করুন${statusSuffix || " (HTTP 503)"}।`;
  }

  if (
    xmlCode === "requesttimeout" ||
    effectiveStatus === 504 ||
    effectiveStatus === 408 ||
    lower.includes("timeout") ||
    lower.includes("timed out")
  ) {
    return `Archive.org সার্ভার থেকে নির্ধারিত সময়ে সাড়া পাওয়া যায়নি; কিছুক্ষণ পর পুনরায় চেষ্টা করুন${statusSuffix || " (HTTP 504)"}।`;
  }

  if (
    xmlCode === "serviceunavailable" ||
    xmlCode === "internalerror" ||
    xmlCode === "busy" ||
    effectiveStatus === 503 ||
    effectiveStatus === 502
  ) {
    return `Archive.org সার্ভার সাময়িকভাবে ব্যস্ত বা অপ্রাপ্য রয়েছে; অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন${statusSuffix}।`;
  }

  if (
    xmlCode === "accessdenied" ||
    xmlCode === "invalidaccesskeyid" ||
    xmlCode === "signaturedoesnotmatch" ||
    effectiveStatus === 401 ||
    effectiveStatus === 403
  ) {
    return `Archive.org অ্যাকাউন্টের অনুমোদন (Access/Secret Key) সঠিক নয় বা অনুমতি নেই — কীগুলো যাচাই করুন${statusSuffix}।`;
  }

  if (
    xmlCode === "entitytoolarge" ||
    xmlCode === "requestentitytoolarge" ||
    xmlCode === "maxmessagelengthexceeded" ||
    effectiveStatus === 413
  ) {
    return `ফাইলের আকার নির্ধারিত সীমার চেয়ে বড় হওয়ায় আপলোড নেওয়া যায়নি — অনুগ্রহ করে ৪ MB-এর নিচের ফাইল ব্যবহার করুন${statusSuffix || " (HTTP 413)"}।`;
  }

  if (xmlCode === "bucketalreadyexists" || effectiveStatus === 409) {
    return `এই নামে Archive.org-এ একটি ফাইল ইতোমধ্যে প্রক্রিয়াধীন রয়েছে; অনুগ্রহ করে পুনরায় চেষ্টা করুন${statusSuffix}।`;
  }

  if (
    xmlCode === "invaliddigest" ||
    xmlCode === "baddigest" ||
    xmlCode === "malformedxml" ||
    xmlCode === "invalidargument" ||
    effectiveStatus === 400
  ) {
    return `ফাইলের তথ্য বা অনুরোধের ফরম্যাট সার্ভার গ্রহণ করেনি; ফাইলটি যাচাই করে আবার চেষ্টা করুন${statusSuffix}।`;
  }

  if (!hasRawXml && text && /[\u0980-\u09ff]/.test(text)) {
    return text;
  }

  if (effectiveStatus >= 500) {
    return `Archive.org সার্ভারে সাময়িক সংযোগ ত্রুটি হয়েছে; অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন${statusSuffix}।`;
  }

  return `Archive.org সার্ভারে আপলোড সম্পন্ন করা যায়নি; অনুগ্রহ করে আবার চেষ্টা করুন${statusSuffix}।`;
};

const formatNonJsonHttpError = (status: number, rawBody: string): { message: string; isPermanent: boolean } => {
  const hasXmlTags = /<\?xml|<Error>|<Code>/i.test(rawBody || "");
  const cleanSnippet = hasXmlTags
    ? ""
    : rawBody.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  if (status === 504 || status === 408) {
    return {
      message: formatArchiveErrorToBengali(status, rawBody),
      isPermanent: false
    };
  }
  if (status === 502 || status === 503 || status === 429) {
    return {
      message: formatArchiveErrorToBengali(status, rawBody),
      isPermanent: false
    };
  }
  if (status === 413) {
    return {
      message: formatArchiveErrorToBengali(status, rawBody),
      isPermanent: true
    };
  }
  if (status === 401 || status === 403) {
    return {
      message: formatArchiveErrorToBengali(status, rawBody),
      isPermanent: true
    };
  }
  if (status === 400 || status === 404 || status === 422) {
    return {
      message: hasXmlTags
        ? formatArchiveErrorToBengali(status, rawBody)
        : `অনুরোধ বা ফাইলের তথ্যে ত্রুটি (HTTP ${status})${cleanSnippet ? ` — ${cleanSnippet}` : ""}`,
      isPermanent: true
    };
  }
  return {
    message: hasXmlTags
      ? formatArchiveErrorToBengali(status, rawBody)
      : `সার্ভার থেকে অপ্রত্যাশিত ত্রুটি এসেছে (HTTP ${status})${cleanSnippet ? `: ${cleanSnippet}` : ""}`,
    isPermanent: false
  };
};

const isPermanentArchiveErrorText = (status: number, msg: string): boolean => {
  if ([400, 401, 403, 404, 413, 422].includes(status)) return true;
  const lower = (msg || "").toLowerCase();
  return (
    lower.includes("signaturedoesnotmatch") ||
    lower.includes("accessdenied") ||
    lower.includes("invalidaccesskeyid") ||
    lower.includes("requestentitytoolarge") ||
    lower.includes("অ্যাকাউন্টের অনুমোদন") ||
    lower.includes("নির্ধারিত সীমার চেয়ে বড়") ||
    lower.includes("কনফিগার করা নেই") ||
    lower.includes("প্রদান করা আবশ্যক")
  );
};

const isRateLimitError = (status: number, msg: string): boolean => {
  if (status === 429 || status === 503 || status === 504 || status === 408) return true;
  const lower = (msg || "").toLowerCase();
  return (
    lower.includes("slowdown") ||
    lower.includes("reduce your request rate") ||
    lower.includes("rate limit") ||
    lower.includes("too many requests") ||
    lower.includes("সাময়িকভাবে ব্যস্ত") ||
    lower.includes("বেশি অনুরোধ") ||
    lower.includes("অতিরিক্ত চাপ") ||
    lower.includes("504") ||
    lower.includes("timeout") ||
    lower.includes("সাড়া পাওয়া যায়নি")
  );
};

const isTimeoutError = (status: number, msg: string): boolean => {
  if (status === 504 || status === 408) return true;
  const lower = (msg || "").toLowerCase();
  return lower.includes("504") || lower.includes("timeout") || lower.includes("সাড়া পাওয়া যায়নি");
};

/**
 * Archive.org-safe upload helper:
 * - Up to 5 smart retries ONLY on transient errors with safe backoff (3 retries in congestedMode)
 * - Verifies if previous timed-out upload actually finished on Archive.org before re-uploading
 * - Rotates archiveId suffix after genuine timeouts to avoid stalled S3 bucket-creation locks
 * - Dedicated SlowDown / Timeout (503/429/504) cooldown backoff: 12s -> 24s -> 38s -> 50s
 * - Never spams Archive.org on permanent errors (403/400/413 or duplicate match)
 */
export async function uploadToArchiveWithSmartRetry(
  payload: Record<string, any>,
  options?: {
    maxAttempts?: number;
    congestedMode?: boolean;
    shouldStop?: () => boolean;
    onAttemptChange?: (attempt: number, maxAttempts: number, label: string) => void;
  }
): Promise<ProcessDocumentRetryResult> {
  const maxAttempts = options?.congestedMode ? Math.min(options?.maxAttempts ?? 3, 3) : (options?.maxAttempts ?? 5);
  const normalBackoffSec = [0, 3, 6, 10, 14];
  const rateLimitBackoffSec = [0, 12, 24, 38, 50];
  let lastError = "Archive.org-এ আপলোড সম্পন্ন হয়নি।";
  let lastAttemptWasRateLimit = false;
  let sawRateLimitAnyAttempt = false;
  let sawTimeoutAnyAttempt = false;
  const baseArchiveId = String(payload.archiveId || "").trim();
  let lastTimedOutArchiveId: string | undefined = undefined;
  let didAuthRefresh = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (options?.shouldStop?.()) {
      return {
        success: false,
        error: "ব্যবহারকারী কর্তৃক আপলোড থামানো হয়েছে।",
        rateLimited: sawRateLimitAnyAttempt,
        timedOut: sawTimeoutAnyAttempt,
        attemptsUsed: attempt - 1
      };
    }

    if (attempt > 1) {
      const idx = attempt - 1;
      const waitSec = lastAttemptWasRateLimit
        ? (rateLimitBackoffSec[Math.min(idx, rateLimitBackoffSec.length - 1)] ?? 50)
        : (normalBackoffSec[Math.min(idx, normalBackoffSec.length - 1)] ?? 14);

      for (let sec = waitSec; sec > 0; sec--) {
        if (options?.shouldStop?.()) {
          return {
            success: false,
            error: "ব্যবহারকারী কর্তৃক আপলোড থামানো হয়েছে।",
            rateLimited: sawRateLimitAnyAttempt,
            timedOut: sawTimeoutAnyAttempt,
            attemptsUsed: attempt - 1
          };
        }
        options?.onAttemptChange?.(
          attempt,
          maxAttempts,
          lastAttemptWasRateLimit
            ? `Archive.org কুলডাউন (${sec} সে.) শেষে চেষ্টা ${attempt}/${maxAttempts}...`
            : `বিরতি (${sec} সে.) শেষে চেষ্টা ${attempt}/${maxAttempts}...`
        );
        await new Promise(resolve => setTimeout(resolve, 1000));
      }

      if (options?.shouldStop?.()) {
        return {
          success: false,
          error: "ব্যবহারকারী কর্তৃক আপলোড থামানো হয়েছে।",
          rateLimited: sawRateLimitAnyAttempt,
          timedOut: sawTimeoutAnyAttempt,
          attemptsUsed: attempt - 1
        };
      }
    }

    options?.onAttemptChange?.(
      attempt,
      maxAttempts,
      attempt === 1 ? "Archive.org-এ পাঠানো হচ্ছে..." : `পুনরায় চেষ্টা ${attempt}/${maxAttempts}...`
    );

    const attemptArchiveId =
      attempt === 1 || !baseArchiveId
        ? baseArchiveId
        : lastTimedOutArchiveId
        ? `${baseArchiveId}_r${attempt}`
        : baseArchiveId;

    // On retry after attempt 1 failure/timeout, skip heavy AI re-run so upload finishes fast
    const fallbackTitleFromName =
      String(payload.fileName || "circular")
        .replace(/\.[^/.]+$/, "")
        .replace(/[_-]/g, " ")
        .trim() || "সরকারি সার্কুলার";

    const attemptPayload =
      attempt === 1
        ? {
            ...payload,
            archiveId: attemptArchiveId,
            existingDocs: Array.isArray(payload.existingDocs)
              ? packCompactExistingDocsForUpload(payload.existingDocs)
              : undefined
          }
        : {
            ...payload,
            archiveId: attemptArchiveId,
            ...(lastTimedOutArchiveId ? { checkPreviousArchiveId: lastTimedOutArchiveId } : {}),
            autoAnalyze: false,
            existingDocs: undefined,
            title:
              payload.title && String(payload.title).trim()
                ? payload.title
                : fallbackTitleFromName
          };

    try {
      const resp = await fetchWithTimeout("/api/agent/process-document", {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(attemptPayload),
        timeoutMs: 50000
      });

      const rawText = await resp.text().catch(() => "");
      let data: any = null;
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch (e) {
          data = null;
        }
      }

      if (data && data.duplicateDetected) {
        return {
          ...data,
          success: false,
          uploadedToArchive: false,
          rateLimited: sawRateLimitAnyAttempt,
          timedOut: sawTimeoutAnyAttempt,
          attemptsUsed: attempt
        };
      }

      if (resp.ok && data && data.success && data.uploadedToArchive) {
        return {
          ...data,
          rateLimited: sawRateLimitAnyAttempt,
          timedOut: sawTimeoutAnyAttempt,
          attemptsUsed: attempt
        };
      }

      if (data && data.error) {
        if (data.isDailyLimit) {
          return {
            success: false,
            uploadedToArchive: false,
            error: String(data.error),
            isPermanentError: true,
            attemptsUsed: attempt
          };
        }
        const rawErrMsg = String(data.error);
        if (resp.status === 401 && !didAuthRefresh && isSiteAuthErrorText(rawErrMsg)) {
          didAuthRefresh = true;
          const refreshedToken = await forceRefreshSupabaseAccessToken();
          if (refreshedToken) {
            attempt--;
            continue;
          }
        }
        lastAttemptWasRateLimit = isRateLimitError(resp.status, rawErrMsg);
        if (lastAttemptWasRateLimit) sawRateLimitAnyAttempt = true;
        if (isTimeoutError(resp.status, rawErrMsg)) {
          sawTimeoutAnyAttempt = true;
          lastTimedOutArchiveId = attemptArchiveId || lastTimedOutArchiveId;
        }
        lastError = formatArchiveErrorToBengali(resp.status, rawErrMsg);
        if (isPermanentArchiveErrorText(resp.status, rawErrMsg)) {
          return {
            success: false,
            uploadedToArchive: false,
            error: lastError,
            isPermanentError: true,
            rateLimited: sawRateLimitAnyAttempt,
            timedOut: sawTimeoutAnyAttempt,
            attemptsUsed: attempt
          };
        }
      } else {
        const formatted = formatNonJsonHttpError(resp.status, rawText);
        lastError = formatted.message;
        lastAttemptWasRateLimit = isRateLimitError(resp.status, rawText || lastError);
        if (lastAttemptWasRateLimit) sawRateLimitAnyAttempt = true;
        if (isTimeoutError(resp.status, rawText || lastError)) {
          sawTimeoutAnyAttempt = true;
          lastTimedOutArchiveId = attemptArchiveId || lastTimedOutArchiveId;
        }
        if (formatted.isPermanent) {
          return {
            success: false,
            uploadedToArchive: false,
            error: lastError,
            isPermanentError: true,
            rateLimited: sawRateLimitAnyAttempt,
            timedOut: sawTimeoutAnyAttempt,
            attemptsUsed: attempt
          };
        }
      }
    } catch (err: any) {
      if (err?.name === "AbortError") {
        lastAttemptWasRateLimit = true;
        sawRateLimitAnyAttempt = true;
        sawTimeoutAnyAttempt = true;
        lastTimedOutArchiveId = attemptArchiveId || lastTimedOutArchiveId;
        lastError = "সার্ভারের সাথে সংযোগের সময়সীমা (৫০ সেকেন্ড Timeout) শেষ হয়েছে।";
      } else {
        lastAttemptWasRateLimit = false;
        lastError = `নেটওয়ার্ক বা সার্ভার সংযোগ ত্রুটি: ${err?.message || "ইন্টারনেট সংযোগ বিচ্ছিন্ন"}`;
      }
    }
  }

  const maxAttemptsBn = String(maxAttempts).replace(/\d/g, d => "০১২৩৪৫৬৭৮৯"[Number(d)]);
  return {
    success: false,
    uploadedToArchive: false,
    error: `${maxAttemptsBn} বার নিরাপদ চেষ্টার পরও ব্যর্থ — মূল কারণ: ${formatArchiveErrorToBengali(0, lastError)}`,
    isPermanentError: false,
    rateLimited: sawRateLimitAnyAttempt,
    timedOut: sawTimeoutAnyAttempt,
    attemptsUsed: maxAttempts
  };
}

/**
 * Generates a concise, plain-Bengali "মূল কথা" (Key Takeaway) summary of a document
 * with strict zero-guessing behavior for unclear/blurry scans.
 */
export async function summarizeDocumentWithAI(params: {
  fileBase64?: string;
  mimeType?: string;
  archiveId?: string;
  fileName?: string;
  downloadUrl?: string;
  title?: string;
  memoNo?: string;
  authority?: string;
  signal?: AbortSignal;
}): Promise<SummarizeDocumentResponse> {
  const {
    fileBase64,
    mimeType,
    archiveId,
    fileName,
    downloadUrl,
    title,
    memoNo,
    authority,
    signal
  } = params;

  try {
    const res = await fetchWithTimeout("/api/agent/summarize-document", {
      method: "POST",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        fileBase64: fileBase64 || undefined,
        mimeType: mimeType || undefined,
        archiveId: archiveId || undefined,
        fileName: fileName || undefined,
        downloadUrl: downloadUrl || undefined,
        title: title || undefined,
        memoNo: memoNo || undefined,
        authority: authority || undefined
      }),
      timeoutMs: 29000,
      signal
    });

    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const data = await res.json();
      if (data.apiKeyMissing) {
        return {
          success: false,
          apiKeyMissing: true,
          error: data.error || "GEMINI_API_KEY কনফিগার করা নেই।"
        };
      }
      if (res.ok && data.success && data.data) {
        return {
          success: true,
          data: data.data
        };
      }
      return {
        success: false,
        apiKeyMissing: !!data.apiKeyMissing,
        error: data.error || "ডকুমেন্টটির মূল কথা তৈরি করা যায়নি।"
      };
    }

    return {
      success: false,
      error: `সার্ভার থেকে অপ্রত্যাশিত উত্তর পাওয়া গেছে (HTTP ${res.status})।`
    };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      return {
        success: false,
        timedOut: true,
        error: "ডকুমেন্টটি পড়ে মূল কথা তৈরি করতে সময় বেশি লাগছে (Timeout)। অনুগ্রহ করে পুনরায় চেষ্টা করুন।"
      };
    }
    return {
      success: false,
      error: err?.message || "এআই সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।"
    };
  }
}

/**
 * Checks Serial Lock uploaded pages for missing printed page numbers or content continuity gaps.
 */
export async function checkSerialPagesWithAI(
  pages: SerialPageCheckInput[],
  signal?: AbortSignal
): Promise<SerialPageCheckResponse> {
  try {
    const res = await fetchWithTimeout("/api/agent/check-serial-pages", {
      method: "POST",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ pages }),
      timeoutMs: 25000,
      signal
    });

    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const data = await res.json();
      if (res.ok && data.success) {
        return {
          success: true,
          isAiChecked: data.isAiChecked,
          hasMissingPages: Boolean(data.hasMissingPages),
          summaryMessage: data.summaryMessage,
          missingItems: Array.isArray(data.missingItems) ? data.missingItems : []
        };
      }
      return {
        success: false,
        error: data.error || "সিরিয়াল পেজ যাচাই সম্পন্ন হয়নি।"
      };
    }

    return {
      success: false,
      error: `সিরিয়াল পেজ যাচাইয়ে সার্ভার ত্রুটি (HTTP ${res.status})`
    };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      return {
        success: false,
        error: "পেজ ধারাবাহিকতা যাচাইয়ে সময়সীমা অতিক্রম করেছে।"
      };
    }
    return {
      success: false,
      error: err?.message || "সিরিয়াল পেজ যাচাইয়ে সংযোগ ব্যর্থ হয়েছে।"
    };
  }
}

export interface FixTitleResponse {
  success: boolean;
  apiKeyMissing?: boolean;
  timedOut?: boolean;
  error?: string;
  data?: {
    title: string;
    memoNo?: string;
    docDate?: string;
    isUnclear?: boolean;
    unclearNote?: string;
    duplicateMatch?: DuplicateMatchInfo | null;
  };
}

/**
 * Reads the actual document and generates a clean, relevant official Bengali title via Gemini AI,
 * optionally checking a pre-selected slice of existing documents for duplicates.
 */
export async function fixDocumentTitleWithAI(params: {
  fileBase64?: string;
  mimeType?: string;
  archiveId?: string;
  fileName?: string;
  downloadUrl?: string;
  category?: string;
  memoNo?: string;
  authority?: string;
  currentTitle?: string;
  existingDocs?: ExistingDocCheckItem[];
  signal?: AbortSignal;
}): Promise<FixTitleResponse> {
  const {
    fileBase64,
    mimeType,
    archiveId,
    fileName,
    downloadUrl,
    category,
    memoNo,
    authority,
    currentTitle,
    existingDocs,
    signal
  } = params;

  try {
    const res = await fetchWithTimeout("/api/agent/fix-title", {
      method: "POST",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        fileBase64: fileBase64 || undefined,
        mimeType: mimeType || undefined,
        archiveId: archiveId || undefined,
        fileName: fileName || undefined,
        downloadUrl: downloadUrl || undefined,
        category: category || undefined,
        memoNo: memoNo || undefined,
        authority: authority || undefined,
        currentTitle: currentTitle || undefined,
        existingDocs: Array.isArray(existingDocs) ? existingDocs.slice(0, 40) : undefined
      }),
      timeoutMs: 29000,
      signal
    });

    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const data = await res.json();
      if (data.apiKeyMissing) {
        return {
          success: false,
          apiKeyMissing: true,
          error: data.error || "GEMINI_API_KEY কনফিগার করা নেই।"
        };
      }
      if (res.ok && data.success && data.data?.title) {
        return {
          success: true,
          data: data.data
        };
      }
      return {
        success: false,
        apiKeyMissing: !!data.apiKeyMissing,
        error: data.error || "ডকুমেন্টটির শিরোনাম তৈরি করা যায়নি।"
      };
    }

    return {
      success: false,
      error: `সার্ভার থেকে অপ্রত্যাশিত উত্তর পাওয়া গেছে (HTTP ${res.status})।`
    };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      return {
        success: false,
        timedOut: true,
        error: "ডকুমেন্টটি পড়ে শিরোনাম তৈরি করতে সময় বেশি লাগছে (Timeout)। অনুগ্রহ করে পুনরায় চেষ্টা করুন।"
      };
    }
    return {
      success: false,
      error: err?.message || "এআই সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।"
    };
  }
}

export const normalizeDigitsToEn = (s: string): string =>
  String(s || '').replace(/[০-৯]/g, d => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));

export const extractPartTagFromTitle = (title: string): string => {
  const m = String(title || '').match(/\[অংশ\s*([০-৯0-9]+)\s*\/\s*([০-৯0-9]+)\]/i);
  if (!m) return '';
  return `${normalizeDigitsToEn(m[1])}/${normalizeDigitsToEn(m[2])}`;
};

export const hasConflictingPartTags = (titleA: string = '', titleB: string = ''): boolean => {
  const pA = extractPartTagFromTitle(titleA);
  const pB = extractPartTagFromTitle(titleB);
  return Boolean(pA && pB && pA !== pB);
};

export const normalizeMemoForDupCheck = (memo: string = ''): string =>
  normalizeDigitsToEn(memo || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff]/g, '')
    .trim();

export const normalizeDateForDupCheck = (raw: string = ''): string => {
  const s = normalizeDigitsToEn(raw || '').trim();
  if (!s) return '';
  const m1 = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m1) return `${m1[1]}-${m1[2].padStart(2, '0')}-${m1[3].padStart(2, '0')}`;
  const m2 = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m2) return `${m2[3]}-${m2[2].padStart(2, '0')}-${m2[1].padStart(2, '0')}`;
  return s.toLowerCase();
};

const FUZZY_STOP_WORDS = new Set([
  'সংক্রান্ত', 'বিষয়', 'বিষয়ে', 'প্রসঙ্গে', 'এর', 'ও', 'এবং', 'হতে', 'থেকে', 'আওতায়',
  'কিংবা', 'বা', 'মর্মে', 'জন্য', 'প্রজ্ঞাপন', 'সার্কুলার', 'পরিপত্র', 'অফিস', 'আদেশ',
  'গেজেট', 'বিজ্ঞপ্তি', 'সকল', 'বিভিন্ন', 'নম্বর', 'তারিখ', 'অনুযায়ী', 'মোতাবেক', 'পত্র'
]);

const stemBnToken = (tk: string): string => {
  if (!/[\u0980-\u09ff]/.test(tk) || tk.length < 5) return tk;
  const stripped = tk.replace(/(?:গুলোর|গুলো|সমূহের|সমূহ|দের|য়ের|ের|তে|কে|য়ে|র)$/u, "");
  return stripped.length >= 3 ? stripped : tk;
};

const extractTitleTokensAndYears = (title: string) => {
  const cleaned = normalizeDigitsToEn(title || '')
    .replace(/\[অংশ\s*[0-9]+\s*\/\s*[0-9]+\]/gi, ' ')
    .replace(/[^\u0980-\u09ffa-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const rawTokens = cleaned.split(/\s+/).filter(Boolean);
  const years = rawTokens.filter(w => /^(?:19|20)\d{2}$/.test(w));
  const tokens = Array.from(new Set(rawTokens.filter(w => w.length > 1 && !FUZZY_STOP_WORDS.has(w)).map(stemBnToken)));
  return { cleaned, tokens, years };
};

export const normalizeShortExactTitle = (title: string = ''): string =>
  normalizeDigitsToEn(title || '')
    .replace(/\[অংশ\s*[0-9]+\s*\/\s*[0-9]+\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

export async function computeFileContentHash(dataUrlOrBase64: string): Promise<string> {
  try {
    if (!dataUrlOrBase64) return '';
    const rawBase64 = (dataUrlOrBase64.includes(',') ? dataUrlOrBase64.split(',')[1] : dataUrlOrBase64).replace(/\s/g, '');
    if (!rawBase64) return '';
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof atob === 'function') {
      const bin = atob(rawBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch (e) {
    console.warn('File hash calculation skipped:', e);
  }
  return '';
}

export const extractCanonicalMemoDigits = (memo: string = ''): string =>
  normalizeDigitsToEn(memo || '').replace(/\D/g, '').trim();

export const buildContentSignatureText = (raw: string | string[] | undefined): string => {
  if (!raw) return '';
  const pieces = Array.isArray(raw)
    ? raw
    : String(raw).split(/[|,;\n]+/);
  const uniqueTokens: string[] = [];
  const seen = new Set<string>();
  for (const part of pieces) {
    const cleaned = normalizeDigitsToEn(String(part || ''))
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    if (cleaned.length < 2 || FUZZY_STOP_WORDS.has(cleaned)) continue;
    if (!seen.has(cleaned)) {
      seen.add(cleaned);
      uniqueTokens.push(cleaned);
    }
    if (uniqueTokens.length >= 8) break;
  }
  return uniqueTokens.join(' | ').slice(0, 140);
};

export const computeSignatureOverlap = (
  sigA: string = '',
  sigB: string = ''
): { score: number; sharedCount: number; sharedTokens: string[] } => {
  const prepTokens = (sig: string): string[] => {
    const parts = normalizeDigitsToEn(sig || '')
      .toLowerCase()
      .split(/[|,;\n]+/)
      .flatMap(p => p.replace(/[^\u0980-\u09ffa-zA-Z0-9\s.-]/g, ' ').split(/\s+/))
      .map(t => stemBnToken(t.trim()))
      .filter(t => t.length >= 2 && !FUZZY_STOP_WORDS.has(t));
    return Array.from(new Set(parts));
  };
  const aTokens = prepTokens(sigA);
  const bTokens = prepTokens(sigB);
  if (aTokens.length === 0 || bTokens.length === 0) {
    return { score: 0, sharedCount: 0, sharedTokens: [] };
  }
  const setB = new Set(bTokens);
  const sharedTokens = aTokens.filter(t => setB.has(t));
  if (sharedTokens.length === 0) {
    return { score: 0, sharedCount: 0, sharedTokens: [] };
  }
  const minLen = Math.min(aTokens.length, bTokens.length);
  const unionLen = new Set([...aTokens, ...bTokens]).size;
  const score = (sharedTokens.length / minLen) * 0.65 + (sharedTokens.length / unionLen) * 0.35;
  return { score, sharedCount: sharedTokens.length, sharedTokens };
};

const NIBBLE_POPCOUNT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

const computeDHashHexFromGrid = (grid: Uint8Array | null): string => {
  if (!grid || grid.length !== 17 * 16) return '';

  let minLum = 255;
  let maxLum = 0;
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] < minLum) minLum = grid[i];
    if (grid[i] > maxLum) maxLum = grid[i];
  }
  // Reject completely blank/washed-out frames so blank scans never collide
  if (maxLum - minLum < 12) return '';

  let hex = '';
  let nibble = 0;
  let bitPos = 0;
  for (let y = 0; y < 16; y++) {
    const rowOffset = y * 17;
    for (let x = 0; x < 16; x++) {
      const bit = grid[rowOffset + x] > grid[rowOffset + x + 1] ? 1 : 0;
      nibble = (nibble << 1) | bit;
      bitPos++;
      if (bitPos === 4) {
        hex += nibble.toString(16);
        nibble = 0;
        bitPos = 0;
      }
    }
  }
  // Reject degenerate constant hashes
  if (/^0+$/.test(hex) || /^f+$/i.test(hex)) return '';
  return hex;
};

/**
 * Layer 1: Computes a 256-bit (64 hex chars) horizontal dHash perceptual visual fingerprint
 * for images and PDF page 1. Resilient to JPEG compression, WhatsApp forwarding & resizing.
 */
export async function computeVisualPerceptualHash(dataUrl: string, mimeType?: string): Promise<string> {
  try {
    const grid = await renderDataUrlToGrayscaleGrid(dataUrl, mimeType, 17, 16, 1);
    return computeDHashHexFromGrid(grid);
  } catch {
    return '';
  }
}

/**
 * Computes a 256-bit horizontal dHash for EVERY page of a PDF (or single image) in 1-based index alignment.
 * Empty/blank pages preserve `""` at their position so `index + 1` always matches the true PDF page number.
 */
export async function computeAllPdfPageVisualHashes(
  dataUrl: string,
  mimeType?: string,
  maxPages = 200
): Promise<string[]> {
  if (!dataUrl) return [];
  const lowerMime = (mimeType || '').toLowerCase();
  const isPdf = lowerMime.includes('pdf') || dataUrl.startsWith('data:application/pdf');
  if (!isPdf) {
    const singleHash = await computeVisualPerceptualHash(dataUrl, mimeType);
    return singleHash ? [singleHash] : [];
  }
  try {
    const { grids } = await renderPdfAllPagesToGrayscaleGrids(dataUrl, 17, 16, maxPages);
    if (!Array.isArray(grids) || grids.length === 0) return [];
    const hashes = grids.map(g => computeDHashHexFromGrid(g));
    return hashes.some(Boolean) ? hashes : [];
  } catch {
    const fallbackFirst = await computeVisualPerceptualHash(dataUrl, mimeType);
    return fallbackFirst ? [fallbackFirst] : [];
  }
}

export function computeVisualSimilarity(hashA?: string, hashB?: string): number {
  const a = String(hashA || '').trim().toLowerCase();
  const b = String(hashB || '').trim().toLowerCase();
  if (!a || !b || a.length !== b.length || a.length < 16) return 0;
  if (!/^[0-9a-f]+$/.test(a) || !/^[0-9a-f]+$/.test(b)) return 0;
  if (/^0+$/.test(a) || /^f+$/.test(a) || /^0+$/.test(b) || /^f+$/.test(b)) return 0;

  let diffBits = 0;
  for (let i = 0; i < a.length; i++) {
    const xorVal = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    diffBits += NIBBLE_POPCOUNT[xorVal];
  }
  const totalBits = a.length * 4;
  return Math.max(0, 1 - diffBits / totalBits);
}

export interface VisualPageMatchResult {
  sim: number;
  matchedPageNumber: number;
  matchedTotalPages: number;
  incomingPageNumber: number;
}

export function findBestVisualPageMatch(
  incomingHashes: string[] | undefined,
  target: { visualHash?: string; pageVisualHashes?: string[] }
): VisualPageMatchResult {
  const inArr = (Array.isArray(incomingHashes) ? incomingHashes : []).map(h =>
    String(h || '').trim().toLowerCase()
  );
  const hasPageHashes =
    Array.isArray(target.pageVisualHashes) &&
    target.pageVisualHashes.some(h => Boolean(String(h || '').trim()));
  const targetArrRaw = hasPageHashes
    ? target.pageVisualHashes!
    : target.visualHash
    ? [target.visualHash]
    : [];
  const targetArr = targetArrRaw.map(h => String(h || '').trim().toLowerCase());

  if (inArr.length === 0 || targetArr.length === 0) {
    return {
      sim: 0,
      matchedPageNumber: 1,
      matchedTotalPages: targetArr.length || 1,
      incomingPageNumber: 1
    };
  }

  let best: VisualPageMatchResult = {
    sim: 0,
    matchedPageNumber: 1,
    matchedTotalPages: targetArr.length,
    incomingPageNumber: 1
  };

  for (let i = 0; i < inArr.length; i++) {
    const hIn = inArr[i];
    if (!hIn) continue;
    for (let j = 0; j < targetArr.length; j++) {
      const hTarget = targetArr[j];
      if (!hTarget) continue;
      const s = computeVisualSimilarity(hIn, hTarget);
      if (s > best.sim) {
        best = {
          sim: s,
          matchedPageNumber: j + 1,
          matchedTotalPages: targetArr.length,
          incomingPageNumber: i + 1
        };
      }
    }
  }

  return best;
}

const toBnNumStr = (num: number): string =>
  String(num).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[Number(d)]);

export const formatVisualPageDuplicateReason = (params: {
  docTitle: string;
  matchedPageNumber: number;
  incomingTotalPages?: number;
  incomingPageNumber?: number;
  similarityPercent: number;
}): string => {
  const { docTitle, matchedPageNumber, incomingTotalPages = 1, incomingPageNumber = 1, similarityPercent } = params;
  const safeTitle = docTitle || 'পূর্ববর্তী ডকুমেন্ট';
  const pctBn = toBnNumStr(similarityPercent);
  const targetPageBn = toBnNumStr(matchedPageNumber);
  if (incomingTotalPages > 1) {
    const inPageBn = toBnNumStr(incomingPageNumber);
    return `নতুন PDF-এর ${inPageBn} নম্বর পেজটি পূর্বেই “${safeTitle}”-এর ${targetPageBn} নম্বর পেজে পূর্বেই আপলোড করা আছে (${pctBn}% মিল)।`;
  }
  return `এই পেজটি পূর্বেই “${safeTitle}”-এর ${targetPageBn} নম্বর পেজে পূর্বেই আপলোড করা আছে (${pctBn}% মিল)।`;
};

export const computeFuzzyTitleScore = (titleA: string = '', titleB: string = ''): number => {
  const a = extractTitleTokensAndYears(titleA);
  const b = extractTitleTokensAndYears(titleB);
  if (!a.cleaned || !b.cleaned) return 0;
  if (a.cleaned === b.cleaned) return 1;
  if (a.tokens.length === 0 || b.tokens.length === 0) return 0;

  const setB = new Set(b.tokens);
  let intersect = 0;
  for (const tk of a.tokens) {
    if (setB.has(tk)) intersect++;
  }
  if (intersect === 0) return 0;

  const minLen = Math.min(a.tokens.length, b.tokens.length);
  const unionLen = new Set([...a.tokens, ...b.tokens]).size;
  let score = (intersect / minLen) * 0.6 + (intersect / unionLen) * 0.4;

  if (a.years.length > 0 && b.years.length > 0) {
    const sameYear = a.years.some(y => b.years.includes(y));
    if (!sameYear) score *= 0.65;
  }
  return score;
};

/**
 * Fast text-only semantic duplicate verification across candidate vault documents
 * after a Bengali title has been extracted.
 */
export async function verifyFixedTitleDuplicateWithAI(params: {
  suggestedTitle: string;
  currentTitle?: string;
  memoNo?: string;
  docDate?: string;
  category?: string;
  authority?: string;
  contentSignature?: string;
  candidates: ExistingDocCheckItem[];
  signal?: AbortSignal;
}): Promise<{
  success: boolean;
  duplicateMatch?: DuplicateMatchInfo | null;
  isBorderline?: boolean;
  borderlineCandidate?: ExistingDocCheckItem | null;
  error?: string;
}> {
  const { suggestedTitle, currentTitle, memoNo, docDate, category, authority, contentSignature, candidates, signal } = params;
  if (!suggestedTitle || !Array.isArray(candidates) || candidates.length === 0) {
    return { success: true, duplicateMatch: null, isBorderline: false, borderlineCandidate: null };
  }

  try {
    const res = await fetchWithTimeout("/api/agent/fix-title", {
      method: "POST",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        mode: "verify_duplicate",
        suggestedTitle,
        currentTitle: currentTitle || undefined,
        memoNo: memoNo || undefined,
        docDate: docDate || undefined,
        category: category || undefined,
        authority: authority || undefined,
        contentSignature: contentSignature || undefined,
        candidates: candidates.slice(0, 15)
      }),
      timeoutMs: 12000,
      signal
    });

    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const data = await res.json();
      if (res.ok && data.success) {
        return {
          success: true,
          duplicateMatch: data.duplicateMatch || null,
          isBorderline: Boolean(data.isBorderline),
          borderlineCandidate: data.borderlineCandidate || null
        };
      }
      return {
        success: false,
        duplicateMatch: null,
        isBorderline: false,
        borderlineCandidate: null,
        error: data.error
      };
    }

    return { success: false, duplicateMatch: null, isBorderline: false, borderlineCandidate: null };
  } catch (err: any) {
    return {
      success: false,
      duplicateMatch: null,
      isBorderline: false,
      borderlineCandidate: null,
      error: err?.message || "ডুপ্লিকেট যাচাইয়ে সংযোগ ত্রুটি হয়েছে।"
    };
  }
}

/**
 * Step 3: Deep Original File Verification on borderline suspects.
 * Downloads existing suspect file from Archive.org on the server and compares both files with Gemini Vision.
 */
export async function deepCompareDuplicateWithAI(params: {
  fileBase64: string;
  fileName: string;
  mimeType: string;
  candidateDoc: ExistingDocCheckItem & {
    matchedPageNumber?: number;
    matchedTotalPages?: number;
    incomingPageNumber?: number;
  };
  newDocMeta?: {
    title?: string;
    memoNo?: string;
    docDate?: string;
    authority?: string;
  };
  signal?: AbortSignal;
}): Promise<{
  success: boolean;
  checked?: boolean;
  duplicateMatch?: DuplicateMatchInfo | null;
}> {
  const { fileBase64, fileName, mimeType, candidateDoc, newDocMeta, signal } = params;
  if (!fileBase64 || !candidateDoc) {
    return { success: true, checked: false, duplicateMatch: null };
  }

  const rawBase64 = fileBase64.includes(",") ? fileBase64.split(",")[1] : fileBase64;
  let detectedMime = mimeType;
  if (!detectedMime) {
    if (fileName.toLowerCase().endsWith(".pdf")) detectedMime = "application/pdf";
    else if (fileName.toLowerCase().endsWith(".png")) detectedMime = "image/png";
    else if (fileName.toLowerCase().endsWith(".webp")) detectedMime = "image/webp";
    else detectedMime = "image/jpeg";
  }

  try {
    const res = await fetchWithTimeout("/api/agent/analyze-document", {
      method: "POST",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        mode: "deep_compare",
        fileBase64: rawBase64,
        fileName,
        mimeType: detectedMime,
        candidateDoc,
        newDocMeta
      }),
      timeoutMs: 22000,
      signal
    });

    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const data = await res.json();
      if (res.ok && data.success) {
        return {
          success: true,
          checked: Boolean(data.checked),
          duplicateMatch: data.duplicateMatch || null
        };
      }
    }
    return { success: false, checked: false, duplicateMatch: null };
  } catch {
    return { success: false, checked: false, duplicateMatch: null };
  }
}

/**
 * Full-Vault 3-Step Multi-Signal Duplicate Orchestrator (Layers 1, 2 & 3):
 * Step 1: Scans ALL documents across vault & pending using SHA-256, page-by-page 256-bit visual dHash,
 *         canonical memo digits, contentSignature token overlap, date/authority, and stemmed fuzzy titles.
 * Step 2: Sends top 15 suspicious candidates across the whole vault to fast semantic AI verification.
 * Step 3: Escalates visual borderline (78%-91%) and text borderline suspects to Gemini Vision deep compare.
 */
export async function verifyFullVaultDuplicateClient(params: {
  extractedTitle: string;
  currentTitle?: string;
  memoNo?: string;
  docDate?: string;
  category?: string;
  authority?: string;
  fileHash?: string;
  visualHash?: string;
  pageVisualHashes?: string[];
  canonicalMemoDigits?: string;
  contentSignature?: string;
  isSerialMode?: boolean;
  existingDocs: ExistingDocCheckItem[];
  excludeId?: string;
  fileBase64?: string;
  fileName?: string;
  mimeType?: string;
  signal?: AbortSignal;
  onPhaseChange?: (phaseMessage: string) => void;
}): Promise<DuplicateMatchInfo | null> {
  const {
    extractedTitle,
    currentTitle,
    memoNo,
    docDate,
    category,
    authority,
    fileHash,
    visualHash,
    pageVisualHashes,
    canonicalMemoDigits,
    contentSignature,
    isSerialMode = false,
    existingDocs,
    excludeId,
    fileBase64,
    fileName,
    mimeType,
    signal,
    onPhaseChange
  } = params;

  if (!Array.isArray(existingDocs) || existingDocs.length === 0) return null;

  const cleanTitle = String(extractedTitle || "").trim();
  const partTaggedRef = String(currentTitle || cleanTitle);
  const normMemo = normalizeMemoForDupCheck(memoNo || "");
  const cleanCanonicalDigits = canonicalMemoDigits || extractCanonicalMemoDigits(memoNo || "");
  const cleanSignature = buildContentSignatureText(contentSignature);
  const normDate = normalizeDateForDupCheck(docDate || "");
  const cleanFileHash = String(fileHash || "").trim().toLowerCase();
  const cleanVisualHash = String(visualHash || "").trim().toLowerCase();
  let incomingPageHashes: string[] =
    Array.isArray(pageVisualHashes) && pageVisualHashes.some(Boolean)
      ? pageVisualHashes.map(h => String(h || "").trim().toLowerCase())
      : cleanVisualHash
      ? [cleanVisualHash]
      : [];

  if (
    (!Array.isArray(pageVisualHashes) || !pageVisualHashes.some(Boolean)) &&
    fileBase64 &&
    ((mimeType || "").toLowerCase().includes("pdf") ||
      (fileName || "").toLowerCase().endsWith(".pdf") ||
      fileBase64.startsWith("data:application/pdf"))
  ) {
    const pdfDataUrl = fileBase64.startsWith("data:")
      ? fileBase64
      : `data:application/pdf;base64,${fileBase64}`;
    const computedPages = await computeAllPdfPageVisualHashes(pdfDataUrl, "application/pdf");
    if (computedPages.length > 0) {
      incomingPageHashes = computedPages;
    }
  }

  const normShortTitle = normalizeShortExactTitle(cleanTitle);
  const normAuthority = normalizeShortExactTitle(authority || "");

  const visualConfirmThreshold = isSerialMode ? 0.97 : 0.92;
  const visualSuspectThreshold = isSerialMode ? 0.82 : 0.78;

  const scoredCandidates: Array<{ doc: ExistingDocCheckItem; score: number }> = [];
  const visualBorderlineCandidates: Array<{
    doc: ExistingDocCheckItem;
    sim: number;
    matchedPageNumber: number;
    matchedTotalPages: number;
    incomingPageNumber: number;
  }> = [];

  for (const doc of existingDocs) {
    if (!doc) continue;
    if (excludeId && doc.id === excludeId) continue;

    const docTitle = String(doc.title || "").trim();
    if (hasConflictingPartTags(partTaggedRef, docTitle)) continue;

    // Signal 1A: Exact SHA-256 byte fingerprint
    const docFileHash = String(doc.fileHash || "").trim().toLowerCase();
    if (cleanFileHash && docFileHash && cleanFileHash === docFileHash) {
      return {
        isDuplicate: true,
        matchedId: doc.id,
        matchedTitle: docTitle || doc.memoNo || "পূর্ববর্তী নথি",
        matchedMemoNo: doc.memoNo,
        matchedDocDate: doc.docDate,
        location: doc.location === "pending" ? "pending" : "vault",
        similarityPercent: 100,
        matchSource: "file_hash",
        reason: "মূল ফাইলের ডিজিটাল ফিঙ্গারপ্রিন্ট (SHA-256) পূর্ববর্তী নথির সাথে শতভাগ মিলে গেছে।"
      };
    }

    // Signal 1B: Page-by-Page Perceptual Visual dHash similarity (catches any page inside a multi-page PDF)
    const vis = findBestVisualPageMatch(incomingPageHashes, doc);
    const visualSim = vis.sim;
    if (visualSim >= visualConfirmThreshold) {
      const pct = Math.round(visualSim * 100);
      return {
        isDuplicate: true,
        matchedId: doc.id,
        matchedTitle: docTitle || doc.memoNo || "পূর্ববর্তী নথি",
        matchedMemoNo: doc.memoNo,
        matchedDocDate: doc.docDate,
        location: doc.location === "pending" ? "pending" : "vault",
        similarityPercent: pct,
        matchSource: "visual_hash",
        matchedPageNumber: vis.matchedPageNumber,
        matchedTotalPages: vis.matchedTotalPages,
        incomingPageNumber: vis.incomingPageNumber,
        reason: formatVisualPageDuplicateReason({
          docTitle: docTitle || doc.memoNo || "পূর্ববর্তী নথি",
          matchedPageNumber: vis.matchedPageNumber,
          incomingTotalPages: incomingPageHashes.length,
          incomingPageNumber: vis.incomingPageNumber,
          similarityPercent: pct
        })
      };
    }

    const docMemo = normalizeMemoForDupCheck(doc.memoNo || "");
    const docCanonicalDigits = doc.canonicalMemoDigits || extractCanonicalMemoDigits(doc.memoNo || "");
    const docNormDate = normalizeDateForDupCheck(doc.docDate || "");
    const conflictingDate = Boolean(normDate && docNormDate && normDate !== docNormDate);

    // Signal 2A: Exact normalized Bengali/English memo number OR canonical digits-only memo number match
    if (normMemo && normMemo.length >= 5 && docMemo && normMemo === docMemo) {
      return {
        isDuplicate: true,
        matchedId: doc.id,
        matchedTitle: docTitle || doc.memoNo || "পূর্ববর্তী নথি",
        matchedMemoNo: doc.memoNo,
        matchedDocDate: doc.docDate,
        location: doc.location === "pending" ? "pending" : "vault",
        similarityPercent: 99,
        matchSource: "memo_no",
        reason: `স্মারক নম্বর (${doc.memoNo || memoNo}) ভল্টের পূর্ববর্তী নথির সাথে মিলে গেছে।`
      };
    }

    if (
      !conflictingDate &&
      cleanCanonicalDigits &&
      cleanCanonicalDigits.length >= 8 &&
      docCanonicalDigits &&
      cleanCanonicalDigits === docCanonicalDigits
    ) {
      return {
        isDuplicate: true,
        matchedId: doc.id,
        matchedTitle: docTitle || doc.memoNo || "পূর্ববর্তী নথি",
        matchedMemoNo: doc.memoNo,
        matchedDocDate: doc.docDate,
        location: doc.location === "pending" ? "pending" : "vault",
        similarityPercent: 98,
        matchSource: "canonical_memo",
        reason: `স্মারক নম্বরের মূল সংখ্যা (${doc.memoNo || memoNo}) ফরম্যাট বা ডট/হাইফেন বাদেও পূর্ববর্তী নথির সাথে মিলে গেছে।`
      };
    }

    const conflictingMemo = Boolean(
      normMemo && docMemo && normMemo.length >= 6 && docMemo.length >= 6 && normMemo !== docMemo &&
      (!cleanCanonicalDigits || !docCanonicalDigits || cleanCanonicalDigits !== docCanonicalDigits)
    );
    const conflictingCanonicalMemo = Boolean(
      cleanCanonicalDigits && docCanonicalDigits &&
      cleanCanonicalDigits.length >= 8 && docCanonicalDigits.length >= 8 &&
      cleanCanonicalDigits !== docCanonicalDigits
    );

    // Escalate 78%-91% visual borderline candidates to AI Vision deep compare even if an inner page lacked a date
    if (visualSim >= visualSuspectThreshold && !conflictingMemo) {
      visualBorderlineCandidates.push({
        doc,
        sim: visualSim,
        matchedPageNumber: vis.matchedPageNumber,
        matchedTotalPages: vis.matchedTotalPages,
        incomingPageNumber: vis.incomingPageNumber
      });
    }

    let score = cleanTitle && docTitle ? computeFuzzyTitleScore(cleanTitle, docTitle) : 0;
    const exactShortTitleMatch = Boolean(
      normShortTitle &&
      docTitle &&
      normShortTitle === normalizeShortExactTitle(docTitle)
    );

    if (!conflictingMemo && !conflictingCanonicalMemo && !conflictingDate && (exactShortTitleMatch || (cleanTitle.length >= 8 && score >= 0.9))) {
      return {
        isDuplicate: true,
        matchedId: doc.id,
        matchedTitle: docTitle,
        matchedMemoNo: doc.memoNo,
        matchedDocDate: doc.docDate,
        location: doc.location === "pending" ? "pending" : "vault",
        similarityPercent: exactShortTitleMatch ? 100 : Math.round(score * 100),
        matchSource: exactShortTitleMatch ? "exact_title" : "fuzzy_title",
        reason: exactShortTitleMatch && cleanTitle.length < 8
          ? `ডকুমেন্টের শিরোনাম ("${docTitle}") পূর্ববর্তী নথির সাথে হুবহু মিলে গেছে।`
          : "ডকুমেন্টের মূল শিরোনাম ও বিষয় ভল্টে থাকা নথির সাথে প্রায় হুবহু মিলে গেছে।"
      };
    }

    // Signal 2B: Content signature overlap (rare keyword fingerprint)
    const sigOverlap =
      cleanSignature && doc.contentSignature
        ? computeSignatureOverlap(cleanSignature, doc.contentSignature)
        : { score: 0, sharedCount: 0, sharedTokens: [] };

    if (!conflictingMemo && !conflictingCanonicalMemo && !conflictingDate) {
      if (normMemo && docMemo && normMemo.length >= 4 && (docMemo.includes(normMemo) || normMemo.includes(docMemo))) {
        score = Math.max(score, 0.72);
      }
      if (sigOverlap.sharedCount >= 2) {
        const sigBoost = sigOverlap.sharedCount >= 3 ? 0.30 : 0.18;
        score = Math.min(0.92, Math.max(score + sigBoost, sigOverlap.score));
      }
      if (normDate && docNormDate && normDate === docNormDate && (score >= 0.22 || sigOverlap.sharedCount >= 1)) {
        score = Math.min(0.90, score + 0.16);
      }
      const docAuth = normalizeShortExactTitle(doc.authority || "");
      if (normAuthority && docAuth && (normAuthority === docAuth || normAuthority.includes(docAuth) || docAuth.includes(normAuthority)) && score >= 0.28) {
        score = Math.min(0.89, score + 0.08);
      }
    }

    if (visualSim >= visualSuspectThreshold && !conflictingMemo) {
      score = Math.max(score, visualSim);
    }

    if (score >= 0.34 && !conflictingMemo && !conflictingCanonicalMemo) {
      scoredCandidates.push({ doc, score });
    }
  }

  if (scoredCandidates.length === 0 && visualBorderlineCandidates.length === 0) return null;

  scoredCandidates.sort((a, b) => b.score - a.score);
  visualBorderlineCandidates.sort((a, b) => b.sim - a.sim);

  const topCandidates = scoredCandidates.slice(0, 15).map(item => item.doc);

  if (signal?.aborted) return null;

  let verifyRes: {
    success: boolean;
    duplicateMatch?: DuplicateMatchInfo | null;
    isBorderline?: boolean;
    borderlineCandidate?: ExistingDocCheckItem | null;
  } = { success: true, duplicateMatch: null, isBorderline: false, borderlineCandidate: null };

  if (cleanTitle && topCandidates.length > 0) {
    onPhaseChange?.("🔍 সব নথির সাথে ২য় ধাপে মিল যাচাই চলছে...");

    verifyRes = await verifyFixedTitleDuplicateWithAI({
      suggestedTitle: cleanTitle,
      currentTitle: partTaggedRef,
      memoNo,
      docDate,
      category,
      authority,
      contentSignature: cleanSignature || undefined,
      candidates: topCandidates,
      signal
    });

    if (signal?.aborted) return null;

    if (verifyRes.duplicateMatch?.isDuplicate) {
      return verifyRes.duplicateMatch;
    }
  }

  // Step 3: Deep Original File Verification on visual borderline (78%-91%) + text borderline suspects (up to 2)
  if (fileBase64) {
    const deepQueue: Array<
      ExistingDocCheckItem & {
        matchedPageNumber?: number;
        matchedTotalPages?: number;
        incomingPageNumber?: number;
      }
    > = [];
    const seenDeepIds = new Set<string>();
    const pushDeep = (
      cand:
        | (ExistingDocCheckItem & {
            matchedPageNumber?: number;
            matchedTotalPages?: number;
            incomingPageNumber?: number;
          })
        | null
        | undefined
    ) => {
      if (!cand) return;
      if (!(cand.archiveId || cand.downloadUrl || cand.archiveUrl)) return;
      const key = String(cand.id || cand.archiveId || cand.title || "");
      if (seenDeepIds.has(key)) return;
      seenDeepIds.add(key);
      deepQueue.push(cand);
    };

    for (const vItem of visualBorderlineCandidates) {
      if (deepQueue.length >= 2) break;
      pushDeep({
        ...vItem.doc,
        matchedPageNumber: vItem.matchedPageNumber,
        matchedTotalPages: vItem.matchedTotalPages,
        incomingPageNumber: vItem.incomingPageNumber
      });
    }

    if (verifyRes.isBorderline && verifyRes.borderlineCandidate) {
      pushDeep(verifyRes.borderlineCandidate);
    }

    for (const item of scoredCandidates) {
      if (deepQueue.length >= 2) break;
      const itemConflictingDate = Boolean(
        normDate &&
          normalizeDateForDupCheck(item.doc.docDate || "") &&
          normDate !== normalizeDateForDupCheck(item.doc.docDate || "")
      );
      if (!itemConflictingDate && item.score >= 0.45) {
        pushDeep(item.doc);
      }
    }

    for (const suspect of deepQueue) {
      if (signal?.aborted) return null;
      onPhaseChange?.("🔬 সন্দেহজনক মূল ফাইল মিলিয়ে দেখা হচ্ছে...");
      const deepRes = await deepCompareDuplicateWithAI({
        fileBase64,
        fileName: fileName || "document.pdf",
        mimeType: mimeType || "",
        candidateDoc: suspect,
        newDocMeta: {
          title: cleanTitle,
          memoNo,
          docDate,
          authority
        },
        signal
      });

      if (deepRes.duplicateMatch?.isDuplicate) {
        return {
          ...deepRes.duplicateMatch,
          matchedPageNumber: deepRes.duplicateMatch.matchedPageNumber || suspect.matchedPageNumber,
          matchedTotalPages: deepRes.duplicateMatch.matchedTotalPages || suspect.matchedTotalPages,
          incomingPageNumber: deepRes.duplicateMatch.incomingPageNumber || suspect.incomingPageNumber
        };
      }
    }
  }

  return null;
}

export interface VaultAuditDocInput extends ExistingDocCheckItem {
  id: string;
  category?: string;
}

export interface SuspiciousVaultPair {
  docA: VaultAuditDocInput;
  docB: VaultAuditDocInput;
  priority: number;
  suspectReason: string;
}

export interface VaultDuplicatePairAuditResult {
  success: boolean;
  checked: boolean;
  apiKeyMissing?: boolean;
  isClearAndLegible: boolean;
  isCertainExactDuplicate: boolean;
  confidence: "certain" | "uncertain";
  reason: string;
  error?: string;
}

export const extractCleanArchiveIdClient = (raw?: string): string => {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  const match = trimmed.match(/archive\.org\/(?:details|embed|download|stream)\/([^/?#]+)/i);
  const candidate = match && match[1] ? match[1].trim() : trimmed;
  return candidate.replace(/[^a-zA-Z0-9._-]/g, "_").toLowerCase();
};

/**
 * Fast client-side candidate clustering across ALL documents in the vault
 * (normalized Bengali/English digits, memo matching, Archive.org ID matching,
 * and Bengali-inflection stem-aware title similarity).
 * Results are strictly suspects only—final certainty requires server-side Gemini Vision verification.
 */
export function findSuspiciousVaultDuplicatePairs(docs: VaultAuditDocInput[]): SuspiciousVaultPair[] {
  if (!Array.isArray(docs) || docs.length < 2) return [];

  const prepped = docs
    .filter((d) => d && d.id)
    .map((doc) => {
      const title = String(doc.title || "").trim();
      const { cleaned, tokens, years } = extractTitleTokensAndYears(title);
      return {
        doc,
        title,
        partTag: extractPartTagFromTitle(title),
        archiveId: extractCleanArchiveIdClient(doc.archiveId || doc.archiveUrl || doc.downloadUrl || ""),
        fileHash: String(doc.fileHash || "").trim().toLowerCase(),
        visualHash: String(doc.visualHash || "").trim().toLowerCase(),
        memo: normalizeMemoForDupCheck(doc.memoNo || ""),
        canonicalMemoDigits: String(
          doc.canonicalMemoDigits || extractCanonicalMemoDigits(doc.memoNo || "")
        ).trim(),
        contentSignature: String(doc.contentSignature || "").trim(),
        date: normalizeDateForDupCheck(doc.docDate || ""),
        category: String(doc.category || "").trim(),
        cleaned,
        tokens,
        tokenSet: new Set(tokens),
        years
      };
    });

  const suspects: SuspiciousVaultPair[] = [];

  for (let i = 0; i < prepped.length; i++) {
    const a = prepped[i];
    for (let j = i + 1; j < prepped.length; j++) {
      const b = prepped[j];

      if (a.partTag && b.partTag && a.partTag !== b.partTag) continue;

      const sameArchive = Boolean(a.archiveId && b.archiveId && a.archiveId === b.archiveId);
      const sameFileHash = Boolean(a.fileHash && b.fileHash && a.fileHash === b.fileHash);
      const sameMemo = Boolean(a.memo && b.memo && a.memo.length >= 5 && a.memo === b.memo);
      const conflictingMemo = Boolean(
        a.memo && b.memo && a.memo.length >= 6 && b.memo.length >= 6 && a.memo !== b.memo
      );
      const conflictingDate = Boolean(a.date && b.date && a.date !== b.date);

      if (sameArchive) {
        suspects.push({
          docA: a.doc,
          docB: b.doc,
          priority: 100,
          suspectReason: "একই Archive.org ফাইল"
        });
        continue;
      }

      if (sameFileHash) {
        suspects.push({
          docA: a.doc,
          docB: b.doc,
          priority: 99,
          suspectReason: "একই ফাইল কনটেন্ট (SHA-256 হুবহু মিল)"
        });
        continue;
      }

      if (a.visualHash && b.visualHash) {
        const visualSim = computeVisualSimilarity(a.visualHash, b.visualHash);
        if (visualSim >= 0.90) {
          const pct = Math.round(visualSim * 100);
          suspects.push({
            docA: a.doc,
            docB: b.doc,
            priority: Math.min(98, Math.round(91 + visualSim * 7)),
            suspectReason: `ভিজ্যুয়াল পেজ/ছবির মিল ${pct}%`
          });
          continue;
        }
      }

      if (sameMemo && !conflictingDate) {
        suspects.push({
          docA: a.doc,
          docB: b.doc,
          priority: 95,
          suspectReason: "একই স্মারক নম্বর"
        });
        continue;
      }

      if (
        !conflictingDate &&
        a.canonicalMemoDigits &&
        a.canonicalMemoDigits.length >= 8 &&
        b.canonicalMemoDigits &&
        a.canonicalMemoDigits === b.canonicalMemoDigits
      ) {
        suspects.push({
          docA: a.doc,
          docB: b.doc,
          priority: 94,
          suspectReason: "স্মারক নম্বরের মূল সংখ্যা মিল"
        });
        continue;
      }

      if (conflictingMemo || conflictingDate) continue;

      let score = 0;
      if (a.cleaned && b.cleaned) {
        if (a.cleaned === b.cleaned) {
          score = 1;
        } else if (a.tokens.length > 0 && b.tokens.length > 0) {
          let intersect = 0;
          for (const tk of a.tokens) {
            if (b.tokenSet.has(tk)) intersect++;
          }
          if (intersect > 0) {
            const minLen = Math.min(a.tokens.length, b.tokens.length);
            const unionLen = new Set([...a.tokens, ...b.tokens]).size;
            score = (intersect / minLen) * 0.6 + (intersect / unionLen) * 0.4;
            if (a.years.length > 0 && b.years.length > 0) {
              const sameYear = a.years.some((y) => b.years.includes(y));
              if (!sameYear) score *= 0.65;
            }
          }
        }
      }

      if (score >= 0.56) {
        suspects.push({
          docA: a.doc,
          docB: b.doc,
          priority: Math.round(score * 90),
          suspectReason: "শিরোনাম ও বিষয়বস্তুতে উচ্চ সাদৃশ্য"
        });
        continue;
      }

      if (a.contentSignature && b.contentSignature) {
        const sigMatch = computeSignatureOverlap(a.contentSignature, b.contentSignature);
        if (sigMatch.sharedCount >= 4 && sigMatch.score >= 0.72) {
          suspects.push({
            docA: a.doc,
            docB: b.doc,
            priority: 86,
            suspectReason: "নথির মূল কীওয়ার্ড ও সিগনেচার মিল"
          });
          continue;
        }
      }

      if (a.date && b.date && a.date === b.date && a.category && a.category === b.category && score >= 0.30) {
        suspects.push({
          docA: a.doc,
          docB: b.doc,
          priority: 55,
          suspectReason: "একই তারিখ, ক্যাটাগরি ও আংশিক শিরোনাম মিল"
        });
      }
    }
  }

  suspects.sort((x, y) => y.priority - x.priority);
  return suspects;
}

/**
 * Step 2 Server-side Gemini Vision Audit of an existing vault pair.
 * Confirms ONLY when BOTH documents are legible AND AI is 100% certain they are identical.
 */
export async function auditVaultDuplicatePairWithAI(params: {
  docA: VaultAuditDocInput;
  docB: VaultAuditDocInput;
  signal?: AbortSignal;
}): Promise<VaultDuplicatePairAuditResult> {
  const { docA, docB, signal } = params;
  try {
    const res = await fetchWithTimeout("/api/agent/analyze-document", {
      method: "POST",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        mode: "audit_vault_pair",
        docA: {
          id: docA.id,
          title: docA.title,
          memoNo: docA.memoNo,
          docDate: docA.docDate,
          archiveId: docA.archiveId,
          archiveUrl: docA.archiveUrl,
          downloadUrl: docA.downloadUrl,
          originalFileName: docA.originalFileName
        },
        docB: {
          id: docB.id,
          title: docB.title,
          memoNo: docB.memoNo,
          docDate: docB.docDate,
          archiveId: docB.archiveId,
          archiveUrl: docB.archiveUrl,
          downloadUrl: docB.downloadUrl,
          originalFileName: docB.originalFileName
        }
      }),
      timeoutMs: 26000,
      signal
    });

    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const data = await res.json();
      return {
        success: Boolean(data.success),
        checked: Boolean(data.checked),
        apiKeyMissing: Boolean(data.apiKeyMissing),
        isClearAndLegible: Boolean(data.isClearAndLegible),
        isCertainExactDuplicate: Boolean(data.isCertainExactDuplicate),
        confidence: data.confidence === "certain" ? "certain" : "uncertain",
        reason: String(data.reason || data.error || ""),
        error: data.error
      };
    }

    return {
      success: false,
      checked: false,
      isClearAndLegible: false,
      isCertainExactDuplicate: false,
      confidence: "uncertain",
      reason: `HTTP ${res.status}`
    };
  } catch (err: any) {
    return {
      success: false,
      checked: false,
      isClearAndLegible: false,
      isCertainExactDuplicate: false,
      confidence: "uncertain",
      reason: err?.message || "সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।"
    };
  }
}





