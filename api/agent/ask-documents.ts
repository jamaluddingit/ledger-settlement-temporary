import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { verifySupabaseUser, checkRateLimit, CORS_ALLOW_HEADERS } from "./_security.js";

const AI_DAILY_LIMIT_FREE = 3;
const AI_DAILY_LIMIT_UNLOCKED = 20;
const AI_DAILY_IP_SAFETY_CAP = 60;

const ASK_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const ASK_CACHE_MAX_ENTRIES = 150;
const MAX_AI_CANDIDATES = 35;

interface CachedAskPayload {
  found: boolean;
  reply: string;
  matches: Array<{ id: string; reason: string }>;
}

interface CacheEntry {
  timestamp: number;
  payload: CachedAskPayload;
}

const askDocumentsCache = new Map<string, CacheEntry>();
const dailyClientUsageMap = new Map<string, number>();
const dailyIpUsageMap = new Map<string, number>();

const withTimeout = <T>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timeout (${ms}ms)`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });

const toEnDigits = (s: string) =>
  s.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));

const getBdDateKey = (): string => {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Dhaka",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};

const pruneOldDailyMaps = (todayKey: string) => {
  if (dailyClientUsageMap.size > 1000) {
    for (const k of dailyClientUsageMap.keys()) {
      if (!k.startsWith(todayKey)) dailyClientUsageMap.delete(k);
    }
  }
  if (dailyIpUsageMap.size > 1000) {
    for (const k of dailyIpUsageMap.keys()) {
      if (!k.startsWith(todayKey)) dailyIpUsageMap.delete(k);
    }
  }
};

const normalizeQueryKey = (q: string): string =>
  toEnDigits(q.toLowerCase())
    .replace(/[\s]+/g, " ")
    .trim();

const buildCatalogFingerprint = (docs: any[]): string => {
  if (!Array.isArray(docs) || docs.length === 0) return "0";
  const sample = [...docs.slice(0, 4), ...docs.slice(-4)];
  const sig = sample.map((d) => `${String(d?.id || "")}:${String(d?.title || "").slice(0, 16)}`).join("|");
  return `${docs.length}:${sig}`;
};

const readFromAskCache = (key: string): CachedAskPayload | null => {
  const entry = askDocumentsCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > ASK_CACHE_TTL_MS) {
    askDocumentsCache.delete(key);
    return null;
  }
  // Refresh LRU order
  askDocumentsCache.delete(key);
  askDocumentsCache.set(key, entry);
  return entry.payload;
};

const writeToAskCache = (key: string, payload: CachedAskPayload) => {
  if (askDocumentsCache.size >= ASK_CACHE_MAX_ENTRIES) {
    const oldestKey = askDocumentsCache.keys().next().value;
    if (oldestKey) askDocumentsCache.delete(oldestKey);
  }
  askDocumentsCache.set(key, { timestamp: Date.now(), payload });
};

const STOP_WORDS = new Set([
  "এর", "থেকে", "জন্য", "নিয়ে", "সম্পর্কে", "সংক্রান্ত", "বিষয়ে", "বিষয়ক", "ব্যাপারে",
  "এবং", "অথবা", "বা", "কি", "কী", "কোন", "কোনো", "একটি", "একটা", "যে", "যা", "তা",
  "দিয়ে", "দিকে", "সালের", "মতো", "হলে", "করে", "করা", "থাকে", "হয়", "আছে", "নেই",
  "the", "and", "for", "with", "from", "about", "of", "in", "on", "to", "a", "an", "is", "are"
]);

const SYNONYM_GROUPS: string[][] = [
  ["ভ্রমণ", "ভাতা", "টিএ", "ডিএ", "ta", "da", "tada", "travel", "daily", "allowance"],
  ["পেনশন", "গ্র্যাচুইটি", "অবসর", "পিআরএল", "এলপিআর", "pension", "gratuity", "prl", "lpr", "retirement"],
  ["বিএসআর", "bsr", "চাকরি", "বিধি", "বিধিমালা", "service", "rule", "rules"],
  ["সিএজি", "cag", "অডিট", "নিরীক্ষা", "audit", "আপত্তি", "পাওনা", "নিষ্পত্তি", "বকেয়া"],
  ["অর্থ", "মন্ত্রণালয়", "অর্থবিভাগ", "finance", "ministry", "mof"],
  ["আউটসোর্সিং", "outsourcing", "ঠিকাদার", "জনবল", "চুক্তিভিত্তিক", "contract", "দৈনিক"],
  ["বেতন", "স্কেল", "গ্রেড", "পে-স্কেল", "ইনক্রিমেন্ট", "salary", "pay", "scale", "grade", "increment"],
  ["ভ্যাট", "vat", "কর", "ট্যাক্স", "আয়কর", "উৎস", "tax", "ait", "tds", "nbr", "মূসক"],
  ["ছুটি", "অর্জিত", "মাতৃত্ব", "বহিঃবাংলাদেশ", "leave", "earned", "maternity"],
  ["বাড়ি", "বাসা", "ভাড়া", "house", "rent", "হোম"],
  ["গাড়ি", "যানবাহন", "জ্বালানি", "মোটরযান", "vehicle", "car", "fuel", "driver"],
  ["টেন্ডার", "দরপত্র", "ক্রয়", "পিপিআর", "পিপিএ", "ppr", "ppa", "procurement", "tender"],
  ["ঋণ", "অগ্রিম", "গৃহনির্মাণ", "loan", "advance", "gpf", "জিপিএফ"],
  ["কল্যাণ", "বীমা", "বোনাস", "উৎসব", "নববর্ষ", "চিকিৎসা", "medical", "festival", "welfare"],
  ["খসড়া", "খসড়া", "draft", "নীতি", "নীতিমালা", "policy", "পলিসি", "নির্দেশিকা", "guideline"],
  ["বিনিয়োগ", "বিনিয়োগ", "investment", "পণ্য", "পণ্যসমূহ", "product", "products"],
  ["সার্কুলার", "বিজ্ঞপ্তি", "পরিপত্র", "প্রজ্ঞাপন", "গেজেট", "circular", "notice", "notification", "gazette"],
  ["ব্যাংক", "ব্যাংকিং", "বাংলাদেশ ব্যাংক", "bank", "banking", "bb", "brpd", "fepd", "dos", "dfim"],
  ["ইসলামী", "ইসলামি", "শরিয়াহ", "শরিয়াহ", "islamic", "shariah", "সালাম", "salam", "মুদারাবা", "mudaraba", "মুরাবাহা", "murabaha"],
  ["আমানত", "সঞ্চয়", "deposit", "savings", "সুদ", "মুনাফা", "interest", "profit", "বৈদেশিক", "মুদ্রা", "forex", "import", "export", "আমদানি", "রপ্তানি"]
];

const expandTokens = (tokens: string[]): { primary: string[]; synonyms: string[] } => {
  const primarySet = new Set(tokens);
  const synonymSet = new Set<string>();

  for (const tk of tokens) {
    for (const group of SYNONYM_GROUPS) {
      if (group.some((term) => tk.includes(term) || term.includes(tk))) {
        for (const term of group) {
          if (!primarySet.has(term)) synonymSet.add(term);
        }
      }
    }
  }

  return {
    primary: Array.from(primarySet),
    synonyms: Array.from(synonymSet)
  };
};

const normalizeCompactDoc = (doc: any) => ({
  id: String(doc?.id || ""),
  title: String(doc?.title || ""),
  category: String(doc?.category || ""),
  authority: String(doc?.authority || ""),
  memoNo: String(doc?.memoNo || ""),
  docDate: String(doc?.docDate || ""),
  tags: String(doc?.tags || "").slice(0, 120),
  description: String(doc?.description || "").slice(0, 220),
  summary: String(doc?.keyTakeaway?.summary || "").slice(0, 240),
  keyPoints: Array.isArray(doc?.keyTakeaway?.keyPoints)
    ? doc.keyTakeaway.keyPoints.slice(0, 3).map((p: any) => String(p).slice(0, 140))
    : []
});

const selectCandidateCatalog = (query: string, rawDocuments: any[]) => {
  const allDocs = rawDocuments.slice(0, 2000).map(normalizeCompactDoc).filter((d) => d.id);

  if (allDocs.length <= MAX_AI_CANDIDATES) {
    return allDocs;
  }

  const normQuery = toEnDigits(query.toLowerCase()).trim();
  const rawTokens = normQuery
    .split(/[\s,.;:!?()[\]{}"'`~|/\\'"''""—–-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const { primary, synonyms } = expandTokens(Array.from(new Set(rawTokens)));

  const scored = allDocs.map((doc, idx) => {
    const title = toEnDigits(doc.title.toLowerCase());
    const memoNo = toEnDigits(doc.memoNo.toLowerCase());
    const category = toEnDigits(doc.category.toLowerCase());
    const authority = toEnDigits(doc.authority.toLowerCase());
    const docDate = toEnDigits(doc.docDate.toLowerCase());
    const tags = toEnDigits(doc.tags.toLowerCase());
    const description = toEnDigits(doc.description.toLowerCase());
    const summary = toEnDigits(`${doc.summary} ${doc.keyPoints.join(" ")}`.toLowerCase());

    let score = 0;
    let primaryHits = 0;

    if (normQuery.length >= 3) {
      if (title.includes(normQuery)) score += 45;
      if (memoNo && memoNo.includes(normQuery)) score += 50;
      if (description.includes(normQuery) || summary.includes(normQuery)) score += 22;
    }

    for (const tk of primary) {
      let hit = false;
      if (title.includes(tk)) { score += 14; hit = true; }
      if (memoNo.includes(tk)) { score += 16; hit = true; }
      if (tags.includes(tk)) { score += 11; hit = true; }
      if (authority.includes(tk)) { score += 9; hit = true; }
      if (docDate.includes(tk)) { score += 9; hit = true; }
      if (category.includes(tk)) { score += 6; hit = true; }
      if (description.includes(tk) || summary.includes(tk)) { score += 7; hit = true; }
      if (hit) primaryHits++;
    }

    for (const syn of synonyms) {
      if (title.includes(syn)) score += 5;
      else if (tags.includes(syn) || authority.includes(syn)) score += 4;
      else if (description.includes(syn) || summary.includes(syn)) score += 3;
    }

    if (primaryHits > 0) score += primaryHits * 5;

    return { doc, idx, score };
  });

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));

  const matched = scored.filter((s) => s.score > 0).slice(0, 32).map((s) => s.doc);
  if (matched.length >= MAX_AI_CANDIDATES) {
    return matched;
  }

  const matchedIds = new Set(matched.map((d) => d.id));
  const filler: ReturnType<typeof normalizeCompactDoc>[] = [];
  for (const item of allDocs) {
    if (matched.length + filler.length >= MAX_AI_CANDIDATES) break;
    if (!matchedIds.has(item.id)) {
      filler.push(item);
    }
  }

  return [...matched, ...filler];
};

const buildKeywordFallback = (query: string, catalog: ReturnType<typeof normalizeCompactDoc>[]) => {
  const normQuery = toEnDigits(query.toLowerCase()).trim();
  const rawTokens = normQuery
    .split(/[\s,.;:!?()[\]{}"'`~|/\\'"''""—–-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const tokens = Array.from(new Set(rawTokens));
  if (tokens.length === 0 && normQuery.length < 2) return [];

  const scored: Array<{ id: string; score: number; matchedIn: string[] }> = [];

  for (const doc of catalog) {
    const title = toEnDigits(doc.title.toLowerCase());
    const memoNo = toEnDigits(doc.memoNo.toLowerCase());
    const category = toEnDigits(doc.category.toLowerCase());
    const authority = toEnDigits(doc.authority.toLowerCase());
    const docDate = toEnDigits(doc.docDate.toLowerCase());
    const tags = toEnDigits(doc.tags.toLowerCase());
    const description = toEnDigits(doc.description.toLowerCase());
    const summary = toEnDigits(`${doc.summary} ${doc.keyPoints.join(" ")}`.toLowerCase());

    let score = 0;
    const matchedLabels = new Set<string>();

    if (normQuery.length >= 3) {
      if (title.includes(normQuery)) { score += 40; matchedLabels.add("শিরোনাম"); }
      if (memoNo && memoNo.includes(normQuery)) { score += 45; matchedLabels.add("স্মারক নম্বর"); }
      if (description.includes(normQuery) || summary.includes(normQuery)) { score += 20; matchedLabels.add("বিবরণ"); }
    }

    let tokenHits = 0;
    for (const tk of tokens) {
      let hit = false;
      if (title.includes(tk)) { score += 12; matchedLabels.add("শিরোনাম"); hit = true; }
      if (memoNo.includes(tk)) { score += 14; matchedLabels.add("স্মারক নম্বর"); hit = true; }
      if (tags.includes(tk)) { score += 10; matchedLabels.add("ট্যাগ"); hit = true; }
      if (authority.includes(tk)) { score += 8; matchedLabels.add("দপ্তর"); hit = true; }
      if (docDate.includes(tk)) { score += 8; matchedLabels.add("তারিখ"); hit = true; }
      if (category.includes(tk)) { score += 5; matchedLabels.add("ধরন"); hit = true; }
      if (description.includes(tk) || summary.includes(tk)) { score += 6; matchedLabels.add("বিবরণ"); hit = true; }
      if (hit) tokenHits++;
    }

    if (score > 0 && (tokenHits > 0 || matchedLabels.size > 0)) {
      scored.push({
        id: doc.id,
        score: score + tokenHits * 4,
        matchedIn: Array.from(matchedLabels)
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 8).map((item) => ({
    id: item.id,
    reason: `শব্দ-ভিত্তিক মিল (${item.matchedIn.slice(0, 3).join(", ")})`
  }));
};

const formatFriendlyAiError = (err: any): string => {
  const msg = String(err?.message || err || "");
  if (/429|RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(msg)) {
    return "এই মুহূর্তে এআই সার্ভারের দৈনিক ফ্রি ব্যবহারের সীমা পূর্ণ হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন অথবা প্রধান সার্চ বক্সে সরাসরি কীওয়ার্ড লিখে খুঁজুন।";
  }
  if (/503|UNAVAILABLE|high demand|overloaded/i.test(msg)) {
    return "এআই সার্ভারে সাময়িক উচ্চ চাপ রয়েছে। অনুগ্রহ করে কয়েক সেকেন্ড পর আবার চেষ্টা করুন।";
  }
  if (/timeout/i.test(msg)) {
    return "এআই সার্ভার থেকে উত্তর পেতে নির্ধারিত সময়ের বেশি সময় লেগেছে। অনুগ্রহ করে আবার চেষ্টা করুন।";
  }
  if (/API_KEY|PERMISSION_DENIED|403|401/i.test(msg)) {
    return "এআই এপিআই কী-তে সাময়িক সমস্যা দেখা দিয়েছে। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।";
  }
  return "সাময়িকভাবে এআই অনুসন্ধান সম্পন্ন করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন বা সার্চ বক্স ব্যবহার করুন।";
};

export default async function handler(req: any, res: any) {
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    CORS_ALLOW_HEADERS
  );

  if (req.method === "OPTIONS") {
    res.status(200).end();
    return;
  }

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed. Use POST." });
  }

  try {
    const auth = await verifySupabaseUser(req);
    if (!(auth.ok && auth.isAdmin)) {
      const burst = checkRateLimit(req, "ask_docs_burst", 15, 60 * 1000);
      if (!burst.allowed) {
        return res.status(429).json({
          success: false,
          error: `অতিরিক্ত দ্রুত অনুসন্ধান করা হয়েছে। অনুগ্রহ করে ${burst.retryAfterSec} সেকেন্ড পর আবার চেষ্টা করুন।`
        });
      }
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const query = String(body.query || "").trim();
    const documents = Array.isArray(body.documents) ? body.documents : [];
    const tier: "free" | "unlocked" | "admin" =
      body.tier === "admin" && auth.ok && auth.isAdmin
        ? "admin"
        : body.tier === "unlocked" && auth.ok
        ? "unlocked"
        : "free";

    const rawClientId = String(
      (auth.ok ? auth.email : "") || body.clientId || body.userEmail || ""
    )
      .trim()
      .slice(0, 80);
    const clientIp = String(
      req.headers?.["x-forwarded-for"] || req.ip || req.socket?.remoteAddress || "unknown"
    )
      .split(",")[0]
      .trim()
      .slice(0, 64);

    if (!query) {
      return res.status(400).json({
        success: false,
        error: "দয়া করে আপনি যে ডকুমেন্টটি খুঁজছেন সে সম্পর্কে কিছু লিখে জিজ্ঞাসা করুন।"
      });
    }

    if (documents.length === 0) {
      return res.json({
        success: true,
        found: false,
        reply: "এই মুহূর্তে লাইব্রেরিতে যাচাই করার মতো কোনো ডকুমেন্ট পাওয়া যায়নি।",
        matches: []
      });
    }

    // Solution 3: Check fair-usage daily quota before running AI
    const todayKey = getBdDateKey();
    pruneOldDailyMaps(todayKey);

    const clientBucketKey = `${todayKey}::${tier}::${rawClientId || clientIp}`;
    const ipBucketKey = `${todayKey}::${clientIp}`;
    const currentClientUsed = dailyClientUsageMap.get(clientBucketKey) || 0;
    const currentIpUsed = dailyIpUsageMap.get(ipBucketKey) || 0;
    const dailyLimit =
      tier === "admin" ? null : tier === "unlocked" ? AI_DAILY_LIMIT_UNLOCKED : AI_DAILY_LIMIT_FREE;

    if (dailyLimit !== null && currentClientUsed >= dailyLimit) {
      return res.status(200).json({
        success: false,
        quotaExceeded: true,
        tier,
        quota: {
          tier,
          limit: dailyLimit,
          used: currentClientUsed,
          remaining: 0
        },
        error:
          tier === "free"
            ? `আজকের জন্য আপনার ফ্রি এআই অনুসন্ধানের সীমা (${AI_DAILY_LIMIT_FREE}/${AI_DAILY_LIMIT_FREE}টি) সম্পন্ন হয়েছে। আগামীকাল আবার চেষ্টা করুন, অথবা মূল সার্চ বক্স ব্যবহার করুন / প্যাকেজ আনলক করে দৈনিক ${AI_DAILY_LIMIT_UNLOCKED}টি এআই সার্চ সুবিধা নিন।`
            : `আজকের জন্য আপনার দৈনিক এআই অনুসন্ধানের সীমা (${AI_DAILY_LIMIT_UNLOCKED}/${AI_DAILY_LIMIT_UNLOCKED}টি) সম্পন্ন হয়েছে। আগামীকাল আবার চেষ্টা করুন অথবা মূল সার্চ বক্স ব্যবহার করুন।`
      });
    }

    if (tier !== "admin" && currentIpUsed >= AI_DAILY_IP_SAFETY_CAP) {
      return res.status(200).json({
        success: false,
        quotaExceeded: true,
        tier,
        error:
          "এই নেটওয়ার্ক থেকে আজকের সর্বোচ্চ এআই অনুসন্ধান সীমা অতিক্রম করেছে। অনুগ্রহ করে মূল সার্চ বক্স ব্যবহার করুন অথবা কিছুক্ষণ পর চেষ্টা করুন।"
      });
    }

    // Solution 2: Check server-side cache (cache hits do NOT consume Gemini API or user's daily quota!)
    const catalogFingerprint = buildCatalogFingerprint(documents);
    const cacheKey = `${catalogFingerprint}::${normalizeQueryKey(query)}`;
    const cachedResult = readFromAskCache(cacheKey);
    if (cachedResult) {
      return res.json({
        success: true,
        cached: true,
        found: cachedResult.found,
        reply: cachedResult.reply,
        matches: cachedResult.matches,
        quota:
          dailyLimit === null
            ? { tier, limit: null, used: currentClientUsed, remaining: null }
            : {
                tier,
                limit: dailyLimit,
                used: currentClientUsed,
                remaining: Math.max(0, dailyLimit - currentClientUsed)
              }
      });
    }

    const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      return res.status(200).json({
        success: false,
        apiKeyMissing: true,
        error: "GEMINI_API_KEY কনফিগার করা নেই। সার্ভার এনভায়রনমেন্ট সেটিংসে GEMINI_API_KEY যুক্ত করুন।"
      });
    }

    // Solution 1: Hybrid smart pre-filter across ALL documents -> top ~35 compact candidates
    const candidateCatalog = selectCandidateCatalog(query, documents);

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build"
        }
      }
    });

    const systemInstruction = `আপনি বাংলাদেশ সরকারের অডিট, হিসাব, অর্থ মন্ত্রণালয় ও সিএজি (CAG) সংক্রান্ত সার্কুলার, অফিস আদেশ ও গেজেট ভল্টের একজন দক্ষ এআই অনুসন্ধান সহকারী।
ব্যবহারকারী একটি নির্দিষ্ট ডকুমেন্ট খুঁজছেন কিন্তু পুরো নাম বা স্মারক নম্বর মনে করতে পারছেন না—তিনি কেবল যতটুকু মনে আছে (বিষয়, আংশিক শব্দ, সাল, মন্ত্রণালয়, ভাতা/বিধি/অডিট আপত্তি বা সারমর্ম) তাই লিখে আপনাকে জিজ্ঞাসা করবেন।
আপনার কাজ:
১. নিচে প্রদত্ত ডকুমেন্ট তালিকা (JSON)-এর প্রতিটি ডকুমেন্টের title, category, authority, memoNo, docDate, tags, description, summary এবং keyPoints গভীরভাবে যাচাই করা।
২. ব্যবহারকারীর বর্ণনার সাথে অর্থগতভাবে (semantic), আংশিক বা সরাসরি যে যে ডকুমেন্ট মেলে সেগুলো খুঁজে বের করা (সর্বোচ্চ ৮টি, সবচেয়ে প্রাসঙ্গিকগুলো সবার আগে)।
৩. শুধুমাত্র প্রদত্ত তালিকায় থাকা সঠিক "id" ব্যবহার করবেন—কখনোই কাল্পনিক বা তালিকার বাইরের কোনো id বানাবেন না।
৪. যদি কোনো ডকুমেন্ট মিলে যায়, তাহলে found: true দিন, reply-তে সংক্ষিপ্ত ও প্রাঞ্জল বাংলায় জানান কতটি ডকুমেন্ট পাওয়া গেছে, এবং প্রতিটি ম্যাচের reason-এ ১ বাক্যে লিখুন কেন সেটি ব্যবহারকারীর কথার সাথে মিলেছে।
৫. যদি কোনো ডকুমেন্টই ব্যবহারকারীর বর্ণনার সাথে না মেলে, তাহলে found: false, matches: [] দিন এবং reply-তে ভদ্রভাবে জানান যে প্রদত্ত তথ্যের সাথে মিল থাকা কোনো ডকুমেন্ট বর্তমানে লাইব্রেরিতে পাওয়া যায়নি।`;

    const prompt = `ব্যবহারকারীর প্রশ্ন/স্মরণীয় তথ্য:
"${query}"

প্রাসঙ্গিক বাছাইকৃত ডকুমেন্ট তালিকা (মোট ${documents.length}টির মধ্যে শীর্ষ ${candidateCatalog.length}টি):
${JSON.stringify(candidateCatalog)}`;

    const modelConfigs = [
      { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 12000 },
      { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, timeoutMs: 15000 }
    ];

    let response: any = null;
    let lastError: any = null;

    for (const cfg of modelConfigs) {
      try {
        response = await withTimeout(
          ai.models.generateContent({
            model: cfg.model,
            contents: prompt,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: cfg.thinkingLevel },
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  found: { type: Type.BOOLEAN },
                  reply: { type: Type.STRING },
                  matches: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        reason: { type: Type.STRING }
                      }
                    }
                  }
                }
              }
            }
          }),
          cfg.timeoutMs,
          `Gemini ask-documents (${cfg.model})`
        );
        if (response && response.text) {
          break;
        }
      } catch (err: any) {
        lastError = err;
        console.warn(`Model ${cfg.model} in ask-documents failed, trying next:`, err?.message || err);
      }
    }

    if (!response || !response.text) {
      const fullCompact = documents.slice(0, 1500).map(normalizeCompactDoc).filter((d) => d.id);
      const fallbackMatches = buildKeywordFallback(query, fullCompact);
      if (fallbackMatches.length > 0) {
        return res.json({
          success: true,
          found: true,
          fallbackUsed: true,
          reply:
            "এআই সার্ভারের দৈনিক ফ্রি সীমা পূর্ণ থাকায় ডকুমেন্টের শিরোনাম, স্মারক নম্বর ও বিবরণ থেকে শব্দ-ভিত্তিক দ্রুত ম্যাচিংয়ের মাধ্যমে প্রাসঙ্গিক নথিগুলো দেখানো হয়েছে।",
          matches: fallbackMatches,
          quota:
            dailyLimit === null
              ? { tier, limit: null, used: currentClientUsed, remaining: null }
              : {
                  tier,
                  limit: dailyLimit,
                  used: currentClientUsed,
                  remaining: Math.max(0, dailyLimit - currentClientUsed)
                }
        });
      }
      return res.status(200).json({
        success: false,
        error: formatFriendlyAiError(lastError)
      });
    }

    const rawText = (response.text || "").trim();
    const parsed = JSON.parse(rawText || "{}");

    const validIdSet = new Set(candidateCatalog.map((d) => d.id));
    const cleanMatches = Array.isArray(parsed.matches)
      ? parsed.matches
          .filter((m: any) => m && typeof m.id === "string" && validIdSet.has(m.id))
          .slice(0, 8)
          .map((m: any) => ({
            id: m.id,
            reason: String(m.reason || "আপনার উল্লিখিত তথ্যের সাথে প্রাসঙ্গিক।")
          }))
      : [];

    const found = Boolean(parsed.found) && cleanMatches.length > 0;
    const finalPayload: CachedAskPayload = {
      found,
      reply:
        String(parsed.reply || "").trim() ||
        (found
          ? "আপনার দেওয়া তথ্যের আলোকে নিচের ডকুমেন্টগুলো পাওয়া গেছে।"
          : "দুঃখিত, আপনার বর্ণনার সাথে মিল থাকা কোনো ডকুমেন্ট বর্তমানে এই লাইব্রেরিতে পাওয়া যায়নি।"),
      matches: cleanMatches
    };

    // Save to cache & increment daily usage ONLY after successful Gemini call
    writeToAskCache(cacheKey, finalPayload);
    const nextClientUsed = currentClientUsed + 1;
    dailyClientUsageMap.set(clientBucketKey, nextClientUsed);
    if (tier !== "admin") {
      dailyIpUsageMap.set(ipBucketKey, currentIpUsed + 1);
    }

    return res.json({
      success: true,
      cached: false,
      found: finalPayload.found,
      reply: finalPayload.reply,
      matches: finalPayload.matches,
      quota:
        dailyLimit === null
          ? { tier, limit: null, used: nextClientUsed, remaining: null }
          : {
              tier,
              limit: dailyLimit,
              used: nextClientUsed,
              remaining: Math.max(0, dailyLimit - nextClientUsed)
            }
    });
  } catch (err: any) {
    console.error("Agent ask-documents error:", err);
    return res.status(500).json({
      success: false,
      error: "সাময়িকভাবে এআই অনুসন্ধান সম্পন্ন করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।"
    });
  }
}
