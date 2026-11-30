import fs from "fs";
import path from "path";
import crypto from "crypto";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import {
  verifySupabaseUser,
  requireAdminAuth,
  checkRateLimit,
  CORS_ALLOW_HEADERS,
  getBearerToken,
  getSupabaseServerConfig,
  readEnvFileKey
} from "./_security.js";
import {
  OFFICIAL_FEED_SOURCES,
  OfficialFilterKey,
  OfficialSourceGroup,
  VALID_OFFICIAL_FILTER_KEYS,
  INSTITUTION_BY_KEY,
  MINISTRY_BY_KEY,
  expandMinistryOrInstitutionKeys,
  inferFilterKeyFromHostname,
  filterKeyToSiteExpr,
  validateOfficialGovUrl,
  safeOfficialFetch
} from "./_officialSources.js";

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
  docLanguage?: "bn" | "en" | "unknown";
  tags?: string;
  collectedAt: string;
  uploadedByRole: "ai_collector";
  status: "inbox";
}

interface RawCandidate {
  sourcePdfUrl: string;
  sourcePageUrl: string;
  sourceDomain: string;
  sourceGroup: OfficialSourceGroup;
  sourceKey?: OfficialFilterKey;
  rawTitle: string;
  authority: string;
  defaultCategory: string;
  rawDateHint: string;
  rawMemoHint: string;
  pdfLang: "bn" | "en" | "unknown";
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
  location: "vault" | "pending" | "inbox";
}

export interface AlreadyKnownMatchItem {
  scannedTitle: string;
  scannedPdfUrl: string;
  scannedPageUrl?: string;
  scannedDomain: string;
  scannedAuthority: string;
  scannedDateHint?: string;
  scannedMemoHint?: string;
  matchReason: "url" | "title";
  matchedDoc: MatchedExistingRef;
}

const LOCAL_INBOX_FILE = path.join(process.cwd(), "agent_inbox_items.json");
const LOCAL_SEEN_FILE = path.join(process.cwd(), "agent_seen_urls.json");
const SEEN_LEDGER_DOC_ID = "system_metadata_agent_seen_urls";
const MAX_SEEN_LEDGER_ENTRIES = 2500;

interface SeenLedgerEntry {
  urlKey: string;
  memoKey?: string;
  titleKey?: string;
  docDate?: string;
  status: "inbox" | "dismissed" | "approved";
  seenAt: string;
}

const getDhakaDateYmd = (offsetDays = 0): string => {
  const now = new Date();
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Dhaka",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(now);
    const y = Number(parts.find((p) => p.type === "year")?.value || now.getUTCFullYear());
    const m = Number(parts.find((p) => p.type === "month")?.value || now.getUTCMonth() + 1);
    const d = Number(parts.find((p) => p.type === "day")?.value || now.getUTCDate());
    return new Date(Date.UTC(y, m - 1, d + offsetDays)).toISOString().slice(0, 10);
  } catch {
    const shifted = new Date(now.getTime() + 6 * 60 * 60 * 1000 + offsetDays * 86400000);
    return shifted.toISOString().slice(0, 10);
  }
};

const formatYmdToDmy = (ymd: string): string => {
  const m = (ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : ymd;
};

const convertBnDigitsToEn = (s: string): string =>
  (s || "").replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));

const normalizeMemoKey = (raw?: string | null): string =>
  convertBnDigitsToEn(String(raw || ""))
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff]/g, "")
    .trim();

const normalizeTitleKey = (raw?: string | null): string =>
  convertBnDigitsToEn(String(raw || ""))
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const TITLE_STOP_WORDS = new Set([
  "সংক্রান্ত", "বিষয়", "বিষয়ে", "প্রসঙ্গে", "এর", "ও", "এবং", "হতে", "থেকে",
  "জন্য", "প্রজ্ঞাপন", "সার্কুলার", "পরিপত্র", "অফিস", "আদেশ", "গেজেট", "বিজ্ঞপ্তি",
  "letter", "circular", "notice", "bangladesh", "bank", "regarding", "the", "of", "and", "for", "on", "to"
]);

const computeFuzzyTitleOverlap = (titleA: string, titleB: string): number => {
  const prep = (t: string) => {
    const cleaned = convertBnDigitsToEn(t || "")
      .replace(/[^\u0980-\u09ffa-zA-Z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    const tokens = Array.from(
      new Set(cleaned.split(/\s+/).filter((w) => w.length > 2 && !TITLE_STOP_WORDS.has(w)))
    );
    return { cleaned, tokens };
  };
  const a = prep(titleA);
  const b = prep(titleB);
  if (!a.cleaned || !b.cleaned) return 0;
  if (a.cleaned === b.cleaned) return 1;
  if (a.tokens.length < 3 || b.tokens.length < 3) return 0;
  const setB = new Set(b.tokens);
  let intersect = 0;
  for (const tk of a.tokens) {
    if (setB.has(tk)) intersect++;
  }
  if (intersect < 3) return 0;
  const minLen = Math.min(a.tokens.length, b.tokens.length);
  const unionLen = new Set([...a.tokens, ...b.tokens]).size;
  return (intersect / minLen) * 0.6 + (intersect / unionLen) * 0.4;
};

const safeTimingEqual = (a: string, b: string): boolean => {
  if (!a || !b) return false;
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
};

const isAuthorizedCollectorRequest = async (
  req: any
): Promise<{ authorized: boolean; mode: "cron" | "admin"; bearerToken?: string }> => {
  const token = getBearerToken(req);
  const cronSecret = (
    process.env.AGENT_COLLECTOR_SECRET ||
    process.env.CRON_SECRET ||
    readEnvFileKey(["AGENT_COLLECTOR_SECRET", "CRON_SECRET"])
  ).trim();

  if (cronSecret && token && safeTimingEqual(token, cronSecret)) {
    return { authorized: true, mode: "cron" };
  }

  const auth = await verifySupabaseUser(req);
  if (auth.ok && auth.isAdmin) {
    return { authorized: true, mode: "admin", bearerToken: token };
  }

  return { authorized: false, mode: "admin" };
};

const getSupabaseWriteClient = (bearerToken?: string): SupabaseClient | null => {
  const { url, anonKey } = getSupabaseServerConfig();
  const serviceRoleKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    readEnvFileKey(["SUPABASE_SERVICE_ROLE_KEY"])
  ).trim();

  if (!url || !url.startsWith("http")) return null;
  const keyToUse = serviceRoleKey || anonKey;
  if (!keyToUse) return null;

  return createClient(url, keyToUse, {
    auth: { persistSession: false, autoRefreshToken: false },
    global:
      !serviceRoleKey && bearerToken
        ? { headers: { Authorization: `Bearer ${bearerToken}` } }
        : undefined
  });
};

const readLocalInbox = (): OfficialInboxItem[] => {
  try {
    if (!fs.existsSync(LOCAL_INBOX_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(LOCAL_INBOX_FILE, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeLocalInbox = (items: OfficialInboxItem[]) => {
  try {
    fs.writeFileSync(LOCAL_INBOX_FILE, JSON.stringify(items.slice(0, 200), null, 2), "utf-8");
  } catch {
    // ignore read-only FS on serverless
  }
};

const readLocalSeenLedger = (): SeenLedgerEntry[] => {
  try {
    if (!fs.existsSync(LOCAL_SEEN_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(LOCAL_SEEN_FILE, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeLocalSeenLedger = (entries: SeenLedgerEntry[]) => {
  try {
    fs.writeFileSync(
      LOCAL_SEEN_FILE,
      JSON.stringify(entries.slice(-MAX_SEEN_LEDGER_ENTRIES), null, 2),
      "utf-8"
    );
  } catch {
    // ignore read-only FS on serverless
  }
};

const normalizeUrlKey = (urlStr: string): string => {
  try {
    const u = new URL(urlStr.trim());
    return `${u.hostname.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${u.search}`;
  } catch {
    return urlStr.trim().toLowerCase();
  }
};

const decodeHtmlEntities = (text: string): string =>
  text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec) || 32));

const stripHtml = (html: string): string =>
  decodeHtmlEntities(html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1, january: 1, "জানুয়ারি": 1, "জানুয়ারী": 1, "জানুয়ারি": 1, "জানু": 1,
  feb: 2, february: 2, "ফেব্রুয়ারি": 2, "ফেব্রুয়ারী": 2, "ফেব্রুয়ারি": 2, "ফেব": 2,
  mar: 3, march: 3, "মার্চ": 3,
  apr: 4, april: 4, "এপ্রিল": 4,
  may: 5, "মে": 5,
  jun: 6, june: 6, "জুন": 6,
  jul: 7, july: 7, "জুলাই": 7,
  aug: 8, august: 8, "আগস্ট": 8, "আগষ্ট": 8,
  sep: 9, sept: 9, september: 9, "সেপ্টেম্বর": 9,
  oct: 10, october: 10, "অক্টোবর": 10,
  nov: 11, november: 11, "নভেম্বর": 11,
  dec: 12, december: 12, "ডিসেম্বর": 12
};

const formatValidatedYmd = (y: number, m: number, d: number): string => {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return "";
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return "";
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

const extractIsoDateHint = (text: string): string => {
  if (!text) return "";
  const normalized = convertBnDigitsToEn(text)
    .replace(/[,।]+/g, " ")
    .replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/gi, "$1")
    .replace(/\s+/g, " ")
    .trim();

  const iso = normalized.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) {
    const out = formatValidatedYmd(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    if (out) return out;
  }

  const dmy = normalized.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/);
  if (dmy) {
    const out = formatValidatedYmd(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));
    if (out) return out;
  }

  // e.g. "25 Nov 2026", "25-Nov-2026", "২৫ নভেম্বর ২০২৬"
  const dmYWord = normalized.match(/(\d{1,2})[\s-]+([^\s\d-]+)[\s-]+(20\d{2})\b/i);
  if (dmYWord) {
    const m = MONTH_NAME_MAP[dmYWord[2].toLowerCase()];
    if (m) {
      const out = formatValidatedYmd(Number(dmYWord[3]), m, Number(dmYWord[1]));
      if (out) return out;
    }
  }

  // e.g. "Nov 25, 2026", "November 25 2026"
  const mDYWord = normalized.match(/([^\s\d-]+)[\s-]+(\d{1,2})[\s-]+(20\d{2})\b/i);
  if (mDYWord) {
    const m = MONTH_NAME_MAP[mDYWord[1].toLowerCase()];
    if (m) {
      const out = formatValidatedYmd(Number(mDYWord[3]), m, Number(mDYWord[2]));
      if (out) return out;
    }
  }

  return "";
};

const hasBanglaScript = (text: string): boolean => /[\u0980-\u09FF]/.test(text || "");

const cleanScrapedTitle = (raw: string): string => {
  return (raw || "")
    .replace(/\b(?:Not\s+Available\s+(?:Bangla|English)|(?:Bangla|English)\s+Not\s+Available|Click\s+Here|View\s+PDF|Download\s+PDF|Download)\b/gi, " ")
    .replace(/\(?\s*(?:বাংলা\s*পাওয়া\s*যায়নি|ইংরেজি\s*পাওয়া\s*যায়নি|ডাউনলোড\s*করুন|ডাউনলোড|দেখুন)\s*\)?/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—:|/]+|[\s\-–—:|/]+$/g, "")
    .trim();
};

const isNoiseOrIrrelevantCandidate = (rawTitle: string, url: string): boolean => {
  const combined = `${rawTitle} ${url}`.toLowerCase();
  const junkPatterns = [
    /\bmoody'?s?\b/i,
    /\bba[1-3]\b/i,
    /\bbaa[1-3]\b/i,
    /\bfitch\b/i,
    /\bs\s*&\s*p\b/i,
    /\bcredit[\s_-]?rating\b/i,
    /\bholiday[\s_-]?list\b/i,
    /\bcontact[\s_-]?list\b/i,
    /\buser[\s_-]?manual\b/i,
    /\bbrochure\b/i,
    /\bleaflet\b/i,
    /\bsitemap\b/i,
    /\brecruitment\b/i,
    /\badmit[\s_-]?card\b/i,
    /\bviva[\s_-]?voce\b/i,
    /\bwritten[\s_-]?test\b/i,
    /\binterview[\s_-]?schedule\b/i,
    /\bex[\s_-]?bangladesh[\s_-]?leave\b/i,
    /\b(?:e-?tender|tender[\s_-]?notice|auction[\s_-]?notice)\b/i,
    /নিয়োগ\s*বিজ্ঞপ্তি|নিয়োগ\s*বিজ্ঞপ্তি|প্রবেশপত্র|পরীক্ষার\s*ফলাফল|লিখিত\s*পরীক্ষা|মৌখিক\s*পরীক্ষা|উত্তীর্ণ\s*প্রার্থী|বহিঃবাংলাদেশ\s*ছুটি|নিলাম\s*বিজ্ঞপ্তি|দরপত্র\s*বিজ্ঞপ্তি/i
  ];
  const circularKeywords = /(?:circular|gazette|notice|order|sro|policy|guideline|monetary|regulation|prudential|bfiu|সার্কুলার|প্রজ্ঞাপন|গেজেট|আদেশ|বিজ্ঞপ্তি|নীতিমালা|পরিপত্র|মুদ্রানীতি|নির্দেশিকা)/i;
  if (junkPatterns.some((re) => re.test(combined)) && !circularKeywords.test(combined)) {
    return true;
  }

  const cleaned = cleanScrapedTitle(rawTitle);
  if (cleaned.length < 6 && !hasBanglaScript(cleaned)) {
    return true;
  }
  return false;
};

const detectAnchorPdfLang = (
  anchorText: string,
  pdfUrl: string,
  rowText: string,
  sourcePageLang: "bn" | "en" | "mixed"
): "bn" | "en" | "unknown" => {
  const aLow = (anchorText || "").trim().toLowerCase();
  const uLow = (pdfUrl || "").toLowerCase();
  const rLow = (rowText || "").toLowerCase();

  // Explicit Bangla markers on anchor or URL
  if (
    /^(?:বাংলা|bangla|bn)$/i.test(aLow) ||
    /\b(?:bangla|bn)\b|বাংলা/i.test(aLow) ||
    /(?:^|[/_-])(?:bn|b|bangla|ban)\.pdf(?:$|\?)/i.test(uLow) ||
    /\/(?:bn|bangla)\//i.test(uLow)
  ) {
    return "bn";
  }

  // Explicit English markers on anchor or URL
  if (
    /^(?:english|eng|en|ইংরেজি)$/i.test(aLow) ||
    /\b(?:english|eng)\b|ইংরেজি/i.test(aLow) ||
    /(?:^|[/_-])(?:en|e|eng|english)\.pdf(?:$|\?)/i.test(uLow) ||
    /\/(?:en|eng|english)\//i.test(uLow)
  ) {
    return "en";
  }

  // Bangladesh Bank circular tables mark unavailable pair text in row
  if (/not\s+available\s+bangla|বাংলা\s*পাওয়া\s*যায়নি/i.test(rLow)) {
    return "en";
  }
  if (/english\s+not\s+available|ইংরেজি\s*পাওয়া\s*যায়নি/i.test(rLow)) {
    return "bn";
  }

  // Portal-level inference (BD ministry/BJMC/BG Press Bangla pages host Bangla PDFs with ASCII filenames)
  if (hasBanglaScript(anchorText) || hasBanglaScript(rowText)) {
    return "bn";
  }
  if (sourcePageLang === "bn") {
    return "bn";
  }
  if (/\/en\/|\/eng(?:$|[/?])/i.test(uLow)) {
    return "en";
  }
  return "unknown";
};

const isGenericAnchorLabel = (text: string): boolean => {
  const t = (text || "").trim().toLowerCase();
  return (
    !t ||
    /^(?:download|pdf|view|view\s*pdf|click\s*here|bangla|english|bn|en|eng|বাংলা|ইংরেজি|ডাউনলোড|দেখুন|ফাইল)$/i.test(
      t
    )
  );
};

const extractPdfLinksFromHtml = (
  html: string,
  pageUrl: string,
  sourceMeta: {
    authority: string;
    defaultCategory: string;
    group: OfficialSourceGroup;
    filterKey?: OfficialFilterKey;
    language: "bn" | "en" | "mixed";
  }
): RawCandidate[] => {
  const results: RawCandidate[] = [];
  const seen = new Set<string>();

  const buildCandidateFromAnchor = (
    hrefRaw: string,
    anchorInner: string,
    rowContext: string
  ): RawCandidate | null => {
    const cleanHref = decodeHtmlEntities((hrefRaw || "").trim());
    if (!cleanHref || cleanHref.startsWith("#") || cleanHref.startsWith("javascript:")) return null;

    let absUrl = "";
    try {
      absUrl = new URL(cleanHref, pageUrl).toString();
    } catch {
      return null;
    }

    const isLikelyPdf =
      /\.pdf(?:$|[?#])/i.test(absUrl) ||
      /\/(?:files|circulars|gazettes|notices|download)\/[^"']+\.pdf/i.test(absUrl);
    if (!isLikelyPdf) return null;

    const urlCheck = validateOfficialGovUrl(absUrl);
    if (!urlCheck.ok || !urlCheck.normalizedUrl || !urlCheck.hostname || !urlCheck.group) return null;

    const anchorText = cleanScrapedTitle(stripHtml(anchorInner));
    const contextText = cleanScrapedTitle(
      stripHtml(rowContext).replace(/\b(?:Bangla|English|Download|PDF|View|বাংলা|ইংরেজি|ডাউনলোড|দেখুন)\b/gi, " ")
    );

    const titleCandidate = !isGenericAnchorLabel(anchorText)
      ? contextText && contextText.length > anchorText.length + 6 && contextText.length <= 360
        ? contextText
        : anchorText
      : contextText;

    const fallbackName = decodeURIComponent(urlCheck.normalizedUrl.split("/").pop() || "সার্কুলার.pdf")
      .replace(/\.pdf$/i, "")
      .replace(/[_-]+/g, " ")
      .trim();

    const finalRawTitle = (titleCandidate || fallbackName).slice(0, 340);
    if (isNoiseOrIrrelevantCandidate(finalRawTitle, urlCheck.normalizedUrl)) {
      return null;
    }

    const pdfLang = detectAnchorPdfLang(
      stripHtml(anchorInner),
      urlCheck.normalizedUrl,
      stripHtml(rowContext),
      sourceMeta.language
    );

    return {
      sourcePdfUrl: urlCheck.normalizedUrl,
      sourcePageUrl: pageUrl,
      sourceDomain: urlCheck.hostname,
      sourceGroup: urlCheck.group || sourceMeta.group,
      sourceKey: sourceMeta.filterKey,
      rawTitle: finalRawTitle,
      authority: sourceMeta.authority,
      defaultCategory: sourceMeta.defaultCategory,
      rawDateHint: extractIsoDateHint(contextText) || extractIsoDateHint(urlCheck.normalizedUrl),
      rawMemoHint: "",
      pdfLang
    };
  };

  // First try matching table rows <tr>...</tr> so bilingual pairs (Bangla + English PDF in same row) collapse to Bangla-only
  const trMatches = html.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
  for (const row of trMatches) {
    const rowAnchors = Array.from(row.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi));
    if (rowAnchors.length === 0) continue;

    const rowCandidates: RawCandidate[] = [];
    for (const m of rowAnchors) {
      const cand = buildCandidateFromAnchor(m[1], m[2], row);
      if (cand) rowCandidates.push(cand);
    }
    if (rowCandidates.length === 0) continue;

    // If a row contains a Bangla PDF alongside an English PDF, pick ONLY the Bangla PDF(s)
    const banglaInRow = rowCandidates.filter((c) => c.pdfLang === "bn");
    const chosen = banglaInRow.length > 0 ? banglaInRow : rowCandidates;

    for (const cand of chosen) {
      const key = normalizeUrlKey(cand.sourcePdfUrl);
      if (seen.has(key)) continue;
      seen.add(key);
      results.push(cand);
      if (results.length >= 80) break;
    }
    if (results.length >= 80) break;
  }

  // Fallback ONLY if table extraction yielded very few results (list/card portals without <tr>)
  if (results.length < 3) {
    const strippedMainHtml = html
      .replace(/<(?:nav|footer|aside)\b[\s\S]*?<\/(?:nav|footer|aside)>/gi, " ");
    const allAnchors = Array.from(
      strippedMainHtml.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)
    );
    for (const m of allAnchors) {
      const cand = buildCandidateFromAnchor(m[1], m[2], m[2]);
      if (!cand) continue;
      const key = normalizeUrlKey(cand.sourcePdfUrl);
      if (seen.has(key)) continue;
      seen.add(key);
      results.push(cand);
      if (results.length >= 80) break;
    }
  }

  return results.slice(0, 80);
};

const withTimeout = async <T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), Math.max(timeoutMs, 100));
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const verifyPdfReachable = async (pdfUrl: string): Promise<boolean> => {
  try {
    const getRes = await safeOfficialFetch(pdfUrl, {
      method: "GET",
      timeoutMs: 2800,
      maxRedirects: 1,
      headers: { Range: "bytes=0-1023" }
    });
    if (!getRes.response.ok && getRes.response.status !== 206) {
      await getRes.response.body?.cancel?.().catch(() => {});
      return false;
    }
    const gct = (getRes.response.headers.get("content-type") || "").toLowerCase();
    if (gct.includes("text/html")) {
      await getRes.response.body?.cancel?.().catch(() => {});
      return false;
    }
    if (gct.includes("pdf")) {
      await getRes.response.body?.cancel?.().catch(() => {});
      return true;
    }

    const reader = getRes.response.body?.getReader?.();
    if (reader) {
      const { value } = await reader.read();
      await reader.cancel().catch(() => {});
      if (value && value.length >= 4) {
        const headAscii = Buffer.from(value.slice(0, 8)).toString("ascii");
        if (headAscii.startsWith("%PDF-")) return true;
      }
    }
    return gct.includes("octet-stream") && /\.pdf(?:$|\?)/i.test(getRes.finalUrl);
  } catch {
    return false;
  }
};

const discoverViaGeminiSearch = async (
  ai: GoogleGenAI,
  sourceGroup: "all" | OfficialSourceGroup,
  sourceKeys: OfficialFilterKey[],
  languageMode: "bn_only" | "all",
  timeoutMs = 3500,
  dateScope?: { targetDate?: string; minDate?: string; maxDate?: string }
): Promise<RawCandidate[]> => {
  const siteFilter =
    sourceKeys.length > 0 && sourceKeys.length <= 20
      ? `(${sourceKeys.slice(0, 14).map(filterKeyToSiteExpr).join(" OR ")})`
      : sourceKeys.length > 20
      ? sourceKeys.includes("bangladesh_bank")
        ? "(site:gov.bd OR site:bb.org.bd)"
        : "site:gov.bd"
      : sourceGroup === "bangladesh_bank"
      ? "site:bb.org.bd"
      : sourceGroup === "bjmc"
      ? "site:bjmc.gov.bd"
      : sourceGroup === "ministry"
      ? "site:gov.bd"
      : "(site:gov.bd OR site:bb.org.bd OR site:bjmc.gov.bd)";

  const targetedLabels = sourceKeys
    .map((k) => INSTITUTION_BY_KEY[k]?.label || MINISTRY_BY_KEY[k]?.label)
    .filter(Boolean)
    .slice(0, 5);

  const topicPrompt =
    sourceGroup === "bangladesh_bank" && sourceKeys.length <= 1
      ? "বাংলাদেশ ব্যাংকের (BRPD, DOS, FEPD, DFIM, PSD, SMESPD, ACD, DMD, SDAD, BFIU) অডিট-উপযোগী সকল বাংলা ও ইংরেজি সার্কুলার, সার্কুলার লেটার, প্রজ্ঞাপন, গেজেট, প্রুডেনশিয়াল গাইডলাইন, ইসলামী ব্যাংকিং, বৈদেশিক মুদ্রা, ট্রেজারি বিল-বন্ড ও মুদ্রানীতি নথির সরাসরি PDF লিংক (নিয়োগ, বদলি, টেন্ডার, সৌজন্য সাক্ষাৎ, ইভেন্ট ও ক্রেডিট রেটিং বাদে)"
      : sourceGroup === "bjmc" && sourceKeys.length <= 1
      ? "বিজেএমসি (BJMC)-এর বাংলা সার্কুলার, অফিস আদেশ বা বিজ্ঞপ্তির সরাসরি PDF লিংক"
      : targetedLabels.length > 0
      ? `${targetedLabels.join(", ")}-এর সরকারি সার্কুলার, পরিপত্র, প্রজ্ঞাপন, গেজেট বা অফিস আদেশের সরাসরি PDF লিংক`
      : "বাংলাদেশ সরকারের সকল মন্ত্রণালয়, বিভাগ, রাষ্ট্রায়ত্ত সরকারি ব্যাংক ও অধীনস্থ অধিদপ্তর-এর সার্কুলার, প্রজ্ঞাপন বা গেজেটের সরাসরি PDF লিংক";

  const dateInstruction = dateScope?.targetDate
    ? `Strictly focus on documents published on ${dateScope.targetDate} (${formatYmdToDmy(dateScope.targetDate)}).`
    : dateScope?.minDate && dateScope?.maxDate
    ? `Strictly focus on documents published between ${dateScope.minDate} and ${dateScope.maxDate} (especially ${dateScope.maxDate}).`
    : "Find the most recent official circulars.";

  const langHint =
    languageMode === "bn_only"
      ? "Prioritize Bengali (বাংলা) official circulars, gazettes, and government notices. Exclude credit rating reports or non-circular promotional PDFs."
      : "Prioritize Bengali (বাংলা) official circulars first; also include official English/bilingual circulars, SROs, and gazettes.";

  const searchModels: { model: string; thinkingLevel: ThinkingLevel }[] = [
    { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL },
    { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW }
  ];

  for (const cfg of searchModels) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: cfg.model,
          contents: `Find official Bangladesh government circulars, gazettes, and office orders (${topicPrompt}) using ${siteFilter} filetype:pdf. ${dateInstruction} ${langHint} Return exact PDF URLs and their titles.`,
          config: {
            tools: [{ googleSearch: {} }],
            thinkingConfig: { thinkingLevel: cfg.thinkingLevel }
          }
        }),
        timeoutMs,
        null as any
      );
      if (!response) continue;

      const out: RawCandidate[] = [];
      const seen = new Set<string>();
      const addCandidateUrl = (rawUrl: string, titleHint: string) => {
        const check = validateOfficialGovUrl(rawUrl);
        if (!check.ok || !check.normalizedUrl || !check.hostname || !check.group) return;
        const inferredKey = inferFilterKeyFromHostname(check.hostname);
        if (sourceKeys.length > 0 && sourceKeys.length <= 25) {
          if (!inferredKey || !sourceKeys.includes(inferredKey)) return;
        } else if (sourceGroup !== "all" && check.group !== sourceGroup) {
          return;
        }
        if (!/\.pdf(?:$|[?#])/i.test(check.normalizedUrl)) return;

        const cleanTitle = cleanScrapedTitle(titleHint || "");
        if (isNoiseOrIrrelevantCandidate(cleanTitle, check.normalizedUrl)) return;

        const key = normalizeUrlKey(check.normalizedUrl);
        if (seen.has(key)) return;
        seen.add(key);

        const pdfLang = detectAnchorPdfLang(cleanTitle, check.normalizedUrl, cleanTitle, "mixed");
        if (languageMode === "bn_only" && pdfLang === "en") return;

        const catalogAuthority = inferredKey ? INSTITUTION_BY_KEY[inferredKey]?.label : undefined;
        const fallbackAuthority =
          catalogAuthority ||
          (check.group === "bangladesh_bank"
            ? "বাংলাদেশ ব্যাংক"
            : check.group === "bjmc"
            ? "বাংলাদেশ পাটকল করপোরেশন (বিজেএমসি)"
            : check.hostname);

        out.push({
          sourcePdfUrl: check.normalizedUrl,
          sourcePageUrl: `https://${check.hostname}`,
          sourceDomain: check.hostname,
          sourceGroup: check.group,
          sourceKey: inferredKey || (sourceKeys.length === 1 ? sourceKeys[0] : undefined),
          rawTitle: (cleanTitle || check.normalizedUrl.split("/").pop() || "সরকারি সার্কুলার").slice(0, 320),
          authority: fallbackAuthority,
          defaultCategory: check.normalizedUrl.toLowerCase().includes("gazette") ? "গেজেট" : "সার্কুলার",
          rawDateHint: extractIsoDateHint(check.normalizedUrl) || "",
          rawMemoHint: "",
          pdfLang
        });
      };

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      for (const chunk of chunks) {
        const uri = chunk?.web?.uri;
        const title = chunk?.web?.title || "";
        if (uri) addCandidateUrl(uri, title);
      }

      const textUrls = (response.text || "").match(/https?:\/\/[^\s"'<>)\]]+\.pdf(?:\?[^\s"'<>)\]]*)?/gi) || [];
      for (const u of textUrls) {
        addCandidateUrl(u, "");
      }

      if (out.length > 0) {
        return out.slice(0, 15);
      }
    } catch {
      // try next model in fallback chain
    }
  }

  return [];
};

const enrichCandidatesWithGemini = async (
  ai: GoogleGenAI | null,
  candidates: RawCandidate[],
  budgetMs = 4500,
  dateScope?: { targetDate?: string; minDate?: string; maxDate?: string }
): Promise<OfficialInboxItem[]> => {
  const nowIso = new Date().toISOString();

  const fallbackBuild = (c: RawCandidate, idx: number): OfficialInboxItem => {
    const cleaned = cleanScrapedTitle(c.rawTitle) || `${c.authority} সার্কুলার`;
    return {
      id: `agent_inbox_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      title: cleaned.slice(0, 320),
      category: c.defaultCategory || "সার্কুলার",
      authority: c.authority,
      memoNo: c.rawMemoHint || "",
      docDate: c.rawDateHint || "",
      description: `${c.authority} (${c.sourceDomain}) থেকে এআই এজেন্ট কর্তৃক সংগৃহীত অফিসিয়াল ডকুমেন্ট। অনুমোদনের আগে মূল PDF যাচাই করুন।`,
      sourcePdfUrl: c.sourcePdfUrl,
      sourcePageUrl: c.sourcePageUrl,
      sourceDomain: c.sourceDomain,
      sourceGroup: c.sourceGroup,
      sourceKey: c.sourceKey,
      docLanguage: c.pdfLang,
      tags: `${c.defaultCategory || "সার্কুলার"}, ${c.authority}, ${c.sourceDomain}`,
      collectedAt: nowIso,
      uploadedByRole: "ai_collector",
      status: "inbox"
    };
  };

  if (!ai || candidates.length === 0 || budgetMs < 1400) {
    return candidates.map(fallbackBuild);
  }

  const compactInput = candidates.map((c, idx) => ({
    index: idx,
    domain: c.sourceDomain,
    authorityHint: c.authority,
    rawTitle: cleanScrapedTitle(c.rawTitle),
    url: c.sourcePdfUrl,
    dateHint: c.rawDateHint,
    pdfLangHint: c.pdfLang
  }));

  const enrichModels: { model: string; thinkingLevel: ThinkingLevel }[] = [
    { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL },
    { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW }
  ];

  const dateSystemNote = dateScope?.targetDate
    ? `৫) docDate অবশ্যই নথির প্রকৃত প্রকাশের তারিখ হতে হবে (YYYY-MM-DD ফরম্যাটে)। অনুমান করে অন্য কোনো বা আজকের তারিখ বসাবেন না; প্রকৃত তারিখ ${dateScope.targetDate} বা অজানা থাকলে dateHint বা "" রাখুন।`
    : "৫) docDate অবশ্যই নথির প্রকৃত প্রকাশ/জারির তারিখ (YYYY-MM-DD ফরম্যাটে) দিতে হবে; না জানলে dateHint ব্যবহার করুন অথবা খালি স্ট্রিং \"\" দিন—কখনো আজকের তারিখ বানিয়ে বসাবেন না।";

  const startAt = Date.now();
  for (const cfg of enrichModels) {
    const leftMs = budgetMs - (Date.now() - startAt);
    if (leftMs < 1300) break;
    try {
      const resp = await withTimeout(
        ai.models.generateContent({
          model: cfg.model,
          contents: `নিচের সরকারি নথির তালিকা থেকে প্রতিটি আইটেমের জন্য বিস্তারিত, তথ্যসমৃদ্ধ ও সম্পূর্ণ বাংলায় (বাংলাদেশী ব্যবহারকারীদের সার্চ-বান্ধব) মেটাডাটা তৈরি করুন:\n${JSON.stringify(compactInput)}`,
          config: {
            systemInstruction:
              "আপনি বাংলাদেশের সরকারি অডিট ডকুমেন্ট কিউরেটর। অধিকাংশ ব্যবহারকারী বাংলাদেশী এবং বাংলায় সার্চ করবেন, তাই আপনার নিয়মাবলি:\n" +
              "১) প্রতিটি নথির title অবশ্যই সম্পূর্ণ বাংলায় বিস্তারিত ও তথ্যসমৃদ্ধ শিরোনাম হতে হবে (১০–২৪ শব্দের মধ্যে)—কোনো অবস্থাতেই শিরোনাম পুরোটা ইংরেজিতে রাখা যাবে না। rawTitle ইংরেজিতে থাকলেও তার অর্থপূর্ণ পূর্ণাঙ্গ বাংলা অনুবাদ করে দপ্তর/বিভাগ, সার্কুলার/প্রজ্ঞাপন নম্বর, সময়কাল এবং মূল বিষয় লিখবেন (সার্চ সুবিধার্থে মূল কোড যেমন 'FEPD-1', 'BRPD-39' বা প্রয়োজনীয় ইংরেজি পরিভাষা বন্ধনীর ভেতরে রাখতে পারেন)।\n" +
              "২) tags ফিল্ডে কমা দিয়ে ৬–১০টি সার্চ-বান্ধব বাংলা ও ইংরেজি কীওয়ার্ড দেবেন (যেমন: 'বৈদেশিক মুদ্রা, বীমা কোম্পানি, FEPD, বাংলাদেশ ব্যাংক, ২০২৬, সার্কুলার')।\n" +
              "৩) 'Not Available Bangla', 'English Not Available', 'Download', 'PDF' জাতীয় অপ্রয়োজনীয় শব্দ কখনো title বা description-এ রাখবেন না।\n" +
              "৪) অডিট ও নীতিগত প্রাসঙ্গিকতা ফিল্টার: কেবল ব্যাংকিং, আর্থিক, রাজস্ব, সরকারি অডিট, বৈদেশিক মুদ্রা, ঋণ/প্রভিশনিং, ইসলামী ব্যাংকিং, ট্রেজারি, আইটি/কোর ব্যাংকিং ডাউনটাইম নির্দেশনা, এএমএল/বিএফআইইউ, মুদ্রানীতি, প্রজ্ঞাপন, গেজেট, নীতিমালা বা অডিট-উপযোগী সার্কুলার/সার্কুলার লেটার হলে isRelevantCircular: true দেবেন। কিন্তু নিয়োগ বিজ্ঞপ্তি, পরীক্ষার ফলাফল, প্রবেশপত্র, ব্যক্তিগত বদলি/পদায়ন/ছুটি/বিদেশ ভ্রমণ আদেশ, সাধারণ অফিস সামগ্রী টেন্ডার/নিলাম, সৌজন্য সাক্ষাৎ/সভা-সেমিনার/কর্মশালা প্রেস রিলিজ, ছুটির তালিকা বা ক্রেডিট রেটিং রিপোর্ট (যেমন Ba3/Moody's/Fitch) হলে isRelevantCircular অবশ্যই false দেবেন।\n" +
              dateSystemNote,
            thinkingConfig: { thinkingLevel: cfg.thinkingLevel },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  index: { type: Type.INTEGER },
                  isRelevantCircular: {
                    type: Type.BOOLEAN,
                    description: "সরকারি অডিট-প্রাসঙ্গিক সার্কুলার/গেজেট/অফিস আদেশ/নীতিমালা হলে true, নাহলে false"
                  },
                  title: {
                    type: Type.STRING,
                    description: "বিস্তারিত, তথ্যসমৃদ্ধ ও সার্চ-বান্ধব বাংলা শিরোনাম (দপ্তর, সার্কুলার নং, অর্থবছর/তারিখ ও মূল বিষয়ের পূর্ণ বিবরণসহ)"
                  },
                  category: { type: Type.STRING, description: "সার্কুলার অথবা গেজেট অথবা আদেশ অথবা নীতিমালা" },
                  authority: { type: Type.STRING, description: "সংশ্লিষ্ট মন্ত্রণালয়/বিভাগ/বাংলাদেশ ব্যাংক/বিজেএমসি বাংলায়" },
                  memoNo: { type: Type.STRING, description: "স্মারক বা সার্কুলার নম্বর যদি বোঝা যায়, নাহলে খালি" },
                  docDate: { type: Type.STRING, description: "YYYY-MM-DD ফরম্যাটে প্রকৃত তারিখ যদি বোঝা যায়, নাহলে খালি" },
                  description: { type: Type.STRING, description: "২ বাক্যে বিস্তারিত প্রাঞ্জল বাংলা সারসংক্ষেপ" },
                  tags: {
                    type: Type.STRING,
                    description: "সার্চ করার জন্য কমা দিয়ে ৬-১০টি বাংলা ও ইংরেজি কীওয়ার্ড"
                  }
                },
                required: ["index", "isRelevantCircular", "title", "category", "authority", "tags"]
              }
            }
          }
        }),
        leftMs,
        null as any
      );
      if (!resp) continue;

      const parsed = JSON.parse((resp.text || "[]").trim());
      if (!Array.isArray(parsed)) continue;

      const byIndex = new Map<number, any>();
      parsed.forEach((row) => {
        if (row && typeof row.index === "number") {
          byIndex.set(row.index, row);
        }
      });

      const enrichedOut: OfficialInboxItem[] = [];
      candidates.forEach((c, idx) => {
        const base = fallbackBuild(c, idx);
        const enriched = byIndex.get(idx);
        if (!enriched) {
          enrichedOut.push(base);
          return;
        }
        if (enriched.isRelevantCircular === false) {
          return;
        }
        const validCategories = ["সার্কুলার", "গেজেট", "আদেশ", "নীতিমালা", "অন্যান্য"];
        const pickedCategory = validCategories.includes(enriched.category) ? enriched.category : base.category;
        const rawEnrichedDate =
          typeof enriched.docDate === "string" ? extractIsoDateHint(enriched.docDate.trim()) || enriched.docDate.trim() : "";
        const pickedDate =
          base.docDate && /^\d{4}-\d{2}-\d{2}$/.test(base.docDate)
            ? base.docDate
            : /^\d{4}-\d{2}-\d{2}$/.test(rawEnrichedDate)
            ? rawEnrichedDate
            : "";

        const cleanTitle = cleanScrapedTitle(enriched.title || "") || base.title;
        enrichedOut.push({
          ...base,
          title: cleanTitle.slice(0, 320),
          category: pickedCategory,
          authority: (enriched.authority || base.authority).trim().slice(0, 140),
          memoNo: (enriched.memoNo || base.memoNo || "").trim().slice(0, 100),
          docDate: pickedDate,
          description: (enriched.description || base.description).trim().slice(0, 450),
          tags: (enriched.tags || base.tags || pickedCategory).trim().slice(0, 260)
        });
      });

      return enrichedOut;
    } catch {
      // try next fallback model
    }
  }

  return candidates.map(fallbackBuild);
};

const readSeenLedgerFromStore = async (client: SupabaseClient | null): Promise<SeenLedgerEntry[]> => {
  const merged = new Map<string, SeenLedgerEntry>();
  for (const localEntry of readLocalSeenLedger()) {
    if (localEntry?.urlKey) merged.set(localEntry.urlKey, localEntry);
  }
  if (client) {
    try {
      const { data } = await client
        .from("settlement_entries")
        .select("content")
        .eq("id", SEEN_LEDGER_DOC_ID)
        .maybeSingle();
      if (data?.content) {
        const parsed = typeof data.content === "string" ? JSON.parse(data.content) : data.content;
        const list = Array.isArray(parsed?.entries) ? parsed.entries : Array.isArray(parsed) ? parsed : [];
        for (const entry of list) {
          if (entry?.urlKey) merged.set(entry.urlKey, entry);
        }
      }
    } catch {}
  }
  return Array.from(merged.values()).slice(-MAX_SEEN_LEDGER_ENTRIES);
};

const appendSeenLedgerEntries = async (
  client: SupabaseClient | null,
  newEntries: SeenLedgerEntry[]
) => {
  if (!Array.isArray(newEntries) || newEntries.length === 0) return;
  const existing = await readSeenLedgerFromStore(client);
  const map = new Map<string, SeenLedgerEntry>();
  for (const e of existing) {
    if (e?.urlKey) map.set(e.urlKey, e);
  }
  for (const e of newEntries) {
    if (!e?.urlKey) continue;
    const prev = map.get(e.urlKey);
    // Preserve 'dismissed' or 'approved' over 'inbox'
    if (prev && prev.status === "dismissed" && e.status === "inbox") continue;
    map.set(e.urlKey, {
      urlKey: e.urlKey,
      memoKey: e.memoKey || prev?.memoKey || undefined,
      titleKey: e.titleKey || prev?.titleKey || undefined,
      docDate: e.docDate || prev?.docDate || undefined,
      status: e.status,
      seenAt: e.seenAt || new Date().toISOString()
    });
  }
  const finalList = Array.from(map.values()).slice(-MAX_SEEN_LEDGER_ENTRIES);
  writeLocalSeenLedger(finalList);

  if (!client) return;
  try {
    const serialized = JSON.stringify({ entries: finalList, updatedAt: new Date().toISOString() });
    const { error: upErr } = await client
      .from("settlement_entries")
      .upsert({ id: SEEN_LEDGER_DOC_ID, content: serialized, created_at: new Date().toISOString() }, { onConflict: "id" });
    if (upErr) {
      await client
        .from("settlement_entries")
        .upsert({ id: SEEN_LEDGER_DOC_ID, content: serialized }, { onConflict: "id" });
    }
  } catch {}
};

const loadExistingKnowledge = async (client: SupabaseClient | null) => {
  const knownUrls = new Set<string>();
  const knownTitles = new Set<string>();
  const knownMemos = new Set<string>();
  const seenUrls = new Set<string>();
  const seenMemos = new Set<string>();
  const seenTitles = new Set<string>();
  const urlToMatch = new Map<string, MatchedExistingRef>();
  const titleToMatch = new Map<string, MatchedExistingRef>();
  const memoToMatch = new Map<string, MatchedExistingRef>();
  const knownTitleDocs: Array<{ title: string; docDate?: string; ref: MatchedExistingRef }> = [];
  const inboxItems: OfficialInboxItem[] = [...readLocalInbox()];

  const registerKnownRef = (
    ref: MatchedExistingRef,
    sourcePdfUrl?: string,
    title?: string,
    memoNo?: string
  ) => {
    const cleanUrl = sourcePdfUrl ? normalizeUrlKey(sourcePdfUrl) : "";
    const cleanTitle = normalizeTitleKey(title);
    const cleanMemo = normalizeMemoKey(memoNo);
    if (cleanUrl) {
      knownUrls.add(cleanUrl);
      if (!urlToMatch.has(cleanUrl)) {
        urlToMatch.set(cleanUrl, ref);
      }
    }
    if (cleanTitle) {
      knownTitles.add(cleanTitle);
      if (!titleToMatch.has(cleanTitle)) {
        titleToMatch.set(cleanTitle, ref);
      }
      if (knownTitleDocs.length < 1500) {
        knownTitleDocs.push({ title: cleanTitle, docDate: ref.docDate, ref });
      }
    }
    if (cleanMemo && cleanMemo.length >= 5) {
      knownMemos.add(cleanMemo);
      if (!memoToMatch.has(cleanMemo)) {
        memoToMatch.set(cleanMemo, ref);
      }
    }
  };

  const localSeen = readLocalSeenLedger();
  for (const s of localSeen) {
    if (s.urlKey) seenUrls.add(s.urlKey);
    if (s.memoKey && s.memoKey.length >= 5) seenMemos.add(s.memoKey);
    if (s.titleKey) seenTitles.add(s.titleKey);
  }

  if (!client) {
    inboxItems.forEach((it) => {
      registerKnownRef(
        {
          id: it.id,
          title: it.title || "সংগৃহীত নথি",
          memoNo: it.memoNo || "",
          docDate: it.docDate || "",
          category: it.category || "",
          authority: it.authority || "",
          sourcePdfUrl: it.sourcePdfUrl || "",
          location: "inbox"
        },
        it.sourcePdfUrl,
        it.title,
        it.memoNo
      );
    });
    return {
      knownUrls,
      knownTitles,
      knownMemos,
      seenUrls,
      seenMemos,
      seenTitles,
      urlToMatch,
      titleToMatch,
      memoToMatch,
      knownTitleDocs,
      inboxItems
    };
  }

  try {
    const [inboxRes, pendingRes, vaultRes, seenLedger] = await Promise.all([
      client.from("settlement_entries").select("id, content").like("id", "agent_inbox_%").limit(300),
      client.from("settlement_entries").select("id, content").like("id", "pending_doc_%").limit(500),
      client
        .from("settlement_entries")
        .select("id, content")
        .like("id", "doc_%")
        .order("created_at", { ascending: false })
        .limit(2500),
      readSeenLedgerFromStore(client)
    ]);

    for (const s of seenLedger) {
      if (s.urlKey) seenUrls.add(s.urlKey);
      if (s.memoKey && s.memoKey.length >= 5) seenMemos.add(s.memoKey);
      if (s.titleKey) seenTitles.add(s.titleKey);
    }

    const mergedInboxMap = new Map<string, OfficialInboxItem>();
    inboxItems.forEach((it) => mergedInboxMap.set(it.id, it));

    // Register Vault documents first so Vault matches take precedence
    (vaultRes.data || []).forEach((row: any) => {
      try {
        const parsed = typeof row.content === "string" ? JSON.parse(row.content) : row.content;
        if (!parsed) return;
        registerKnownRef(
          {
            id: String(parsed.id || row.id || ""),
            title: String(parsed.title || "ভল্ট ডকুমেন্ট"),
            memoNo: parsed.memoNo ? String(parsed.memoNo) : "",
            docDate: parsed.docDate ? String(parsed.docDate) : "",
            category: parsed.category ? String(parsed.category) : "",
            authority: parsed.authority ? String(parsed.authority) : "",
            archiveId: parsed.archiveId ? String(parsed.archiveId) : "",
            sourcePdfUrl: parsed.sourcePdfUrl ? String(parsed.sourcePdfUrl) : parsed.fileUrl ? String(parsed.fileUrl) : "",
            location: "vault"
          },
          parsed.sourcePdfUrl,
          parsed.title,
          parsed.memoNo
        );
      } catch {}
    });

    (pendingRes.data || []).forEach((row: any) => {
      try {
        const parsed = typeof row.content === "string" ? JSON.parse(row.content) : row.content;
        if (!parsed) return;
        registerKnownRef(
          {
            id: String(parsed.id || row.id || ""),
            title: String(parsed.title || "অপেক্ষমাণ নথি"),
            memoNo: parsed.memoNo ? String(parsed.memoNo) : "",
            docDate: parsed.docDate ? String(parsed.docDate) : "",
            category: parsed.category ? String(parsed.category) : "",
            authority: parsed.authority ? String(parsed.authority) : "",
            archiveId: parsed.archiveId ? String(parsed.archiveId) : "",
            sourcePdfUrl: parsed.sourcePdfUrl ? String(parsed.sourcePdfUrl) : parsed.fileUrl ? String(parsed.fileUrl) : "",
            location: "pending"
          },
          parsed.sourcePdfUrl,
          parsed.title,
          parsed.memoNo
        );
      } catch {}
    });

    (inboxRes.data || []).forEach((row: any) => {
      try {
        const parsed = typeof row.content === "string" ? JSON.parse(row.content) : row.content;
        if (parsed && parsed.id) {
          mergedInboxMap.set(parsed.id, parsed);
          registerKnownRef(
            {
              id: String(parsed.id),
              title: String(parsed.title || "ইনবক্স নথি"),
              memoNo: parsed.memoNo ? String(parsed.memoNo) : "",
              docDate: parsed.docDate ? String(parsed.docDate) : "",
              category: parsed.category ? String(parsed.category) : "",
              authority: parsed.authority ? String(parsed.authority) : "",
              sourcePdfUrl: parsed.sourcePdfUrl ? String(parsed.sourcePdfUrl) : "",
              location: "inbox"
            },
            parsed.sourcePdfUrl,
            parsed.title,
            parsed.memoNo
          );
        }
      } catch {}
    });

    inboxItems.forEach((it) => {
      registerKnownRef(
        {
          id: it.id,
          title: it.title || "ইনবক্স নথি",
          memoNo: it.memoNo || "",
          docDate: it.docDate || "",
          category: it.category || "",
          authority: it.authority || "",
          sourcePdfUrl: it.sourcePdfUrl || "",
          location: "inbox"
        },
        it.sourcePdfUrl,
        it.title,
        it.memoNo
      );
    });

    const sortedInbox = Array.from(mergedInboxMap.values()).sort(
      (a, b) => new Date(b.collectedAt).getTime() - new Date(a.collectedAt).getTime()
    );
    return {
      knownUrls,
      knownTitles,
      knownMemos,
      seenUrls,
      seenMemos,
      seenTitles,
      urlToMatch,
      titleToMatch,
      memoToMatch,
      knownTitleDocs,
      inboxItems: sortedInbox
    };
  } catch {
    return {
      knownUrls,
      knownTitles,
      knownMemos,
      seenUrls,
      seenMemos,
      seenTitles,
      urlToMatch,
      titleToMatch,
      memoToMatch,
      knownTitleDocs,
      inboxItems
    };
  }
};

const saveInboxItemsToStore = async (client: SupabaseClient | null, newItems: OfficialInboxItem[]) => {
  if (newItems.length === 0) return;

  const existingLocal = readLocalInbox();
  const map = new Map<string, OfficialInboxItem>();
  [...newItems, ...existingLocal].forEach((it) => map.set(it.id, it));
  writeLocalInbox(
    Array.from(map.values()).sort((a, b) => new Date(b.collectedAt).getTime() - new Date(a.collectedAt).getTime())
  );

  // Also record newly collected URLs into the permanent Seen Ledger
  await appendSeenLedgerEntries(
    client,
    newItems.map((item) => ({
      urlKey: normalizeUrlKey(item.sourcePdfUrl),
      memoKey: normalizeMemoKey(item.memoNo) || undefined,
      titleKey: normalizeTitleKey(item.title) || undefined,
      docDate: item.docDate || undefined,
      status: "inbox" as const,
      seenAt: item.collectedAt || new Date().toISOString()
    }))
  );

  if (!client) return;

  const rows = newItems.map((item) => ({
    id: item.id,
    content: JSON.stringify(item),
    created_at: item.collectedAt || new Date().toISOString()
  }));

  const { error: bulkErr } = await client
    .from("settlement_entries")
    .upsert(rows, { onConflict: "id" });

  if (bulkErr) {
    await client
      .from("settlement_entries")
      .upsert(rows.map((r) => ({ id: r.id, content: r.content })), { onConflict: "id" });
  }
};

export default async function handler(req: any, res: any) {
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", CORS_ALLOW_HEADERS);

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  // DELETE: Admin-only removal of an inbox candidate (with permanent Seen/Dismissed ledger recording)
  if (req.method === "DELETE") {
    if (!(await requireAdminAuth(req, res))) return;
    const id = String(req.query?.id || req.body?.id || "").trim();
    if (!id || !id.startsWith("agent_inbox_")) {
      return res.status(400).json({ success: false, error: "সঠিক ইনবক্স আইটেম আইডি পাওয়া যায়নি।" });
    }
    const client = getSupabaseWriteClient(getBearerToken(req));
    const seenStatus: "dismissed" | "approved" =
      String(req.query?.reason || req.body?.reason || "").trim() === "approved" ? "approved" : "dismissed";

    // Read item metadata BEFORE deleting so we permanently blacklist its URL/memo/title
    let itemSnapshot: Partial<OfficialInboxItem> | null =
      readLocalInbox().find((x) => x.id === id) || null;
    if (!itemSnapshot && client) {
      try {
        const { data: row } = await client
          .from("settlement_entries")
          .select("content")
          .eq("id", id)
          .maybeSingle();
        if (row?.content) {
          itemSnapshot = typeof row.content === "string" ? JSON.parse(row.content) : row.content;
        }
      } catch {}
    }

    const fallbackPdfUrl = String(req.query?.sourcePdfUrl || req.body?.sourcePdfUrl || itemSnapshot?.sourcePdfUrl || "").trim();
    const fallbackTitle = String(req.query?.title || req.body?.title || itemSnapshot?.title || "").trim();
    const fallbackMemo = String(req.query?.memoNo || req.body?.memoNo || itemSnapshot?.memoNo || "").trim();
    const fallbackDocDate = String(req.query?.docDate || req.body?.docDate || itemSnapshot?.docDate || "").trim();

    if (fallbackPdfUrl) {
      await appendSeenLedgerEntries(client, [
        {
          urlKey: normalizeUrlKey(fallbackPdfUrl),
          memoKey: normalizeMemoKey(fallbackMemo) || undefined,
          titleKey: normalizeTitleKey(fallbackTitle) || undefined,
          docDate: fallbackDocDate || undefined,
          status: seenStatus,
          seenAt: new Date().toISOString()
        }
      ]);
    }

    if (client) {
      await client.from("settlement_entries").delete().eq("id", id);
    }
    writeLocalInbox(readLocalInbox().filter((x) => x.id !== id));
    return res.status(200).json({ success: true, deletedId: id, recordedSeen: Boolean(fallbackPdfUrl) });
  }

  // GET: List inbox items (Admin) OR trigger scheduled scan when called with Cron secret
  if (req.method === "GET") {
    const action = String(req.query?.action || "list").trim().toLowerCase();
    const authCheck = await isAuthorizedCollectorRequest(req);
    if (!authCheck.authorized) {
      return res.status(401).json({
        success: false,
        error: "অনুমোদিত এডমিন বা সিক্রেট কী ছাড়া এই তালিকা দেখা যাবে না।"
      });
    }

    const client = getSupabaseWriteClient(authCheck.bearerToken);

    if (action === "list" && authCheck.mode === "admin") {
      const { inboxItems } = await loadExistingKnowledge(client);
      return res.status(200).json({ success: true, items: inboxItems });
    }
  }

  if (req.method !== "POST" && req.method !== "GET") {
    return res.status(405).json({ success: false, error: "Method Not Allowed" });
  }

  const authCheck = await isAuthorizedCollectorRequest(req);
  if (!authCheck.authorized) {
    return res.status(403).json({
      success: false,
      error: "অ্যাক্সেস অনুমোদিত নয়: শুধুমাত্র অনুমোদিত এডমিন বা নির্ধারিত সিডিউল ওয়ার্কার এই এজেন্ট চালাতে পারবেন।"
    });
  }

  const rate = checkRateLimit(req, "collect-official", 14, 60 * 1000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfterSec));
    return res.status(429).json({
      success: false,
      error: `খুব দ্রুত অনুরোধ পাঠানো হচ্ছে। ${rate.retryAfterSec} সেকেন্ড পর চেষ্টা করুন।`
    });
  }

  // Strict time budget within Vercel function maxDuration (24.5s for daily cron, 11.5s for interactive click)
  const deadlineAt = Date.now() + (authCheck.mode === "cron" ? 24500 : 11500);
  const remainingMs = () => Math.max(0, deadlineAt - Date.now());

  const isCronMode =
    authCheck.mode === "cron" ||
    String(req.query?.action || "").trim().toLowerCase() === "cron" ||
    String(req.body?.collectionMode || req.query?.collectionMode || "").trim() === "cron_d1";

  const rawGroup = isCronMode
    ? "bangladesh_bank"
    : String(req.body?.sourceGroup || req.query?.sourceGroup || "all").trim();
  const sourceGroup: "all" | OfficialSourceGroup =
    rawGroup === "ministry" || rawGroup === "bangladesh_bank" || rawGroup === "bjmc" ? rawGroup : "all";
  const rawKeysInput: OfficialFilterKey[] = isCronMode ? ["bangladesh_bank"] : [];
  if (!isCronMode) {
    if (Array.isArray(req.body?.sourceKeys)) {
      for (const k of req.body.sourceKeys) {
        const s = String(k || "").trim();
        if (VALID_OFFICIAL_FILTER_KEYS.has(s) && !rawKeysInput.includes(s)) {
          rawKeysInput.push(s);
        }
      }
    }
    const rawKey = String(req.body?.sourceKey || req.query?.sourceKey || "all").trim();
    if (VALID_OFFICIAL_FILTER_KEYS.has(rawKey) && !rawKeysInput.includes(rawKey)) {
      rawKeysInput.push(rawKey);
    }
  }
  const sourceKeysList = expandMinistryOrInstitutionKeys(rawKeysInput);
  if (sourceKeysList.length !== 1 || !INSTITUTION_BY_KEY[sourceKeysList[0]]) {
    return res.status(400).json({
      success: false,
      error: "একসাথে সব বা একাধিক প্রতিষ্ঠান স্ক্যান করা অনুমোদিত নয়। অনুগ্রহ করে যেকোনো একটি নির্দিষ্ট প্রতিষ্ঠান নির্বাচন করে খুঁজুন।"
    });
  }
  const rawLangMode = String(req.body?.languageMode || req.query?.languageMode || "bn_only").trim();
  const languageMode: "bn_only" | "all" = rawLangMode === "all" ? "all" : "bn_only";
  const maxAllowedItems = authCheck.mode === "cron" || sourceKeysList[0] === "bangladesh_bank" ? 25 : 15;
  const maxItems = Math.min(Math.max(Number(req.body?.maxItems || req.query?.maxItems || 12) || 12, 1), maxAllowedItems);
  const batchOffset = Math.max(0, Number(req.body?.batchOffset || 0) || 0);

  // Date windowing:
  // - Manual admin search supports explicit YYYY-MM-DD `targetDate`
  // - Daily Cron targets Asia/Dhaka D-1 with up to D-3 backdated grace window (strictly excluding today's D)
  const rawTargetDate = String(req.body?.targetDate || req.query?.targetDate || "").trim();
  const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(rawTargetDate) ? rawTargetDate : "";
  const yesterdayBD = getDhakaDateYmd(-1);
  const minCronBD = getDhakaDateYmd(-3);
  const dateScope = targetDate
    ? { targetDate }
    : isCronMode || authCheck.mode === "cron"
    ? { minDate: minCronBD, maxDate: yesterdayBD }
    : undefined;

  const client = getSupabaseWriteClient(authCheck.bearerToken);
  const {
    knownUrls,
    knownTitles,
    knownMemos,
    seenUrls,
    seenMemos,
    seenTitles,
    urlToMatch,
    titleToMatch,
    memoToMatch,
    knownTitleDocs,
    inboxItems
  } = await loadExistingKnowledge(client);

  const matchingSources = OFFICIAL_FEED_SOURCES.filter((src) => {
    if (sourceKeysList.length > 0) {
      if (!sourceKeysList.includes(src.filterKey)) return false;
    } else if (sourceGroup !== "all" && src.group !== sourceGroup) {
      return false;
    }
    if (languageMode === "bn_only" && src.language === "en") return false;
    return true;
  });

  const maxSourcesPerRun = 10;
  let selectedSources = matchingSources.slice(0, maxSourcesPerRun);
  if (matchingSources.length > maxSourcesPerRun) {
    // Rotate through all matching portals when scanning broad scopes (e.g. "all") so every ministry gets covered across batches
    const startIdx = (batchOffset * maxSourcesPerRun) % matchingSources.length;
    const rotated = [
      ...matchingSources.slice(startIdx),
      ...matchingSources.slice(0, startIdx)
    ];
    selectedSources = rotated.slice(0, maxSourcesPerRun);
  }

  const apiKey = (process.env.GEMINI_API_KEY || readEnvFileKey(["GEMINI_API_KEY"])).trim();
  const ai = apiKey
    ? new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build"
          }
        }
      })
    : null;

  const portalTimeoutMs = selectedSources.length <= 3 ? 5000 : 4200;

  // Run direct official portal scraping + Google Search Grounding IN PARALLEL so search isn't starved by remainingMs
  const [portalSettled, searchCandidates] = await Promise.all([
    Promise.allSettled(
      selectedSources.map(async (src) => {
        const { response, finalUrl } = await safeOfficialFetch(src.pageUrl, {
          method: "GET",
          timeoutMs: portalTimeoutMs,
          maxRedirects: 2
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const html = (await response.text()).slice(0, 420000);
        return extractPdfLinksFromHtml(html, finalUrl, {
          authority: src.authority,
          defaultCategory: src.defaultCategory,
          group: src.group,
          filterKey: src.filterKey,
          language: src.language
        });
      })
    ),
    ai
      ? discoverViaGeminiSearch(ai, sourceGroup, sourceKeysList, languageMode, 4200, dateScope)
      : Promise.resolve([] as RawCandidate[])
  ]);

  let portalSuccessCount = 0;
  let portalFailedCount = 0;
  const rawPool: RawCandidate[] = [];
  portalSettled.forEach((resItem) => {
    if (resItem.status === "fulfilled" && Array.isArray(resItem.value)) {
      portalSuccessCount++;
      rawPool.push(...resItem.value);
    } else {
      portalFailedCount++;
    }
  });
  rawPool.push(...searchCandidates);

  let englishOnlySkippedCount = 0;
  const languageFilteredPool = rawPool.filter((cand) => {
    if (languageMode === "bn_only" && cand.pdfLang === "en") {
      englishOnlySkippedCount++;
      return false;
    }
    return true;
  });

  // Prioritize date-matching candidates (D-1 first for cron, targetDate for manual) and Bangla PDFs
  const prioritizedPool = languageFilteredPool.sort((a, b) => {
    const score = (c: RawCandidate) =>
      (targetDate && c.rawDateHint === targetDate ? 12 : isCronMode && c.rawDateHint === yesterdayBD ? 10 : 0) +
      (c.pdfLang === "bn" ? 4 : c.pdfLang === "unknown" ? 2 : 0) +
      (hasBanglaScript(c.rawTitle) ? 3 : 0);
    return score(b) - score(a);
  });

  // Deduplicate against already known URLs, titles, memos, AND permanent Seen/Dismissed ledger; also apply pre-Gemini date filter
  let alreadyKnownCount = 0;
  let dismissedSkippedCount = 0;
  let dateFilteredOutCount = 0;
  const alreadyKnownMatches: AlreadyKnownMatchItem[] = [];
  const seenKnownUrls = new Set<string>();
  const uniqueFresh: RawCandidate[] = [];
  const batchSeenUrls = new Set<string>();

  for (const cand of prioritizedPool) {
    const key = normalizeUrlKey(cand.sourcePdfUrl);
    if (batchSeenUrls.has(key)) continue;

    // Fast pre-Gemini date window check whenever rawDateHint is explicitly parsed from official HTML
    if (cand.rawDateHint) {
      if (targetDate && cand.rawDateHint !== targetDate) {
        dateFilteredOutCount++;
        continue;
      }
      if (!targetDate && isCronMode && (cand.rawDateHint < minCronBD || cand.rawDateHint > yesterdayBD)) {
        dateFilteredOutCount++;
        continue;
      }
    }

    const tKey = normalizeTitleKey(cand.rawTitle);
    const mKey = normalizeMemoKey(cand.rawMemoHint);
    const matchedByUrl = knownUrls.has(key);
    const matchedByTitle = Boolean(tKey && knownTitles.has(tKey));
    const matchedByMemo = Boolean(mKey && mKey.length >= 5 && knownMemos.has(mKey));
    let matchedFuzzyDoc: MatchedExistingRef | undefined;
    if (!matchedByUrl && !matchedByTitle && !matchedByMemo && tKey && tKey.length >= 12) {
      for (const kd of knownTitleDocs) {
        if (cand.rawDateHint && kd.docDate && cand.rawDateHint !== kd.docDate) continue;
        if (computeFuzzyTitleOverlap(tKey, kd.title) >= 0.88) {
          matchedFuzzyDoc = kd.ref;
          break;
        }
      }
    }

    if (matchedByUrl || matchedByTitle || matchedByMemo || matchedFuzzyDoc) {
      if (seenKnownUrls.has(key)) continue;
      seenKnownUrls.add(key);
      alreadyKnownCount++;
      const matchedDoc =
        (matchedByUrl ? urlToMatch.get(key) : undefined) ||
        (matchedByMemo ? memoToMatch.get(mKey) : undefined) ||
        (matchedByTitle ? titleToMatch.get(tKey) : undefined) ||
        matchedFuzzyDoc || {
          id: "",
          title: cand.rawTitle || "পূর্ব-সংরক্ষিত নথি",
          sourcePdfUrl: cand.sourcePdfUrl,
          location: "vault" as const
        };
      if (alreadyKnownMatches.length < 40) {
        alreadyKnownMatches.push({
          scannedTitle: cand.rawTitle || cand.sourcePdfUrl,
          scannedPdfUrl: cand.sourcePdfUrl,
          scannedPageUrl: cand.sourcePageUrl || undefined,
          scannedDomain: cand.sourceDomain,
          scannedAuthority: cand.authority,
          scannedDateHint: cand.rawDateHint || undefined,
          scannedMemoHint: cand.rawMemoHint || undefined,
          matchReason: matchedByUrl ? "url" : "title",
          matchedDoc
        });
      }
      continue;
    }

    // Permanent Seen/Dismissed Ledger check: prevents cancelled/previously-seen circulars from EVER coming back
    if (
      seenUrls.has(key) ||
      (mKey && mKey.length >= 5 && seenMemos.has(mKey)) ||
      (tKey && seenTitles.has(tKey))
    ) {
      dismissedSkippedCount++;
      continue;
    }

    batchSeenUrls.add(key);
    uniqueFresh.push(cand);
    if (uniqueFresh.length >= 45) break;
  }

  // Verify reachability for a single fast batch
  const checkBatch = uniqueFresh.slice(0, Math.min(maxItems + 6, 30));
  const verificationResults =
    checkBatch.length > 0 && remainingMs() > 1400
      ? await Promise.allSettled(
          checkBatch.map(async (cand) => {
            const reachable = await verifyPdfReachable(cand.sourcePdfUrl);
            return reachable ? cand : null;
          })
        )
      : [];

  const verifiedCandidates: RawCandidate[] = [];
  for (const vr of verificationResults) {
    if (vr.status === "fulfilled" && vr.value) {
      verifiedCandidates.push(vr.value);
      if (verifiedCandidates.length >= maxItems) break;
    }
  }

  // Fast Gemini enrichment strictly within remaining time budget
  const enrichBudgetMs = Math.max(1400, remainingMs() - 600);
  const enrichedItems = await enrichCandidatesWithGemini(ai, verifiedCandidates, enrichBudgetMs, dateScope);

  // Strict post-enrichment date & deduplication verification
  const newInboxItems: OfficialInboxItem[] = [];
  for (const item of enrichedItems) {
    if (targetDate) {
      if (item.docDate !== targetDate) {
        dateFilteredOutCount++;
        continue;
      }
    } else if (isCronMode) {
      if (!item.docDate || item.docDate < minCronBD || item.docDate > yesterdayBD) {
        dateFilteredOutCount++;
        continue;
      }
    }
    const postUrlKey = normalizeUrlKey(item.sourcePdfUrl);
    const postMemoKey = normalizeMemoKey(item.memoNo);
    const postTitleKey = normalizeTitleKey(item.title);
    if (
      seenUrls.has(postUrlKey) ||
      (postMemoKey && postMemoKey.length >= 5 && (knownMemos.has(postMemoKey) || seenMemos.has(postMemoKey))) ||
      (postTitleKey && (knownTitles.has(postTitleKey) || seenTitles.has(postTitleKey)))
    ) {
      dismissedSkippedCount++;
      continue;
    }
    newInboxItems.push(item);
  }

  await saveInboxItemsToStore(client, newInboxItems);

  const updatedAll = [...newInboxItems, ...inboxItems].sort(
    (a, b) => new Date(b.collectedAt).getTime() - new Date(a.collectedAt).getTime()
  );
  const remainingCount = Math.max(0, uniqueFresh.length - checkBatch.length);
  const hasMore = remainingCount > 0 && newInboxItems.length > 0;

  const targetDateLabel = targetDate ? formatYmdToDmy(targetDate) : "";
  const cronWindowLabel = `${formatYmdToDmy(minCronBD)} থেকে ${formatYmdToDmy(yesterdayBD)}`;

  let statusMessage = "";
  if (newInboxItems.length > 0) {
    statusMessage = targetDateLabel
      ? `${targetDateLabel} তারিখে প্রকাশিত ${newInboxItems.length}টি নতুন সরকারি সার্কুলার/গেজেট পাওয়া গেছে এবং আপনার অনুমোদনের ইনবক্সে রাখা হয়েছে (Archive.org-এ এখনো আপলোড হয়নি)।`
      : `${newInboxItems.length}টি নতুন সরকারি সার্কুলার/গেজেট পাওয়া গেছে এবং আপনার অনুমোদনের ইনবক্সে রাখা হয়েছে (Archive.org-এ এখনো আপলোড হয়নি)।`;
  } else if (languageMode === "bn_only" && englishOnlySkippedCount > 0) {
    statusMessage = `নির্বাচিত উৎসে ${englishOnlySkippedCount}টি সার্কুলার শুধু ইংরেজি ভাষায় প্রকাশিত পাওয়া গেছে। বাংলা শিরোনাম ও সারসংক্ষেপসহ আনতে ভাষা ড্রপডাউনে "সব ভাষা (বাংলা শিরোনামসহ)" নির্বাচন করে আবার খুঁজুন।`;
  } else if (portalFailedCount === selectedSources.length && rawPool.length === 0) {
    statusMessage =
      "সরকারি পোর্টাল থেকে এই মুহূর্তে সংযোগ পাওয়া যায়নি (সার্ভার সাময়িকভাবে ধীরগতির)। অনুগ্রহ করে কয়েক সেকেন্ড পর আবার চেষ্টা করুন।";
  } else if (alreadyKnownCount > 0 || dismissedSkippedCount > 0) {
    const skippedTotal = alreadyKnownCount + dismissedSkippedCount;
    statusMessage = targetDateLabel
      ? `${targetDateLabel} তারিখে নতুন কোনো অসংরক্ষিত নথি নেই (পাওয়া ${skippedTotal}টি নথি ইতিমধ্যেই ভল্ট, ইনবক্স অথবা বাতিলকৃত তালিকায় রয়েছে)।`
      : `নতুন কোনো অসংরক্ষিত সরকারি সার্কুলার পাওয়া যায়নি (পাওয়া ${skippedTotal}টি নথি ইতিমধ্যেই ভল্ট, ইনবক্স বা বাতিলকৃত তালিকায় রয়েছে)।`;
  } else if (targetDateLabel) {
    statusMessage = `${targetDateLabel} তারিখে নির্বাচিত উৎসে প্রকাশিত কোনো নতুন PDF সার্কুলার পাওয়া যায়নি।`;
  } else if (isCronMode) {
    statusMessage = `${cronWindowLabel} সময়ের মধ্যে নতুন কোনো অসংরক্ষিত সার্কুলার পাওয়া যায়নি।`;
  } else {
    statusMessage = "এই মুহূর্তে নির্বাচিত উৎসে নতুন কোনো PDF সার্কুলার পাওয়া যায়নি।";
  }

  return res.status(200).json({
    success: true,
    collectedCount: newInboxItems.length,
    scannedSourcesCount: selectedSources.length,
    portalSuccessCount,
    portalFailedCount,
    englishOnlySkippedCount,
    alreadyKnownCount,
    dismissedSkippedCount,
    dateFilteredOutCount,
    targetDate: targetDate || undefined,
    cronDateWindow: isCronMode ? { minDate: minCronBD, maxDate: yesterdayBD } : undefined,
    alreadyKnownMatches,
    hasMore,
    remainingCount,
    newItems: newInboxItems,
    items: updatedAll,
    message: statusMessage
  });
}
