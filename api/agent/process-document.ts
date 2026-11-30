import fs from "fs";
import path from "path";
import crypto from "crypto";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import {
  requireAdminOrUploaderAuth,
  checkRateLimit,
  CORS_ALLOW_HEADERS,
  getBearerToken,
  getSupabaseServerConfig,
  readEnvFileKey
} from "./_security.js";

interface ArchiveConfig {
  accessKey: string;
  secretKey: string;
  collection: string;
}

const getArchiveConfig = (): ArchiveConfig => {
  const envAccess = process.env.ARCHIVE_ACCESS_KEY || "";
  const envSecret = process.env.ARCHIVE_SECRET_KEY || "";
  const envCollection = process.env.ARCHIVE_COLLECTION || "";

  if (envAccess && envSecret) {
    return {
      accessKey: envAccess.trim(),
      secretKey: envSecret.trim(),
      collection: (envCollection || "opensource").trim(),
    };
  }

  try {
    const configPath = path.join(process.cwd(), "archive_config.json");
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, "utf-8");
      const parsed = JSON.parse(raw);
      return {
        accessKey: String(parsed.accessKey || "").trim(),
        secretKey: String(parsed.secretKey || "").trim(),
        collection: String(parsed.collection || "opensource").trim(),
      };
    }
  } catch (e) {
    console.warn("Could not read archive_config.json:", e);
  }

  return { accessKey: "", secretKey: "", collection: "opensource" };
};

const safeArchiveMeta = (text: string): string => {
  if (!text) return "";
  const singleLine = text.replace(/[\r\n]+/g, " ").trim();
  if (!singleLine) return "";
  return /^[\x20-\x7E]+$/.test(singleLine)
    ? singleLine
    : `uri(${encodeURIComponent(singleLine)})`;
};

const sanitizeArchiveId = (raw: string, fallbackSlug: string): string => {
  if (raw && raw.trim()) {
    const cleaned = raw
      .trim()
      .replace(/^https?:\/\/.*archive\.org\/(?:details|embed|download|stream)\//i, "")
      .replace(/[^a-zA-Z0-9_\-\.]/g, "_");
    if (cleaned.length >= 5) return cleaned;
  }
  return `bd_audit_${fallbackSlug}_${Date.now()}`;
};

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

const convertBnDigitsToEn = (s: string): string =>
  s.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));

const normalizeMemoKey = (raw: unknown): string =>
  convertBnDigitsToEn(String(raw || ""))
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff]/g, "")
    .trim();

const extractCanonicalMemoDigits = (raw: unknown): string =>
  convertBnDigitsToEn(String(raw || "")).replace(/\D/g, "").trim();

const NIBBLE_POPCOUNT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

const computeVisualSimilarityHex = (hashA: string, hashB: string): number => {
  const a = String(hashA || "").trim().toLowerCase();
  const b = String(hashB || "").trim().toLowerCase();
  if (!a || !b || a.length !== b.length || a.length < 16) return 0;
  if (!/^[0-9a-f]+$/.test(a) || !/^[0-9a-f]+$/.test(b)) return 0;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff += NIBBLE_POPCOUNT[parseInt(a[i], 16) ^ parseInt(b[i], 16)];
  }
  return Math.max(0, 1 - diff / (a.length * 4));
};

const toBnDigitsServer = (n: number): string =>
  String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);

const formatPageDupReasonServer = (params: {
  docTitle: string;
  matchedPageNumber: number;
  incomingTotalPages?: number;
  incomingPageNumber?: number;
  similarityPercent: number;
}): string => {
  const { docTitle, matchedPageNumber, incomingTotalPages = 1, incomingPageNumber = 1, similarityPercent } = params;
  const safeTitle = docTitle || "পূর্ববর্তী ডকুমেন্ট";
  const pctBn = toBnDigitsServer(similarityPercent);
  const targetPageBn = toBnDigitsServer(matchedPageNumber);
  if (incomingTotalPages > 1) {
    const inPageBn = toBnDigitsServer(incomingPageNumber);
    return `নতুন PDF-এর ${inPageBn} নম্বর পেজটি পূর্বেই “${safeTitle}”-এর ${targetPageBn} নম্বর পেজে পূর্বেই আপলোড করা আছে (${pctBn}% মিল)।`;
  }
  return `এই পেজটি পূর্বেই “${safeTitle}”-এর ${targetPageBn} নম্বর পেজে পূর্বেই আপলোড করা আছে (${pctBn}% মিল)।`;
};

const findBestVisualPageMatchServer = (
  incomingHashes: string[],
  item: { visualHash?: string; pageVisualHashes?: string[] }
): { sim: number; matchedPageNumber: number; matchedTotalPages: number; incomingPageNumber: number } => {
  const hasPageHashes = Array.isArray(item.pageVisualHashes) && item.pageVisualHashes.some(Boolean);
  const targetArr = hasPageHashes
    ? item.pageVisualHashes!
    : item.visualHash
    ? [item.visualHash]
    : [];
  let best = {
    sim: 0,
    matchedPageNumber: 1,
    matchedTotalPages: targetArr.length || 1,
    incomingPageNumber: 1
  };
  if (incomingHashes.length === 0 || targetArr.length === 0) return best;
  for (let i = 0; i < incomingHashes.length; i++) {
    const hIn = incomingHashes[i];
    if (!hIn) continue;
    for (let j = 0; j < targetArr.length; j++) {
      const hTarget = targetArr[j];
      if (!hTarget) continue;
      const s = computeVisualSimilarityHex(hIn, hTarget);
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
};

const cleanContentSignature = (raw: unknown): string => {
  if (!raw) return "";
  const arr = Array.isArray(raw) ? raw : String(raw).split(/[|,;\n]+/);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of arr) {
    const cleaned = convertBnDigitsToEn(String(part || "")).replace(/\s+/g, " ").trim().toLowerCase();
    if (cleaned.length < 2 || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= 8) break;
  }
  return out.join(" | ").slice(0, 140);
};

const extractPartTag = (title: string): string => {
  const m = String(title || "").match(/\[অংশ\s*([০-৯0-9]+)\s*\/\s*([০-৯0-9]+)\]/i);
  if (!m) return "";
  return `${convertBnDigitsToEn(m[1])}/${convertBnDigitsToEn(m[2])}`;
};

const hasConflictingPartTags = (titleA: string, titleB: string): boolean => {
  const pA = extractPartTag(titleA);
  const pB = extractPartTag(titleB);
  return Boolean(pA && pB && pA !== pB);
};

const computeFuzzyTitleScore = (titleA: string, titleB: string): number => {
  const stopWords = new Set([
    "সংক্রান্ত", "বিষয়", "বিষয়ে", "প্রসঙ্গে", "এর", "ও", "এবং", "হতে", "থেকে", "আওতায়",
    "কিংবা", "বা", "মর্মে", "জন্য", "প্রজ্ঞাপন", "সার্কুলার", "পরিপত্র", "অফিস", "আদেশ",
    "গেজেট", "বিজ্ঞপ্তি", "সকল", "বিভিন্ন", "নম্বর", "তারিখ", "অনুযায়ী", "মোতাবেক", "পত্র"
  ]);
  const prep = (t: string) => {
    const cleaned = convertBnDigitsToEn(t || "")
      .replace(/\[অংশ\s*[0-9]+\s*\/\s*[0-9]+\]/gi, " ")
      .replace(/[^\u0980-\u09ffa-zA-Z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    const rawTokens = cleaned.split(/\s+/).filter(Boolean);
    const years = rawTokens.filter((w) => /^(?:19|20)\d{2}$/.test(w));
    const tokens = Array.from(new Set(rawTokens.filter((w) => w.length > 1 && !stopWords.has(w))));
    return { cleaned, tokens, years };
  };
  const a = prep(titleA);
  const b = prep(titleB);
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
    const sameYear = a.years.some((y) => b.years.includes(y));
    if (!sameYear) score *= 0.65;
  }
  return score;
};

const normalizeExtractedMemoNo = (raw: unknown): string => {
  if (typeof raw !== "string") return "";
  const cleaned = raw.trim();
  if (!cleaned) return "";
  const lower = cleaned.toLowerCase();
  if (
    lower === "n/a" ||
    lower === "na" ||
    lower === "none" ||
    lower === "null" ||
    lower === "undefined" ||
    cleaned === "-" ||
    cleaned === "—" ||
    cleaned === "নেই" ||
    cleaned === "প্রযোজ্য নয়" ||
    cleaned === "অপ্রাপ্ত"
  ) {
    return "";
  }
  return cleaned;
};

const normalizeExtractedDocDate = (raw: unknown): string => {
  if (typeof raw !== "string") return "";
  const s = convertBnDigitsToEn(raw).trim();
  if (!s) return "";

  const isValidYMD = (y: number, m: number, d: number) =>
    y >= 1971 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31;
  const formatYMD = (y: number, m: number, d: number) =>
    `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

  let match = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (isValidYMD(y, m, d)) return formatYMD(y, m, d);
  }

  match = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (match) {
    const d = Number(match[1]);
    const m = Number(match[2]);
    const y = Number(match[3]);
    if (isValidYMD(y, m, d)) return formatYMD(y, m, d);
  }

  const monthMap: Record<string, number> = {
    january: 1, jan: 1, "জানুয়ারি": 1, "জানুয়ারী": 1, "জানুয়ারি": 1, "জানু": 1,
    february: 2, feb: 2, "ফেব্রুয়ারি": 2, "ফেব্রুয়ারী": 2, "ফেব্রুয়ারি": 2, "ফেব": 2,
    march: 3, mar: 3, "মার্চ": 3,
    april: 4, apr: 4, "এপ্রিল": 4,
    may: 5, "মে": 5,
    june: 6, jun: 6, "জুন": 6,
    july: 7, jul: 7, "জুলাই": 7,
    august: 8, aug: 8, "আগস্ট": 8, "আগষ্ট": 8,
    september: 9, sep: 9, sept: 9, "সেপ্টেম্বর": 9,
    october: 10, oct: 10, "অক্টোবর": 10,
    november: 11, nov: 11, "নভেম্বর": 11,
    december: 12, dec: 12, "ডিসেম্বর": 12
  };

  const cleanedWords = s.replace(/[,।]+/g, " ").replace(/খ্রিঃ?|খ্রিস্টাব্দ|সাল/gi, " ").trim();
  const dmY = cleanedWords.match(/(\d{1,2})\s+([^\s\d]+)\s+(\d{4})/);
  if (dmY) {
    const d = Number(dmY[1]);
    const y = Number(dmY[3]);
    const m = monthMap[dmY[2].toLowerCase()];
    if (m && isValidYMD(y, m, d)) return formatYMD(y, m, d);
  }
  const mDY = cleanedWords.match(/([^\s\d]+)\s+(\d{1,2})\s+(\d{4})/);
  if (mDY) {
    const m = monthMap[mDY[1].toLowerCase()];
    const d = Number(mDY[2]);
    const y = Number(mDY[3]);
    if (m && isValidYMD(y, m, d)) return formatYMD(y, m, d);
  }

  return "";
};

interface ExistingDocSummary {
  idx: number;
  id: string;
  title: string;
  memoNo: string;
  docDate: string;
  authority: string;
  description: string;
  fileHash?: string;
  visualHash?: string;
  pageVisualHashes?: string[];
  canonicalMemoDigits?: string;
  contentSignature?: string;
  location: "vault" | "pending";
}

const tryExtractWithAI = async (
  rawBase64: string,
  mimeType: string,
  normalizedExisting: ExistingDocSummary[] = []
) => {
  const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) return null;

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });

  const existingListBlock =
    normalizedExisting.length > 0
      ? `\n\nপূর্ববর্তী আপলোডকৃত নথির তালিকা (মিল যাচাইয়ের জন্য):\n${normalizedExisting
          .map(
            (d) =>
              `[${d.idx}] শিরোনাম: "${d.title}"${d.memoNo ? ` | স্মারক: "${d.memoNo}"` : ""}${d.docDate ? ` | তারিখ: ${d.docDate}` : ""}${d.authority ? ` | কর্তৃপক্ষ: "${d.authority}"` : ""}${d.description ? ` | সারসংক্ষেপ: "${d.description}"` : ""}`
          )
          .join("\n")}`
      : "";

  const prompt = `আপনি একজন সিনিয়র সরকারি কর্মকর্তা এবং অডিট ও জনপ্রশাসন বিশেষজ্ঞ। সংযুক্ত সার্কুলার/গেজেট/আদেশ/ডকুমেন্টটি (ছবি বা PDF) পড়ে নিচের ফিল্ডগুলোর তথ্য খাঁটি বাংলায় উদ্ধার করুন:
1. "title": ফাইলের ভেতরের মূল বিষয়/শিরোনাম অবশ্যই প্রমিত ও সার্চ-বান্ধব বাংলায় দিন। মূল নথি ইংরেজিতে লেখা থাকলেও শিরোনামটি পুরোটা ইংরেজিতে না রেখে অর্থপূর্ণ পূর্ণাঙ্গ বাংলায় অনুবাদ করে লিখুন (প্রয়োজনে মূল সংক্ষিপ্ত কোড বা পরিভাষা যেমন BRPD, FEPD, SRO বন্ধনীর ভেতরে রাখতে পারেন)।
2. "category": যেকোনো একটি লিখুন: "সার্কুলার", "প্রজ্ঞাপন", "অফিস আদেশ", "গেজেট", "নীতিমালা" অথবা "অন্যান্য"।
3. "authority": জারি করা মন্ত্রণালয়/বিভাগ/দপ্তরের নাম বাংলায়।
4. "memoNo": ডকুমেন্টের ওপরে, কোণায় বা শিরোনামে থাকা প্রকৃত স্মারক নম্বর / সার্কুলার নং / প্রজ্ঞাপন নং / অফিস আদেশ নং / পরিপত্র নং / পত্র নং / নথি নং / Circular No. / Memo No. (বাংলা বা ইংরেজি যেভাবে লেখা আছে হুবহু দিন; না থাকলে খালি স্ট্রিং "" দিন)।
5. "docDate": ডকুমেন্টের ভেতরে লিখিত জারির তারিখ / স্বাক্ষরের তারিখ / প্রকাশের তারিখ (ওপরে 'তারিখ:' অংশে বা স্বাক্ষরের নিচে থাকা বাংলা বা ইংরেজি তারিখ পড়ে অবশ্যই YYYY-MM-DD ইংরেজি ফরম্যাটে দিন, যেমন: 2024-08-10; কোনো তারিখ পড়া না গেলে খালি স্ট্রিং "" দিন, আজকের তারিখ বানিয়ে বসাবেন না)।
6. "description": সংক্ষিপ্ত ১-২ লাইনের বাংলা সারসংক্ষেপ।
7. "tags": সার্চ করার সুবিধার্থে কমা দিয়ে ৫–৮টি বাংলা ও মূল ইংরেজি কীওয়ার্ড (যেমন মূল ইংরেজি শিরোনামের শব্দ, দপ্তর, বিষয় ও সাল)।${
    normalizedExisting.length > 0
      ? `
8. "duplicateMatch": সংযুক্ত ডকুমেন্টটির ভেতরের মূল লেখা, বিষয়বস্তু, স্মারক নম্বর ও তারিখ নিচের "পূর্ববর্তী আপলোডকৃত নথির তালিকা"-র সাথে তুলনা করুন। ফাইল নাম বা শিরোনাম ভিন্ন হলেও যদি দেখেন এটি মূলত একই সার্কুলার/গেজেট/আদেশ, তবে "isDuplicate": true, তালিকার সঠিক index নম্বর "matchedIndex" ও সংক্ষিপ্ত বাংলা কারণ ("reason") দিন; নাহলে "isDuplicate": false ও "matchedIndex": null দিন।`
      : ""
  }${existingListBlock}

শুধুমাত্র একটি ভ্যালিড JSON অবজেক্ট দিন:
{"title":"...","category":"...","authority":"...","memoNo":"...","docDate":"...","description":"...","tags":"..."${
    normalizedExisting.length > 0
      ? `,"duplicateMatch":{"isDuplicate":false,"matchedIndex":null,"reason":""}`
      : ""
  }}`;

  const models = [
    { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 7500 },
    { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, timeoutMs: 7500 }
  ];

  for (const cfg of models) {
    try {
      const res: any = await withTimeout(
        ai.models.generateContent({
          model: cfg.model,
          contents: [
            {
              role: "user",
              parts: [
                { inlineData: { data: rawBase64, mimeType } },
                { text: prompt }
              ]
            }
          ],
          config: {
            responseMimeType: "application/json",
            thinkingConfig: { thinkingLevel: cfg.thinkingLevel }
          }
        }),
        cfg.timeoutMs,
        cfg.model
      );
      const rawText = res?.text || "";
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0]);
      }
    } catch (e: any) {
      console.warn(`Server AI auto-extract fallback (${cfg.model}):`, e?.message || e);
    }
  }
  return null;
};

const savePendingToSupabaseFromServer = async (
  pendingDocument: any,
  bearerToken?: string
): Promise<boolean> => {
  try {
    const { url: rawUrl, anonKey } = getSupabaseServerConfig();
    const serviceRoleKey = (
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      readEnvFileKey(["SUPABASE_SERVICE_ROLE_KEY"])
    ).trim();
    const keyToUse = serviceRoleKey || anonKey;
    if (!rawUrl || !rawUrl.startsWith("http") || !keyToUse) {
      return false;
    }
    const client =
      !serviceRoleKey && bearerToken
        ? createClient(rawUrl, keyToUse, {
            auth: { persistSession: false, autoRefreshToken: false },
            global: { headers: { Authorization: `Bearer ${bearerToken}` } }
          })
        : createClient(rawUrl, keyToUse, {
            auth: { persistSession: false, autoRefreshToken: false }
          });

    const serialized = JSON.stringify(pendingDocument);
    const withDatePayload = {
      id: pendingDocument.id,
      content: serialized,
      created_at: pendingDocument.createdAt,
    };
    const withoutDatePayload = {
      id: pendingDocument.id,
      content: serialized,
    };

    const { error: insertErr } = await client.from("settlement_entries").insert(withDatePayload);
    if (!insertErr) return true;

    const { error: upsertErr } = await client.from("settlement_entries").upsert(withDatePayload);
    if (!upsertErr) return true;

    const { error: noDateInsertErr } = await client.from("settlement_entries").insert(withoutDatePayload);
    if (!noDateInsertErr) return true;

    const { error: noDateUpsertErr } = await client.from("settlement_entries").upsert(withoutDatePayload);
    if (!noDateUpsertErr) return true;

    console.warn("Server Supabase save error:", upsertErr?.message || insertErr?.message || noDateUpsertErr?.message);
    return false;
  } catch (e: any) {
    console.warn("Server Supabase save skipped:", e?.message || e);
    return false;
  }
};

export default async function handler(req: any, res: any) {
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS,POST");
  res.setHeader(
    "Access-Control-Allow-Headers",
    CORS_ALLOW_HEADERS
  );

  if (req.method === "OPTIONS") {
    res.status(200).end();
    return;
  }

  const auth = await requireAdminOrUploaderAuth(req, res);
  if (!auth) {
    return;
  }

  if (req.method === "GET" && (req.query?.probe === "1" || req.url?.includes("probe=1"))) {
    const start = Date.now();
    const probeCtrl = new AbortController();
    const probeTimer = setTimeout(() => probeCtrl.abort(), 5000);
    try {
      const cfg = getArchiveConfig();
      const probeHeaders: Record<string, string> = {
        "User-Agent": "AuditLedgerArchiveClient/1.0"
      };
      if (cfg.accessKey && cfg.secretKey) {
        probeHeaders.authorization = `LOW ${cfg.accessKey}:${cfg.secretKey}`;
      }
      const probeRes = await fetch("https://s3.us.archive.org/", {
        method: "GET",
        headers: probeHeaders,
        signal: probeCtrl.signal
      });
      clearTimeout(probeTimer);
      const latencyMs = Date.now() - start;
      const reachable = probeRes.status < 500 && probeRes.status !== 429;
      return res.status(200).json({
        ok: reachable,
        archiveReachable: reachable,
        status: probeRes.status,
        latencyMs
      });
    } catch (err: any) {
      clearTimeout(probeTimer);
      return res.status(200).json({
        ok: false,
        archiveReachable: false,
        status: err?.name === "AbortError" ? 504 : 502,
        latencyMs: Date.now() - start
      });
    }
  }

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed. Use POST." });
  }

  if (!auth.isAdmin) {
    const rl = checkRateLimit(req, `uploader_upload:${auth.email}`, 40, 24 * 60 * 60 * 1000);
    if (!rl.allowed) {
      return res.status(429).json({
        success: false,
        uploadedToArchive: false,
        isDailyLimit: true,
        error: `আপলোডারের দৈনিক আপলোড সীমা (৪০টি) পূর্ণ হয়েছে। অনুগ্রহ করে ${Math.ceil(rl.retryAfterSec / 60)} মিনিট পর আবার চেষ্টা করুন।`
      });
    }
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const {
      fileBase64,
      fileName,
      mimeType,
      archiveId: requestedArchiveId,
      source = "direct_upload",
      senderName,
      title,
      category,
      docDate,
      memoNo,
      authority,
      description,
      visualHash: requestedVisualHash,
      pageVisualHashes: requestedPageVisualHashes,
      canonicalMemoDigits: requestedCanonicalMemoDigits,
      contentSignature: requestedContentSignature,
      pageCount: requestedPageCount,
      autoAnalyze = false,
      savePendingOnServer = false,
      existingDocs,
      ignoreDuplicate = false,
      publishDirectToVault = false,
      isDuplicateChallenge = false,
      duplicateChallengeReason = "",
      matchedExistingDocId = "",
      matchedExistingTitle = "",
      matchedExistingMemoNo = "",
      matchedExistingDocDate = "",
      matchedDuplicateReason = "",
      createdAt: requestedCreatedAt,
      checkPreviousArchiveId,
    } = body;

    if (!fileBase64) {
      return res.status(400).json({
        success: false,
        uploadedToArchive: false,
        error: "ফাইল ডেটা (fileBase64) প্রদান করা আবশ্যক।",
      });
    }

    const cfg = getArchiveConfig();
    if (!cfg.accessKey || !cfg.secretKey) {
      return res.status(500).json({
        success: false,
        uploadedToArchive: false,
        error: "Archive.org S3 Access Key ও Secret Key কনফিগার করা নেই।",
      });
    }

    const rawBase64 = fileBase64.includes(",") ? fileBase64.split(",")[1] : fileBase64;
    const buffer = Buffer.from(rawBase64, "base64");
    const computedFileHash = crypto.createHash("sha256").update(buffer).digest("hex");

    const cleanFileName = (fileName || `circular_${Date.now()}.pdf`)
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, "_");
    const cleanSlug =
      cleanFileName
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "_")
        .replace(/_+/g, "_")
        .slice(0, 30) || "circular";

    const detectedMime = mimeType || (cleanFileName.endsWith(".pdf") ? "application/pdf" : "image/jpeg");
    let uniqueId = sanitizeArchiveId(requestedArchiveId || "", cleanSlug);
    const targetUrl = `https://s3.us.archive.org/${uniqueId}/${encodeURIComponent(cleanFileName)}`;

    const verifyArchiveObjectExists = async (itemId: string, timeoutMs = 2000): Promise<boolean> => {
      if (!itemId) return false;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const headResp = await fetch(`https://s3.us.archive.org/${itemId}/${encodeURIComponent(cleanFileName)}`, {
          method: "HEAD",
          headers: {
            authorization: `LOW ${cfg.accessKey}:${cfg.secretKey}`,
            "User-Agent": "AuditLedgerArchiveClient/1.0"
          },
          signal: ctrl.signal
        });
        if (headResp.ok) return true;
      } catch {
      } finally {
        clearTimeout(timer);
      }
      return false;
    };

    const normalizedExisting: ExistingDocSummary[] =
      !ignoreDuplicate && Array.isArray(existingDocs)
        ? existingDocs
            .filter(
              (d: any) =>
                d &&
                (d.title ||
                  d.memoNo ||
                  d.fileHash ||
                  d.visualHash ||
                  (Array.isArray(d.pageVisualHashes) && d.pageVisualHashes.some(Boolean)))
            )
            .map((d: any, idx: number) => ({
              idx,
              id: String(d.id || ""),
              title: String(d.title || "").slice(0, 160),
              memoNo: String(d.memoNo || "").slice(0, 80),
              docDate: String(d.docDate || "").slice(0, 24),
              authority: String(d.authority || "").slice(0, 80),
              description: String(d.description || "").slice(0, 140),
              fileHash: String(d.fileHash || "").trim().toLowerCase().slice(0, 64),
              visualHash: String(d.visualHash || "").trim().toLowerCase().slice(0, 64),
              pageVisualHashes: Array.isArray(d.pageVisualHashes)
                ? d.pageVisualHashes.slice(0, 200).map((h: any) => {
                    const clean = String(h || "").trim().toLowerCase().slice(0, 64);
                    return /^[0-9a-f]{16,64}$/.test(clean) ? clean : "";
                  })
                : undefined,
              canonicalMemoDigits:
                String(d.canonicalMemoDigits || "").replace(/\D/g, "").slice(0, 32) ||
                extractCanonicalMemoDigits(d.memoNo).slice(0, 32),
              contentSignature: String(d.contentSignature || "").slice(0, 120),
              location: d.location === "pending" ? "pending" : "vault",
            }))
        : [];

    const incomingPageVisualHashes: string[] =
      Array.isArray(requestedPageVisualHashes) &&
      requestedPageVisualHashes.some((h: any) => Boolean(String(h || "").trim()))
        ? requestedPageVisualHashes.slice(0, 200).map((h: any) => {
            const clean = String(h || "").trim().toLowerCase().slice(0, 64);
            return /^[0-9a-f]{16,64}$/.test(clean) ? clean : "";
          })
        : [];
    const incomingVisualHash =
      String(requestedVisualHash || "").trim().toLowerCase().slice(0, 64) ||
      incomingPageVisualHashes.find(Boolean) ||
      "";
    const incomingHashesForCheck: string[] =
      incomingPageVisualHashes.length > 0
        ? incomingPageVisualHashes
        : incomingVisualHash
        ? [incomingVisualHash]
        : [];

    const promptExisting = normalizedExisting.slice(0, 50);

    const shouldRunAi = Boolean(autoAnalyze || !title || !String(title).trim());

    const aiParsed = shouldRunAi
      ? await tryExtractWithAI(rawBase64, detectedMime, promptExisting)
      : null;

    let resolvedCategory = (category || aiParsed?.category || "সার্কুলার").trim();
    const validCategories = ["সার্কুলার", "অফিস আদেশ", "গেজেট", "প্রজ্ঞাপন", "নীতিমালা", "অন্যান্য"];
    if (!validCategories.includes(resolvedCategory)) {
      if (resolvedCategory.includes("আদেশ")) resolvedCategory = "অফিস আদেশ";
      else if (resolvedCategory.includes("গেজেট")) resolvedCategory = "গেজেট";
      else if (resolvedCategory.includes("প্রজ্ঞাপন")) resolvedCategory = "প্রজ্ঞাপন";
      else resolvedCategory = "সার্কুলার";
    }

    const fallbackTitle = cleanFileName.replace(/\.[^/.]+$/, "").replace(/[_-]/g, " ");
    const resolvedTitle = (
      (title && String(title).trim()) ||
      (aiParsed?.title && String(aiParsed.title).trim()) ||
      fallbackTitle
    ).trim();
    const resolvedAuthority = (
      (authority && String(authority).trim()) ||
      (aiParsed?.authority && String(aiParsed.authority).trim()) ||
      "গণপ্রজাতন্ত্রী বাংলাদেশ সরকার"
    ).trim();
    const resolvedMemoNo = (normalizeExtractedMemoNo(memoNo) || normalizeExtractedMemoNo(aiParsed?.memoNo) || "").trim();
    const resolvedDescription = (
      (description && String(description).trim()) ||
      (aiParsed?.description && String(aiParsed.description).trim()) ||
      ""
    ).trim();
    const resolvedTags = (
      (aiParsed?.tags && String(aiParsed.tags).trim()) ||
      resolvedCategory
    ).trim().slice(0, 260);
    const candidateDate =
      (docDate ? normalizeExtractedDocDate(docDate) : "") ||
      (aiParsed?.docDate ? normalizeExtractedDocDate(aiParsed.docDate) : "");
    const resolvedDate = candidateDate;
    const resolvedCanonicalMemoDigits =
      extractCanonicalMemoDigits(resolvedMemoNo).slice(0, 32) ||
      String(requestedCanonicalMemoDigits || "").replace(/\D/g, "").slice(0, 32);
    const resolvedContentSignature =
      cleanContentSignature(requestedContentSignature || aiParsed?.contentSignature);

    // Pre-upload Duplicate Check (AI Content Match + Hash + Visual Hash + Canonical Memo/Title Match) unless admin explicitly chose ignoreDuplicate
    if (!ignoreDuplicate && normalizedExisting.length > 0) {
      let duplicateInfo: any = null;
      const rawDup = aiParsed?.duplicateMatch;
      if (rawDup && rawDup.isDuplicate && typeof rawDup.matchedIndex === "number") {
        const matched = normalizedExisting[rawDup.matchedIndex];
        if (matched && !hasConflictingPartTags(aiParsed?.title || resolvedTitle || "", matched.title)) {
          duplicateInfo = {
            isDuplicate: true,
            matchedId: matched.id,
            matchedTitle: matched.title,
            matchedMemoNo: matched.memoNo,
            matchedDocDate: matched.docDate,
            location: matched.location,
            reason: String(rawDup.reason || "এআই ডকুমেন্টের ভেতরের লেখা পড়ে পূর্ববর্তী নথির সাথে মিল পেয়েছে।").trim(),
          };
        }
      }

      if (!duplicateInfo) {
        const memoCheck = normalizeMemoKey(resolvedMemoNo || aiParsed?.memoNo || "");
        const canonMemoCheck = resolvedCanonicalMemoDigits;
        const titleCheck = String(aiParsed?.title || resolvedTitle || "").trim();
        const dateCheck = normalizeExtractedDocDate(resolvedDate || aiParsed?.docDate || "");
        const normShortCheck = convertBnDigitsToEn(titleCheck)
          .replace(/\[অংশ\s*[0-9]+\s*\/\s*[0-9]+\]/gi, " ")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
        for (const item of normalizedExisting) {
          if (hasConflictingPartTags(titleCheck, item.title)) continue;
          if (computedFileHash && item.fileHash && item.fileHash === computedFileHash) {
            duplicateInfo = {
              isDuplicate: true,
              matchedId: item.id,
              matchedTitle: item.title,
              matchedMemoNo: item.memoNo,
              matchedDocDate: item.docDate,
              location: item.location,
              similarityPercent: 100,
              matchSource: "file_hash",
              reason: "মূল ফাইলের ডিজিটাল ফিঙ্গারপ্রিন্ট (SHA-256) পূর্ববর্তী নথির সাথে শতভাগ মিলে গেছে।",
            };
            break;
          }
          if (
            incomingHashesForCheck.length > 0 &&
            (item.visualHash || (item.pageVisualHashes && item.pageVisualHashes.some(Boolean)))
          ) {
            const vis = findBestVisualPageMatchServer(incomingHashesForCheck, item);
            if (vis.sim >= 0.92) {
              const pct = Math.round(vis.sim * 100);
              duplicateInfo = {
                isDuplicate: true,
                matchedId: item.id,
                matchedTitle: item.title,
                matchedMemoNo: item.memoNo,
                matchedDocDate: item.docDate,
                location: item.location,
                similarityPercent: pct,
                matchSource: "visual_hash",
                matchedPageNumber: vis.matchedPageNumber,
                matchedTotalPages: vis.matchedTotalPages,
                incomingPageNumber: vis.incomingPageNumber,
                reason: formatPageDupReasonServer({
                  docTitle: item.title || item.memoNo || "পূর্ববর্তী ডকুমেন্ট",
                  matchedPageNumber: vis.matchedPageNumber,
                  incomingTotalPages: incomingHashesForCheck.length,
                  incomingPageNumber: vis.incomingPageNumber,
                  similarityPercent: pct,
                }),
              };
              break;
            }
          }
          const itemMemo = normalizeMemoKey(item.memoNo);
          const itemDate = normalizeExtractedDocDate(item.docDate);
          const conflictingDate = Boolean(dateCheck && itemDate && dateCheck !== itemDate);
          if (memoCheck && memoCheck.length >= 5 && itemMemo && itemMemo === memoCheck) {
            duplicateInfo = {
              isDuplicate: true,
              matchedId: item.id,
              matchedTitle: item.title,
              matchedMemoNo: item.memoNo,
              matchedDocDate: item.docDate,
              location: item.location,
              similarityPercent: 99,
              matchSource: "memo_no",
              reason: `স্মারক নম্বর (${item.memoNo}) পূর্ববর্তী নথির সাথে মিলে গেছে।`,
            };
            break;
          }
          if (
            !conflictingDate &&
            canonMemoCheck &&
            canonMemoCheck.length >= 8 &&
            item.canonicalMemoDigits &&
            canonMemoCheck === item.canonicalMemoDigits
          ) {
            duplicateInfo = {
              isDuplicate: true,
              matchedId: item.id,
              matchedTitle: item.title,
              matchedMemoNo: item.memoNo,
              matchedDocDate: item.docDate,
              location: item.location,
              similarityPercent: 98,
              matchSource: "canonical_memo",
              reason: `স্মারক নম্বরের মূল সংখ্যা (${item.memoNo}) পূর্ববর্তী নথির সাথে মিলে গেছে।`,
            };
            break;
          }
          const conflictingMemo = Boolean(memoCheck && itemMemo && memoCheck.length >= 6 && itemMemo.length >= 6 && memoCheck !== itemMemo);
          if (conflictingMemo || conflictingDate) continue;

          const normShortItem = convertBnDigitsToEn(item.title || "")
            .replace(/\[অংশ\s*[0-9]+\s*\/\s*[0-9]+\]/gi, " ")
            .replace(/\s+/g, " ")
            .trim()
            .toLowerCase();
          const exactShortTitleMatch = Boolean(normShortCheck && normShortItem && normShortCheck === normShortItem);

          if (exactShortTitleMatch || (titleCheck.length >= 8 && item.title && computeFuzzyTitleScore(titleCheck, item.title) >= 0.9)) {
            duplicateInfo = {
              isDuplicate: true,
              matchedId: item.id,
              matchedTitle: item.title,
              matchedMemoNo: item.memoNo,
              matchedDocDate: item.docDate,
              location: item.location,
              reason: "ডকুমেন্টের মূল শিরোনাম পূর্ববর্তী নথির সাথে প্রায় হুবহু মিলে গেছে।",
            };
            break;
          }
        }
      }

      if (duplicateInfo) {
        return res.status(200).json({
          success: false,
          duplicateDetected: true,
          uploadedToArchive: false,
          aiAnalyzed: Boolean(aiParsed),
          duplicateInfo,
          extractedData: {
            title: resolvedTitle,
            category: resolvedCategory,
            authority: resolvedAuthority,
            memoNo: resolvedMemoNo,
            docDate: resolvedDate,
            description: resolvedDescription,
          },
          error:
            duplicateInfo.matchedPageNumber && duplicateInfo.reason
              ? duplicateInfo.reason
              : `এই ডকুমেন্টটি পূর্বেই আপলোড করা হয়েছে ("${duplicateInfo.matchedTitle}")।`,
        });
      }
    }

    let recoveredExistingUpload = false;
    if (checkPreviousArchiveId && typeof checkPreviousArchiveId === "string" && checkPreviousArchiveId.trim()) {
      const prevCleanId = sanitizeArchiveId(checkPreviousArchiveId.trim(), cleanSlug);
      if (await verifyArchiveObjectExists(prevCleanId, 2200)) {
        uniqueId = prevCleanId;
        recoveredExistingUpload = true;
      }
    }

    if (!recoveredExistingUpload) {
      const headers: Record<string, string> = {
        authorization: `LOW ${cfg.accessKey}:${cfg.secretKey}`,
        "User-Agent": "AuditLedgerArchiveClient/1.0",
        Accept: "application/xml, text/plain, */*",
        "content-type": detectedMime,
        "content-length": String(buffer.length),
        "x-amz-auto-make-bucket": "1",
        "x-archive-auto-make-bucket": "1",
        "x-archive-meta-mediatype": "texts",
        "x-archive-meta-collection": cfg.collection || "opensource",
        "x-archive-meta01-collection": cfg.collection || "opensource",
        "x-archive-meta-title": safeArchiveMeta(resolvedTitle),
        "x-archive-meta-description": safeArchiveMeta(resolvedDescription),
        "x-archive-meta-creator": safeArchiveMeta(resolvedAuthority),
        "x-archive-meta-date": safeArchiveMeta(resolvedDate || new Date().toISOString().split("T")[0]),
        "x-archive-meta-subject": safeArchiveMeta("Audit Circular; Govt of Bangladesh; Commercial Audit; Public Finance"),
      };

      if (resolvedMemoNo) {
        headers["x-archive-meta-notes"] = safeArchiveMeta(`Memo No: ${resolvedMemoNo}`);
      }

      const s3TimeoutMs = shouldRunAi ? 32000 : 38000;
      const s3Controller = new AbortController();
      const s3Timer = setTimeout(() => s3Controller.abort(), s3TimeoutMs);
      let s3Resp: Response | null = null;
      try {
        s3Resp = await fetch(targetUrl, {
          method: "PUT",
          headers,
          body: buffer,
          signal: s3Controller.signal,
        });
      } catch (s3Err: any) {
        clearTimeout(s3Timer);
        if (s3Err?.name === "AbortError") {
          await new Promise((r) => setTimeout(r, 900));
          const actuallyCreated = await verifyArchiveObjectExists(uniqueId, 1800);
          if (actuallyCreated) {
            recoveredExistingUpload = true;
          } else {
            return res.status(504).json({
              success: false,
              uploadedToArchive: false,
              archiveId: uniqueId,
              error: `Archive.org সার্ভার থেকে ${Math.round(s3TimeoutMs / 1000)} সেকেন্ডে সাড়া পাওয়া যায়নি (HTTP 504 Timeout)।`,
            });
          }
        } else {
          throw s3Err;
        }
      } finally {
        clearTimeout(s3Timer);
      }

      if (!recoveredExistingUpload && s3Resp && !s3Resp.ok) {
        const errText = await s3Resp.text().catch(() => "");
        console.error("Archive.org S3 PUT failed:", s3Resp.status, errText);
        const statusOut =
          s3Resp.status === 403 ? 403 : s3Resp.status === 429 || s3Resp.status === 503 ? 503 : s3Resp.status === 400 ? 400 : 502;
        const codeMatch = errText.match(/<Code>\s*([^<]+?)\s*<\/Code>/i);
        const xmlCode = (codeMatch ? codeMatch[1] : "").trim().toLowerCase();
        const lowerErr = errText.toLowerCase();
        let bnReason = `Archive.org সার্ভারে আপলোড সম্পন্ন করা যায়নি (HTTP ${s3Resp.status})।`;
        if (xmlCode === "slowdown" || lowerErr.includes("reduce your request rate") || s3Resp.status === 429) {
          bnReason = `একসাথে বেশি অনুরোধ যাওয়ায় Archive.org সার্ভার সাময়িকভাবে ব্যস্ত রয়েছে; কিছুক্ষণ বিরতি দিয়ে পুনরায় চেষ্টা করুন (HTTP ${s3Resp.status})।`;
        } else if (xmlCode === "serviceunavailable" || xmlCode === "internalerror" || s3Resp.status === 503 || s3Resp.status === 502) {
          bnReason = `Archive.org সার্ভার সাময়িকভাবে ব্যস্ত বা অপ্রাপ্য রয়েছে; অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন (HTTP ${s3Resp.status})।`;
        } else if (xmlCode === "requesttimeout" || s3Resp.status === 504 || s3Resp.status === 408) {
          bnReason = `Archive.org সার্ভার থেকে নির্ধারিত সময়ে সাড়া পাওয়া যায়নি; কিছুক্ষণ পর পুনরায় চেষ্টা করুন (HTTP ${s3Resp.status})।`;
        } else if (xmlCode === "accessdenied" || xmlCode === "invalidaccesskeyid" || xmlCode === "signaturedoesnotmatch" || s3Resp.status === 403 || s3Resp.status === 401) {
          bnReason = `Archive.org অ্যাকাউন্টের অনুমোদন (Access/Secret Key) সঠিক নয় বা অনুমতি নেই — কীগুলো যাচাই করুন (HTTP ${s3Resp.status})।`;
        } else if (xmlCode === "entitytoolarge" || xmlCode === "requestentitytoolarge" || s3Resp.status === 413) {
          bnReason = `ফাইলের আকার নির্ধারিত সীমার চেয়ে বড় হওয়ায় আপলোড নেওয়া যায়নি — ৪ MB-এর নিচের ফাইল ব্যবহার করুন (HTTP 413)।`;
        } else if (xmlCode === "bucketalreadyexists" || s3Resp.status === 409) {
          bnReason = `এই নামে Archive.org-এ একটি ফাইল ইতোমধ্যে প্রক্রিয়াধীন রয়েছে; অনুগ্রহ করে পুনরায় চেষ্টা করুন (HTTP ${s3Resp.status})।`;
        } else if (xmlCode === "invaliddigest" || xmlCode === "baddigest" || xmlCode === "malformedxml" || s3Resp.status === 400) {
          bnReason = `ফাইলের তথ্য বা অনুরোধের ফরম্যাট সার্ভার গ্রহণ করেনি; ফাইলটি যাচাই করে আবার চেষ্টা করুন (HTTP ${s3Resp.status})।`;
        }
        return res.status(statusOut).json({
          success: false,
          uploadedToArchive: false,
          archiveId: uniqueId,
          error: bnReason,
        });
      }
    }

    const archiveUrl = `https://archive.org/details/${uniqueId}`;
    const archiveDownloadUrl = `https://archive.org/download/${uniqueId}/${encodeURIComponent(cleanFileName)}`;

    const resolvedCreatedAt =
      requestedCreatedAt && !isNaN(Date.parse(String(requestedCreatedAt)))
        ? new Date(String(requestedCreatedAt)).toISOString()
        : new Date().toISOString();

    const parsedRequestedPageCount =
      typeof requestedPageCount === "number" && Number.isFinite(requestedPageCount) && requestedPageCount > 0
        ? Math.floor(requestedPageCount)
        : typeof requestedPageCount === "string" && /^\d+$/.test(requestedPageCount.trim()) && Number(requestedPageCount.trim()) > 0
        ? Number(requestedPageCount.trim())
        : undefined;
    const resolvedPageCount =
      parsedRequestedPageCount ||
      (incomingPageVisualHashes.some(Boolean) ? incomingPageVisualHashes.length : undefined) ||
      (!detectedMime.toLowerCase().includes("pdf") && detectedMime.toLowerCase().startsWith("image/") ? 1 : undefined);

    const isUploaderCaller = !auth.isAdmin;
    const isChallengeSubmission = Boolean(isUploaderCaller && (isDuplicateChallenge || ignoreDuplicate));
    const shouldPublishDirectToVault = Boolean(
      isUploaderCaller && publishDirectToVault && !isChallengeSubmission && !ignoreDuplicate
    );

    const safeChallengeReason = String(duplicateChallengeReason || "").trim().slice(0, 500);
    const pendingDocument: Record<string, any> = {
      id: shouldPublishDirectToVault
        ? `doc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
        : `pending_doc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: resolvedTitle,
      category: resolvedCategory,
      archiveId: uniqueId,
      archiveUrl,
      archiveDownloadUrl,
      originalFileName: cleanFileName,
      docDate: resolvedDate,
      memoNo: resolvedMemoNo,
      authority: resolvedAuthority,
      description: resolvedDescription,
      tags: resolvedTags,
      source,
      senderName: isUploaderCaller ? auth.email : senderName || "Admin Upload",
      ...(isUploaderCaller
        ? {
            uploadedBy: auth.email,
            uploadedByEmail: auth.email,
            uploadedByRole: "uploader"
          }
        : {}),
      ...(shouldPublishDirectToVault ? { uploaderReviewedByAdmin: false } : {}),
      ...(isChallengeSubmission
        ? {
            isDuplicateChallenge: true,
            ...(safeChallengeReason ? { duplicateChallengeReason: safeChallengeReason } : {}),
            ...(matchedExistingDocId ? { matchedExistingDocId: String(matchedExistingDocId).slice(0, 120) } : {}),
            ...(matchedExistingTitle ? { matchedExistingTitle: String(matchedExistingTitle).slice(0, 220) } : {}),
            ...(matchedExistingMemoNo ? { matchedExistingMemoNo: String(matchedExistingMemoNo).slice(0, 120) } : {}),
            ...(matchedExistingDocDate ? { matchedExistingDocDate: String(matchedExistingDocDate).slice(0, 40) } : {}),
            ...(matchedDuplicateReason ? { matchedDuplicateReason: String(matchedDuplicateReason).slice(0, 300) } : {})
          }
        : {}),
      fileHash: computedFileHash,
      ...(incomingVisualHash ? { visualHash: incomingVisualHash } : {}),
      ...(incomingPageVisualHashes.some(Boolean) ? { pageVisualHashes: incomingPageVisualHashes } : {}),
      ...(resolvedPageCount ? { pageCount: resolvedPageCount } : {}),
      ...(resolvedCanonicalMemoDigits ? { canonicalMemoDigits: resolvedCanonicalMemoDigits } : {}),
      ...(resolvedContentSignature ? { contentSignature: resolvedContentSignature } : {}),
      status: shouldPublishDirectToVault ? "approved" : "pending",
      createdAt: resolvedCreatedAt,
    };

    let savedToSupabaseOnServer = false;
    if (savePendingOnServer || shouldPublishDirectToVault) {
      savedToSupabaseOnServer = await savePendingToSupabaseFromServer(pendingDocument, getBearerToken(req));
    }

    return res.status(200).json({
      success: true,
      uploadedToArchive: true,
      publishedToVault: shouldPublishDirectToVault,
      aiAnalyzed: Boolean(aiParsed),
      savedToSupabaseOnServer,
      archiveId: uniqueId,
      archiveUrl,
      archiveDownloadUrl,
      originalFileName: cleanFileName,
      message: shouldPublishDirectToVault
        ? "ডকুমেন্টটি সফলভাবে মূল ভল্টে যুক্ত হয়েছে।"
        : isChallengeSubmission
        ? "ডকুমেন্টটি এডমিনের অনুমোদনের জন্য পাঠানো হয়েছে।"
        : "ফাইলটি সফলভাবে Archive.org-এ আপলোড সম্পন্ন হয়েছে।",
      pendingDocument,
      ...(shouldPublishDirectToVault ? { vaultDocument: pendingDocument } : {}),
    });
  } catch (err: any) {
    console.error("Vercel Archive.org process-document error:", err);
    return res.status(500).json({
      success: false,
      uploadedToArchive: false,
      error: err.message || "Archive.org-এ ফাইল পাঠাতে সমস্যা হয়েছে।",
    });
  }
}
