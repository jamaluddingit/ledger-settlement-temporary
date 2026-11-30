import fs from "fs";
import path from "path";
import crypto from "crypto";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { requireAdminOrUploaderAuth, checkRateLimit, CORS_ALLOW_HEADERS } from "./_security.js";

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
  const stemBnToken = (tk: string): string => {
    if (!/[\u0980-\u09ff]/.test(tk) || tk.length < 5) return tk;
    const stripped = tk.replace(/(?:গুলোর|গুলো|সমূহের|সমূহ|দের|য়ের|ের|তে|কে|য়ে|র)$/u, "");
    return stripped.length >= 3 ? stripped : tk;
  };
  const prep = (t: string) => {
    const cleaned = convertBnDigitsToEn(t || "")
      .replace(/\[অংশ\s*[0-9]+\s*\/\s*[0-9]+\]/gi, " ")
      .replace(/[^\u0980-\u09ffa-zA-Z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    const rawTokens = cleaned.split(/\s+/).filter(Boolean);
    const years = rawTokens.filter((w) => /^(?:19|20)\d{2}$/.test(w));
    const tokens = Array.from(
      new Set(rawTokens.filter((w) => w.length > 1 && !stopWords.has(w)).map(stemBnToken))
    );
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

const getArchiveKeys = (): { accessKey: string; secretKey: string } => {
  const envAccess = process.env.ARCHIVE_ACCESS_KEY || "";
  const envSecret = process.env.ARCHIVE_SECRET_KEY || "";
  if (envAccess && envSecret) {
    return { accessKey: envAccess.trim(), secretKey: envSecret.trim() };
  }
  try {
    const configPath = path.join(process.cwd(), "archive_config.json");
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, "utf-8"));
      return {
        accessKey: String(parsed.accessKey || "").trim(),
        secretKey: String(parsed.secretKey || "").trim()
      };
    }
  } catch (e) {}
  return { accessKey: "", secretKey: "" };
};

const extractCleanArchiveId = (raw: string): string => {
  if (!raw) return "";
  const trimmed = raw.trim();
  const match = trimmed.match(/archive\.org\/(?:details|embed|download|stream)\/([^/?#]+)/i);
  const candidate = match && match[1] ? match[1].trim() : trimmed;
  return candidate.replace(/[^a-zA-Z0-9._-]/g, "_");
};

const pickBestArchiveFile = (files: any[]): string => {
  if (!Array.isArray(files) || files.length === 0) return "";
  const skipPattern = /(?:_meta\.xml|_files\.xml|_meta\.sqlite|_archive\.torrent|__ia_thumb\.jpg|\.(?:xml|sqlite|torrent|json))$/i;
  const preferredExtPattern = /\.(?:pdf|jpg|jpeg|png|webp|gif)$/i;
  const candidates = files.filter((f) => {
    const name = String(f?.name || "");
    return Boolean(name && !skipPattern.test(name));
  });
  if (candidates.length === 0) return "";
  const orig = candidates.find((f) => f?.source === "original" && preferredExtPattern.test(String(f?.name || "")));
  if (orig) return String(orig.name);
  const anyPref = candidates.find((f) => preferredExtPattern.test(String(f?.name || "")));
  if (anyPref) return String(anyPref.name);
  const anyOrig = candidates.find((f) => f?.source === "original");
  return String((anyOrig || candidates[0]).name || "");
};

const detectMimeFromHint = (mime: string, fileHint: string): string => {
  const lowerMime = (mime || "").split(";")[0].trim().toLowerCase();
  if (
    lowerMime === "application/pdf" ||
    lowerMime === "image/jpeg" ||
    lowerMime === "image/png" ||
    lowerMime === "image/webp" ||
    lowerMime === "image/gif"
  ) {
    return lowerMime;
  }
  if (lowerMime === "image/jpg") return "image/jpeg";
  const lowerFile = (fileHint || "").toLowerCase();
  if (lowerFile.endsWith(".pdf")) return "application/pdf";
  if (lowerFile.endsWith(".png")) return "image/png";
  if (lowerFile.endsWith(".webp")) return "image/webp";
  if (lowerFile.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
};

const fetchWithFetchTimeout = async (url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, redirect: "follow", signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

const fetchExistingDocFromArchive = async (candidate: {
  archiveId?: string;
  archiveUrl?: string;
  downloadUrl?: string;
  originalFileName?: string;
}): Promise<{ base64: string; mimeType: string } | null> => {
  const cleanId = extractCleanArchiveId(String(candidate.archiveId || candidate.archiveUrl || candidate.downloadUrl || ""));
  const rawFileName = String(candidate.originalFileName || "").trim();
  const rawDownloadUrl = String(candidate.downloadUrl || "").trim();
  if (!cleanId && !rawDownloadUrl) return null;

  const keys = getArchiveKeys();
  const requests: Array<{ url: string; headers?: Record<string, string>; fileHint?: string }> = [];

  if (rawDownloadUrl && /^https:\/\/(?:[a-z0-9-]+\.)*archive\.org\//i.test(rawDownloadUrl)) {
    requests.push({ url: rawDownloadUrl, fileHint: rawFileName || rawDownloadUrl.split("/").pop() });
  }

  if (cleanId && rawFileName) {
    const enc = encodeURIComponent(rawFileName);
    requests.push({ url: `https://archive.org/download/${encodeURIComponent(cleanId)}/${enc}`, fileHint: rawFileName });
    if (keys.accessKey && keys.secretKey) {
      requests.push({
        url: `https://s3.us.archive.org/${encodeURIComponent(cleanId)}/${enc}`,
        headers: { Authorization: `LOW ${keys.accessKey}:${keys.secretKey}` },
        fileHint: rawFileName
      });
    }
  }

  if (!rawFileName && cleanId) {
    try {
      const metaResp = await fetchWithFetchTimeout(
        `https://archive.org/metadata/${encodeURIComponent(cleanId)}/files`,
        { headers: { "User-Agent": "AuditCriteriaVault/1.0" } },
        5000
      );
      if (metaResp.ok) {
        const metaJson: any = await metaResp.json().catch(() => null);
        const picked = pickBestArchiveFile(metaJson?.result || []);
        if (picked) {
          requests.push({
            url: `https://archive.org/download/${encodeURIComponent(cleanId)}/${encodeURIComponent(picked)}`,
            fileHint: picked
          });
        }
      }
    } catch {}
  }

  const tried = new Set<string>();
  for (const reqItem of requests) {
    if (tried.has(reqItem.url)) continue;
    tried.add(reqItem.url);
    try {
      const resp = await fetchWithFetchTimeout(
        reqItem.url,
        { headers: { "User-Agent": "AuditCriteriaVault/1.0", ...(reqItem.headers || {}) } },
        8000
      );
      const ct = (resp.headers.get("content-type") || "").toLowerCase();
      if (resp.ok && !ct.includes("text/html")) {
        const arrBuf = await resp.arrayBuffer();
        if (arrBuf.byteLength > 0 && arrBuf.byteLength <= 4.5 * 1024 * 1024) {
          return {
            base64: Buffer.from(arrBuf).toString("base64"),
            mimeType: detectMimeFromHint(ct, reqItem.fileHint || "")
          };
        }
      }
    } catch {}
  }

  return null;
};

export default async function handler(req: any, res: any) {
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS,PATCH,DELETE,POST,PUT");
  res.setHeader(
    "Access-Control-Allow-Headers",
    CORS_ALLOW_HEADERS
  );

  if (req.method === "OPTIONS") {
    res.status(200).end();
    return;
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  const auth = await requireAdminOrUploaderAuth(req, res);
  if (!auth) {
    return;
  }

  if (!auth.isAdmin) {
    const rl = checkRateLimit(req, `uploader_analyze:${auth.email}`, 60, 24 * 60 * 60 * 1000);
    if (!rl.allowed) {
      return res.status(429).json({
        success: false,
        isDailyLimit: true,
        error: `আপলোডারের দৈনিক AI বিশ্লেষণ সীমা (৬০টি) পূর্ণ হয়েছে। অনুগ্রহ করে ${Math.ceil(rl.retryAfterSec / 60)} মিনিট পর চেষ্টা করুন।`
      });
    }
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const { mode, fileBase64, fileName, mimeType, visualHash, pageVisualHashes, existingDocs, extractPageCue, candidateDoc, newDocMeta, docA, docB } = body;

    const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || process.env.GOOGLE_API_KEY;

    // Mode: Audit Two Existing Vault Documents (Admin Only)
    if (mode === "audit_vault_pair") {
      if (!auth.isAdmin) {
        return res.status(403).json({
          success: false,
          error: "অ্যাক্সেস অনুমোদিত নয়: ভল্ট অডিট শুধুমাত্র এডমিন করতে পারবেন।"
        });
      }
      if (!docA || !docB) {
        return res.status(400).json({
          success: false,
          checked: false,
          isClearAndLegible: false,
          isCertainExactDuplicate: false,
          confidence: "uncertain",
          error: "তুলনার জন্য দুটি ডকুমেন্ট প্রদান করা আবশ্যক।"
        });
      }

      if (!apiKey) {
        return res.status(200).json({
          success: false,
          checked: false,
          apiKeyMissing: true,
          isClearAndLegible: false,
          isCertainExactDuplicate: false,
          confidence: "uncertain",
          error: "GEMINI_API_KEY কনফিগার করা নেই।"
        });
      }

      const idA = extractCleanArchiveId(String(docA.archiveId || docA.archiveUrl || docA.downloadUrl || ""));
      const idB = extractCleanArchiveId(String(docB.archiveId || docB.archiveUrl || docB.downloadUrl || ""));
      const sameArchivePointer = Boolean(idA && idB && idA.toLowerCase() === idB.toLowerCase());

      const [fileA, fileB] = sameArchivePointer
        ? [await fetchExistingDocFromArchive(docA), null]
        : await Promise.all([fetchExistingDocFromArchive(docA), fetchExistingDocFromArchive(docB)]);

      if (!fileA || (!sameArchivePointer && !fileB)) {
        return res.status(200).json({
          success: true,
          checked: false,
          isClearAndLegible: false,
          isCertainExactDuplicate: false,
          confidence: "uncertain",
          reason: "ভল্টের এক বা উভয় মূল ফাইল Archive.org থেকে পড়া যায়নি।"
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { "User-Agent": "aistudio-build" } }
      });

      const auditModels = [
        { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 12000 },
        { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, timeoutMs: 14000 }
      ];

      if (sameArchivePointer) {
        const singleCheckPrompt = `আপনি বাংলাদেশ সরকারের অডিট ও প্রশাসনিক নথি যাচাই বিশেষজ্ঞ। ভল্টে দুটি ভিন্ন এন্ট্রি একই Archive.org ফাইলের সাথে যুক্ত রয়েছে:
- ১ম এন্ট্রি: "${String(docA.title || "")}"${docA.memoNo ? ` (স্মারক: ${docA.memoNo})` : ""}
- ২য় এন্ট্রি: "${String(docB.title || "")}"${docB.memoNo ? ` (স্মারক: ${docB.memoNo})` : ""}

সংযুক্ত ডকুমেন্ট ফাইলটি পড়ে দেখুন:
- ফাইলটির লেখা কি স্পষ্ট ও পাঠযোগ্য? ("isClearAndLegible": true/false)
- সংক্ষেপে বাংলায় কারণ ("reason") দিন।`;

        for (const cfg of auditModels) {
          try {
            const singleRes: any = await withTimeout(
              ai.models.generateContent({
                model: cfg.model,
                contents: [
                  {
                    role: "user",
                    parts: [
                      { inlineData: { data: fileA.base64, mimeType: fileA.mimeType } },
                      { text: singleCheckPrompt }
                    ]
                  }
                ],
                config: {
                  responseMimeType: "application/json",
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      isClearAndLegible: { type: Type.BOOLEAN },
                      reason: { type: Type.STRING }
                    },
                    required: ["isClearAndLegible", "reason"]
                  },
                  thinkingConfig: { thinkingLevel: cfg.thinkingLevel }
                }
              }),
              cfg.timeoutMs,
              `audit-vault-same-${cfg.model}`
            );

            const rawText = singleRes?.text || "";
            const parsedMatch = rawText.match(/\{[\s\S]*\}/);
            if (parsedMatch) {
              const parsed = JSON.parse(parsedMatch[0]);
              const legible = Boolean(parsed?.isClearAndLegible);
              return res.status(200).json({
                success: true,
                checked: true,
                isClearAndLegible: legible,
                isCertainExactDuplicate: legible,
                confidence: legible ? "certain" : "uncertain",
                reason: legible
                  ? `উভয় এন্ট্রি হুবহু একই মূল ফাইলের সাথে যুক্ত এবং লেখা স্পষ্ট। ${String(parsed?.reason || "").trim()}`.trim()
                  : String(parsed?.reason || "ফাইলটি অস্পষ্ট হওয়ায় নিশ্চিত হওয়া যায়নি।")
              });
            }
          } catch (err) {
            console.warn(`audit_vault_pair sameArchive failed (${cfg.model}):`, err);
          }
        }

        return res.status(200).json({
          success: true,
          checked: false,
          isClearAndLegible: false,
          isCertainExactDuplicate: false,
          confidence: "uncertain",
          reason: "এআই যাচাই সম্পূর্ণ করা যায়নি।"
        });
      }

      const auditPairPrompt = `আপনি বাংলাদেশ সরকারের অডিট ও প্রশাসনিক নথি যাচাই বিশেষজ্ঞ। ভল্টে সংরক্ষিত দুটি মূল ডকুমেন্ট ফাইল আপনাকে পাশাপাশি দেওয়া হয়েছে:
- ১ম নথি: শিরোনাম: "${String(docA.title || "")}"${docA.memoNo ? `, স্মারক: "${docA.memoNo}"` : ""}${docA.docDate ? `, তারিখ: ${docA.docDate}` : ""}
- ২য় নথি: শিরোনাম: "${String(docB.title || "")}"${docB.memoNo ? `, স্মারক: "${docB.memoNo}"` : ""}${docB.docDate ? `, তারিখ: ${docB.docDate}` : ""}

উভয় ফাইলের ভেতরের প্রকৃত লেখা, স্মারক নম্বর, তারিখ, অনুচ্ছেদ ও স্বাক্ষর অত্যন্ত সতর্কতার সাথে পড়ে নিচের শর্ত অনুযায়ী শুধুমাত্র JSON দিন:
১. "isClearAndLegible": উভয় নথির মূল লেখা ও তথ্য কি স্পষ্টভাবে পড়া যাচ্ছে? (কোনোটি অস্পষ্ট বা অপাঠ্য হলে অবশ্যই false দিন)।
২. "isCertainExactDuplicate": আপনি কি **১০০% নিশ্চিত** যে দুটি ফাইল **হুবহু একই ডকুমেন্ট অথবা একই পৃষ্ঠার অভিন্ন/পুনঃস্ক্যান কপি**?
   - **সতর্কতা (অত্যন্ত গুরুত্বপূর্ণ):** যদি এগুলো একই সার্কুলারের **দুটি ভিন্ন পৃষ্ঠা** (যেমন ১ম পাতা বনাম ২য় পাতা বা ভিন্ন অনুচ্ছেদ/পৃষ্ঠা নম্বর), অথবা ভিন্ন তারিখ/ভিন্ন স্মারকের নথি, অথবা সংশোধনী/পরিপূরক আদেশ হয়, কিংবা সামান্যতম সন্দেহও থাকে তবে অবশ্যই **false** দিন।
   - শুধুমাত্র দুটি নথিই স্পষ্ট এবং এআই সম্পূর্ণ নিশ্চিতভাবে প্রমাণ পায় যে উভয় ফাইল হুবহু একই ডকুমেন্ট/একই পাতার কপি—তখনই **true** দিন।
৩. "confidence": নিশ্চিত প্রমাণ পেলে "certain", সামান্যতম সন্দেহ বা অস্পষ্টতা থাকলে "uncertain" দিন।
৪. "reason": বাংলায় সুনির্দিষ্ট প্রমাণ লিখুন (যেমন: উভয় নথিতে থাকা স্মারক নম্বর, তারিখ ও মূল নির্দেশনা/পৃষ্ঠার হুবহু মিল বা পার্থক্য)।`;

      for (const cfg of auditModels) {
        try {
          const auditRes: any = await withTimeout(
            ai.models.generateContent({
              model: cfg.model,
              contents: [
                {
                  role: "user",
                  parts: [
                    { inlineData: { data: fileA.base64, mimeType: fileA.mimeType } },
                    { inlineData: { data: fileB!.base64, mimeType: fileB!.mimeType } },
                    { text: auditPairPrompt }
                  ]
                }
              ],
              config: {
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    isClearAndLegible: { type: Type.BOOLEAN },
                    isCertainExactDuplicate: { type: Type.BOOLEAN },
                    confidence: { type: Type.STRING },
                    reason: { type: Type.STRING }
                  },
                  required: ["isClearAndLegible", "isCertainExactDuplicate", "confidence", "reason"]
                },
                thinkingConfig: { thinkingLevel: cfg.thinkingLevel }
              }
            }),
            cfg.timeoutMs,
            `audit-vault-pair-${cfg.model}`
          );

          const rawText = auditRes?.text || "";
          const parsedMatch = rawText.match(/\{[\s\S]*\}/);
          if (parsedMatch) {
            const parsed = JSON.parse(parsedMatch[0]);
            const isClearAndLegible = Boolean(parsed?.isClearAndLegible);
            const confidence = String(parsed?.confidence || "").toLowerCase() === "certain" ? "certain" : "uncertain";
            const isCertainExactDuplicate = Boolean(
              isClearAndLegible && parsed?.isCertainExactDuplicate && confidence === "certain"
            );
            return res.status(200).json({
              success: true,
              checked: true,
              isClearAndLegible,
              isCertainExactDuplicate,
              confidence: isCertainExactDuplicate ? "certain" : "uncertain",
              reason: String(parsed?.reason || "").trim()
            });
          }
        } catch (err) {
          console.warn(`audit_vault_pair failed (${cfg.model}):`, err);
        }
      }

      return res.status(200).json({
        success: true,
        checked: false,
        isClearAndLegible: false,
        isCertainExactDuplicate: false,
        confidence: "uncertain",
        reason: "এআই যাচাই সময়সীমার মধ্যে সম্পন্ন করা যায়নি।"
      });
    }

    // Step 3 Mode: Deep Side-by-Side Original File Comparison for Borderline Duplicates
    if (mode === "deep_compare") {
      if (!apiKey || !fileBase64 || !candidateDoc) {
        return res.status(200).json({ success: true, checked: false, duplicateMatch: null });
      }

      const rawNewBase64 = String(fileBase64).includes(",") ? String(fileBase64).split(",")[1] : String(fileBase64);
      const newMime = detectMimeFromHint(String(mimeType || ""), String(fileName || ""));
      const oldFile = await fetchExistingDocFromArchive(candidateDoc);

      if (!oldFile) {
        return res.status(200).json({ success: true, checked: false, duplicateMatch: null });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { "User-Agent": "aistudio-build" } }
      });

      const candidatePage =
        Number(candidateDoc.matchedPageNumber) > 0 ? Math.trunc(Number(candidateDoc.matchedPageNumber)) : null;
      const incomingPage =
        Number(candidateDoc.incomingPageNumber) > 0 ? Math.trunc(Number(candidateDoc.incomingPageNumber)) : null;

      const comparePrompt = `আপনি বাংলাদেশ সরকারের অডিট ও প্রশাসনিক নথি যাচাই বিশেষজ্ঞ। এখানে আপনাকে দুটি মূল ডকুমেন্ট ফাইল দেওয়া হয়েছে:
- ১ম ফাইল: নতুন আপলোডকৃত ডকুমেন্ট (${newDocMeta?.title ? `শিরোনাম: "${newDocMeta.title}"` : "নতুন ফাইল"}${newDocMeta?.memoNo ? `, স্মারক: "${newDocMeta.memoNo}"` : ""}${newDocMeta?.docDate ? `, তারিখ: ${newDocMeta.docDate}` : ""}${incomingPage ? `, সন্দেহজনক পাতা নং: ${incomingPage}` : ""})।
- ২য় ফাইল: ভল্টে পূর্বে সংরক্ষিত নথি (শিরোনাম: "${String(candidateDoc.title || "")}"${candidateDoc.memoNo ? `, স্মারক: "${candidateDoc.memoNo}"` : ""}${candidateDoc.docDate ? `, তারিখ: ${candidateDoc.docDate}` : ""}${candidatePage ? `, সন্দেহজনক পাতা নং: ${candidatePage}` : ""})।${
        candidatePage
          ? `\n\nবিশেষ নির্দেশনা: ২য় ফাইলটি বহু-পৃষ্ঠার PDF হলে অবশ্যই এর ${candidatePage} নম্বর পাতাটি (এবং কাছাকাছি পাতাগুলো) মনোযোগ দিয়ে দেখে ১ম ফাইলের সাথে মিলিয়ে দেখুন।`
          : ""
      }

উভয় ফাইলের ভেতরের প্রকৃত লেখা, স্মারক নম্বর, তারিখ, অনুচ্ছেদ, দফা ও মূল সিদ্ধান্ত সরাসরি পড়ে তুলনা করুন এবং শুধুমাত্র JSON দিন:
- যদি ১ম ফাইলটি সামান্য বাঁকা ছবি (tilted mobile photo), ক্রপ করা অংশ, জুম করা স্ক্যান বা অস্পষ্ট/কম্প্রেসড হয়েও মূলত ২য় ফাইলের (বা তার ভেতরের কোনো একটি নির্দিষ্ট পাতার) **হুবহু একই সার্কুলার/গেজেট/আদেশ বা একই পৃষ্ঠার কপি** হয়, তবে "isSameDocument": true দিন, মিলে যাওয়া পাতা নম্বর জানা থাকলে "matchedPageNumber" পূর্ণসংখ্যায় দিন, এবং "reason"-এ বাংলায় সুনির্দিষ্ট প্রমাণ উল্লেখ করুন।
- যদি এগুলো **আলাদা সার্কুলার**, ভিন্ন স্মারক/ভিন্ন তারিখের নথি, সংশোধনী/বাতিল আদেশ বা **একই সার্কুলারের দুটি ভিন্ন পৃষ্ঠা** (ভিন্ন দফা/অনুচ্ছেদ) হয় তবে "isSameDocument": false দিন।`;

      const compareModels = [
        { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 10000 },
        { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, timeoutMs: 11000 }
      ];

      for (const cfg of compareModels) {
        try {
          const cmpRes: any = await withTimeout(
            ai.models.generateContent({
              model: cfg.model,
              contents: [
                {
                  role: "user",
                  parts: [
                    { inlineData: { data: rawNewBase64, mimeType: newMime } },
                    { inlineData: { data: oldFile.base64, mimeType: oldFile.mimeType } },
                    { text: comparePrompt }
                  ]
                }
              ],
              config: {
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    isSameDocument: { type: Type.BOOLEAN },
                    matchedPageNumber: { type: Type.INTEGER },
                    reason: { type: Type.STRING }
                  },
                  required: ["isSameDocument", "reason"]
                },
                thinkingConfig: { thinkingLevel: cfg.thinkingLevel }
              }
            }),
            cfg.timeoutMs,
            `deep-compare-${cfg.model}`
          );

          const rawText = cmpRes?.text || "";
          const parsedMatch = rawText.match(/\{[\s\S]*\}/);
          if (parsedMatch) {
            const parsed = JSON.parse(parsedMatch[0]);
            if (parsed?.isSameDocument) {
              const resolvedMatchedPage =
                Number.isInteger(parsed?.matchedPageNumber) && parsed.matchedPageNumber > 0
                  ? parsed.matchedPageNumber
                  : candidatePage || undefined;
              const resolvedIncomingPage = incomingPage || undefined;
              const pageNote = resolvedMatchedPage
                ? `এই পেজটি পূর্বেই “${String(candidateDoc.title || "")}”-এর ${toBnDigitsServer(resolvedMatchedPage)} নম্বর পেজে পাওয়া গেছে — `
                : "";
              return res.status(200).json({
                success: true,
                checked: true,
                duplicateMatch: {
                  isDuplicate: true,
                  matchedId: candidateDoc.id ? String(candidateDoc.id) : undefined,
                  matchedTitle: String(candidateDoc.title || ""),
                  matchedMemoNo: candidateDoc.memoNo ? String(candidateDoc.memoNo) : undefined,
                  matchedDocDate: candidateDoc.docDate ? String(candidateDoc.docDate) : undefined,
                  location: candidateDoc.location === "pending" ? "pending" : "vault",
                  ...(resolvedMatchedPage ? { matchedPageNumber: resolvedMatchedPage } : {}),
                  ...(candidateDoc.matchedTotalPages ? { matchedTotalPages: Number(candidateDoc.matchedTotalPages) } : {}),
                  ...(resolvedIncomingPage ? { incomingPageNumber: resolvedIncomingPage } : {}),
                  reason: `🔬 মূল ফাইল যাচাই: ${pageNote}${String(parsed.reason || "উভয় নথির মূল লেখা সরাসরি পড়ে একই ডকুমেন্ট হিসেবে নিশ্চিত হওয়া গেছে।").trim()}`
                }
              });
            }
            return res.status(200).json({ success: true, checked: true, duplicateMatch: null });
          }
        } catch (err) {
          console.warn(`deep_compare failed (${cfg.model}):`, err);
        }
      }

      return res.status(200).json({ success: true, checked: false, duplicateMatch: null });
    }

    const shouldExtractPageCue = Boolean(extractPageCue);

    if (!fileBase64) {
      return res.status(400).json({
        success: false,
        error: "ফাইল ডেটা (fileBase64) প্রদান করা আবশ্যক"
      });
    }

    const cleanFileName = (fileName || `document_${Date.now()}.pdf`).trim();
    const rawBase64 = fileBase64.includes(",") ? fileBase64.split(",")[1] : fileBase64;
    const incomingFileHash = crypto.createHash("sha256").update(Buffer.from(rawBase64, "base64")).digest("hex");

    let detectedMime = mimeType;
    if (!detectedMime) {
      if (cleanFileName.toLowerCase().endsWith(".pdf")) detectedMime = "application/pdf";
      else if (cleanFileName.toLowerCase().endsWith(".png")) detectedMime = "image/png";
      else if (cleanFileName.toLowerCase().endsWith(".webp")) detectedMime = "image/webp";
      else detectedMime = "image/jpeg";
    }

    if (!apiKey) {
      console.warn("GEMINI_API_KEY is not configured in Vercel environment variables");
      return res.status(200).json({
        success: false,
        isAiAnalyzed: false,
        apiKeyMissing: true,
        error: "GEMINI_API_KEY কনফিগার করা নেই। Vercel Environment Variables-এ GEMINI_API_KEY যুক্ত করুন।",
        data: {
          title: "",
          category: "সার্কুলার",
          authority: "গণপ্রজাতন্ত্রী বাংলাদেশ সরকার",
          memoNo: "",
          docDate: "",
          description: ""
        }
      });
    }

    // Accept all incoming existing docs for whole-vault rule/fuzzy check; pass top 50 in initial vision prompt for speed
    const incomingVisualHash = String(visualHash || "").trim().toLowerCase().slice(0, 64);
    const incomingPageHashes: string[] =
      Array.isArray(pageVisualHashes) && pageVisualHashes.some((h: any) => Boolean(String(h || "").trim()))
        ? pageVisualHashes.slice(0, 200).map((h: any) => {
            const clean = String(h || "").trim().toLowerCase().slice(0, 64);
            return /^[0-9a-f]{16,64}$/.test(clean) ? clean : "";
          })
        : incomingVisualHash
        ? [incomingVisualHash]
        : [];
    const allNormalizedExisting = Array.isArray(existingDocs)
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
            location: d.location === "pending" ? "pending" : "vault"
          }))
      : [];

    const promptExisting = allNormalizedExisting.slice(0, 50);

    const existingListBlock =
      promptExisting.length > 0
        ? `\n\nপূর্ববর্তী আপলোডকৃত নথির তালিকা (মিল যাচাইয়ের জন্য):\n${promptExisting
            .map(
              (d) =>
                `[${d.idx}] শিরোনাম: "${d.title}"${d.memoNo ? ` | স্মারক: "${d.memoNo}"` : ""}${d.docDate ? ` | তারিখ: ${d.docDate}` : ""}${d.authority ? ` | কর্তৃপক্ষ: "${d.authority}"` : ""}${d.description ? ` | সারসংক্ষেপ: "${d.description}"` : ""}`
            )
            .join("\n")}`
        : "";

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });

    const prompt = `আপনি একজন সিনিয়র সরকারি কর্মকর্তা এবং অডিট ও জনপ্রশাসন বিশেষজ্ঞ। এই সার্কুলার/গেজেট/আদেশ/ডকুমেন্টটি (ছবি বা PDF) খুব সতর্কতার সাথে পড়ে ও OCR বিশ্লেষণ করে নিচের ফিল্ডগুলোর তথ্য খাঁটি বাংলায় উদ্ধার করুন:

১. "title": ফাইলের ভেতরে "বিষয়:" (Subject) অংশে যা লেখা আছে তার প্রমিত ও স্পষ্ট বাংলা শিরোনাম। মূল ডকুমেন্ট বা Subject ইংরেজিতে লেখা থাকলেও শিরোনামটি পুরোটা ইংরেজিতে না রেখে অবশ্যই অর্থপূর্ণ পূর্ণাঙ্গ বাংলায় অনুবাদ করে লিখবেন (প্রয়োজনে মূল সংক্ষিপ্ত কোড বা পরিভাষা যেমন BRPD, FEPD, SRO বন্ধনীর ভেতরে রাখতে পারেন)। ফাইলের নাম (যেমন: WhatsApp Image... বা CamScanner... ইত্যাদি) কোনোভাবেই শিরোনাম হবে না। ভেতরে বিষয় না থাকলে ডকুমেন্টের মূল বক্তব্যের ওপর ভিত্তি করে সংক্ষেপে মার্জিত বাংলা শিরোনাম দিন।
২. "category": ডকুমেন্টের ধরণ অনুযায়ী শুধুমাত্র যেকোনো একটি লিখুন: "সার্কুলার", "প্রজ্ঞাপন", "অফিস আদেশ", "গেজেট", "নীতিমালা" অথবা "অন্যান্য"।
৩. "authority": কোন মন্ত্রণালয়, বিভাগ, অধিদপ্তর বা কর্তৃপক্ষ এটি জারি করেছে (বাংলায়, যেমন: "অর্থ বিভাগ, অর্থ মন্ত্রণালয়", "বাংলাদেশ ব্যাংক", "জনপ্রশাসন মন্ত্রণালয়" ইত্যাদি)।
৪. "memoNo": ডকুমেন্টের ওপরে, কোণায় বা শিরোনামের অংশে থাকা প্রকৃত স্মারক নম্বর / সার্কুলার নং / প্রজ্ঞাপন নং / অফিস আদেশ নং / পরিপত্র নং / পত্র নং / নথি নং / গেজেট নং / Circular No. / Memo No. / Ref No. (বাংলা বা ইংরেজি যেভাবে লেখা আছে হুবহু দিন; ডকুমেন্টে না থাকলে খালি স্ট্রিং "" দিন)।
৫. "docDate": ডকুমেন্টের ভেতরে লিখিত জারির তারিখ / স্বাক্ষরের তারিখ / প্রকাশের তারিখ (ওপরে 'তারিখ:' অংশে বা স্বাক্ষরের নিচে থাকা বাংলা বা ইংরেজি তারিখ পড়ে অবশ্যই YYYY-MM-DD ইংরেজি ফরম্যাটে দিন, যেমন: 2024-08-10; ডকুমেন্টের ভেতরে কোনো তারিখ পড়া না গেলে খালি স্ট্রিং "" দিন, আজকের তারিখ অনুমান করে বসাবেন না)।
৬. "description": সার্কুলারের মূল সিদ্ধান্তের সংক্ষিপ্ত ১-২ লাইনের বাংলা সারসংক্ষেপ।
৭. "tags": বাংলা ও ইংরেজি উভয় ভাষায় সার্চ করার সুবিধার্থে কমা দিয়ে ৫–৮টি গুরুত্বপূর্ণ কীওয়ার্ড (যেমন মূল ইংরেজি শব্দ, দপ্তর, নীতি/বিষয় ও সাল)।
৮. "contentSignature": ডকুমেন্টের ভেতর থেকে ৫ থেকে ৮টি অতি স্বতন্ত্র ও বিরল মূল শব্দ/সংখ্যা বা কীওয়ার্ডের একটি অ্যারে দিন (যেমন: নির্দিষ্ট বিধি/ধারা নম্বর, জিও নম্বর, সুনির্দিষ্ট ভাতার হার/টাকার অঙ্ক, পদবি বা প্রতিষ্ঠানের নাম)। "সরকারি", "সার্কুলার", "বিষয়" জাতীয় সাধারণ শব্দ বাদ দিন।${
      promptExisting.length > 0
        ? `
৯. "duplicateMatch": সংযুক্ত ডকুমেন্টটির ভেতরের মূল লেখা, বিষয়বস্তু, স্মারক নম্বর ও তারিখ নিচের "পূর্ববর্তী আপলোডকৃত নথির তালিকা"-র সাথে গভীরভাবে তুলনা করুন। ফাইল নাম বা শিরোনাম ভিন্ন হলেও যদি দেখেন এটি মূলত একই সার্কুলার/গেজেট/আদেশ (যেমন: একই স্মারক ও তারিখ, অথবা একই বিষয়বস্তু ও সিদ্ধান্তের হুবহু বা প্রায় এক নথি), তবে "isDuplicate": true দিন, তালিকার সঠিক index নম্বর "matchedIndex"-এ দিন এবং বাংলায় সংক্ষেপে কারণ ("reason") লিখুন। আর যদি এটি আলাদা/নতুন কোনো সার্কুলার বা ভিন্ন তারিখের/ভিন্ন বিষয়ের আদেশ হয়, তবে "isDuplicate": false ও "matchedIndex": null দিন।`
        : ""
    }${
      shouldExtractPageCue
        ? `
${promptExisting.length > 0 ? "১০" : "৯"}. "pageCue": যেহেতু এটি একটি ধারাবাহিক সার্কুলারের একটি নির্দিষ্ট পৃষ্ঠা, তাই পাতাটির সিরিয়াল/মিসিং যাচাইয়ের জন্য নিচের তথ্যগুলো নিখুঁতভাবে দিন:
  - "printedPageLabel": পাতার ওপরে, নিচে বা কোণায় মুদ্রিত বা লেখা পৃষ্ঠা নম্বর হুবহু (যেমন: "২", "Page 3 of 10", "পৃষ্ঠা-৪", "- ৫ -")। লেখা না থাকলে "" দিন (ফাইলের নাম বা অনুমান বসাবেন না)।
  - "printedPageNumber": উপরের মুদ্রিত পৃষ্ঠা নম্বর থেকে প্রাপ্ত ইংরেজি পূর্ণসংখ্যা (যেমন 2, 3, 4); না থাকলে null দিন।
  - "totalPrintedPages": যদি "Page 3 of 10" বা "পৃষ্ঠা ৩/১০"-এর মতো মোট পৃষ্ঠা লেখা থাকে তবে সেই সংখ্যাটি (যেমন 10), নতুবা null।
  - "openingSnippet": এই পাতার মূল লেখার একেবারে শুরুর ১–২ লাইন বা প্রথম ধারা/অনুচ্ছেদ নম্বর (সর্বোচ্চ ১৮০ অক্ষর, হুবহু)।
  - "closingSnippet": এই পাতার মূল লেখার একেবারে শেষের ১–২ লাইন বা শেষ ধারা/স্বাক্ষর লাইন (সর্বোচ্চ ১৮০ অক্ষর, হুবহু)।
  - "hasOfficialHeader": পাতার শুরুতে মূল সার্কুলারের হেডার/স্মারক/তারিখ/বিষয় থাকলে true, নতুবা false।
  - "hasOfficialClosing": পাতার শেষে স্বাক্ষর/সিল/বিতরণ/অনুলিপি অংশ থাকলে true, নতুবা false।`
        : ""
    }${existingListBlock}

শুধুমাত্র একটি ভ্যালিড JSON অবজেক্ট আউটপুট দিন:
{
  "title": "...",
  "category": "...",
  "authority": "...",
  "memoNo": "...",
  "docDate": "...",
  "description": "...",
  "tags": "...",
  "contentSignature": ["...", "..."]${
    promptExisting.length > 0
      ? `,
  "duplicateMatch": {
    "isDuplicate": false,
    "matchedIndex": null,
    "reason": ""
  }`
      : ""
  }${
    shouldExtractPageCue
      ? `,
  "pageCue": {
    "printedPageLabel": "",
    "printedPageNumber": null,
    "totalPrintedPages": null,
    "openingSnippet": "",
    "closingSnippet": "",
    "hasOfficialHeader": false,
    "hasOfficialClosing": false
  }`
      : ""
  }
}`;

    const modelConfigs = [
      { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 9500 },
      { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, timeoutMs: 11500 }
    ];

    let result: any = null;
    let lastError: any = null;

    for (const cfg of modelConfigs) {
      try {
        result = await withTimeout(
          ai.models.generateContent({
            model: cfg.model,
            contents: [
              {
                role: "user",
                parts: [
                  { inlineData: { data: rawBase64, mimeType: detectedMime } },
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
        if (result && result.text) {
          break;
        }
      } catch (err: any) {
        lastError = err;
        console.warn(`Model ${cfg.model} failed, falling back:`, err?.message || err);
      }
    }

    if (!result || !result.text) {
      throw lastError || new Error("সকল জেমিনি মডেল বর্তমানে ব্যস্ত বা সময়সীমা অতিক্রম করেছে। অনুগ্রহ করে কয়েক সেকেন্ড পর আবার চেষ্টা করুন।");
    }

    const rawText = result.text || "";
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    let parsedData: any = {};
    if (jsonMatch) {
      try {
        parsedData = JSON.parse(jsonMatch[0]);
      } catch (e) {
        console.warn("Error parsing Gemini JSON response:", e);
      }
    }

    let category = parsedData.category || "সার্কুলার";
    const validCategories = ["সার্কুলার", "অফিস আদেশ", "গেজেট", "প্রজ্ঞাপন", "নীতিমালা", "অন্যান্য"];
    if (!validCategories.includes(category)) {
      if (category.includes("আদেশ")) category = "অফিস আদেশ";
      else if (category.includes("গেজেট")) category = "গেজেট";
      else if (category.includes("প্রজ্ঞাপন")) category = "প্রজ্ঞাপন";
      else category = "সার্কুলার";
    }

    const title = parsedData.title && parsedData.title.trim() &&
      !parsedData.title.toLowerCase().includes("whatsapp image") &&
      !parsedData.title.toLowerCase().includes("camscanner")
        ? parsedData.title.trim()
        : "সরকারি সার্কুলার / আদেশ";

    const responseData = {
      title,
      category,
      authority: parsedData.authority?.trim() || "গণপ্রজাতন্ত্রী বাংলাদেশ সরকার",
      memoNo: normalizeExtractedMemoNo(parsedData.memoNo),
      docDate: normalizeExtractedDocDate(parsedData.docDate),
      description: parsedData.description?.trim() || "",
      tags: typeof parsedData.tags === "string" && parsedData.tags.trim() ? parsedData.tags.trim().slice(0, 260) : category,
      contentSignature: cleanContentSignature(parsedData.contentSignature)
    };

    let duplicateMatch: any = null;
    const rawDup = parsedData.duplicateMatch;
    if (rawDup && rawDup.isDuplicate && typeof rawDup.matchedIndex === "number") {
      const matched = promptExisting[rawDup.matchedIndex];
      if (matched && !hasConflictingPartTags(responseData.title, matched.title)) {
        duplicateMatch = {
          isDuplicate: true,
          matchedId: matched.id,
          matchedTitle: matched.title,
          matchedMemoNo: matched.memoNo,
          matchedDocDate: matched.docDate,
          location: matched.location,
          reason: String(rawDup.reason || "ডকুমেন্টের ভেতরের বিষয়বস্তু পূর্ববর্তী নথির সাথে মিলে গেছে।").trim()
        };
      }
    }

    // Full-Vault Normalized Hash, Visual Hash, Canonical Memo & Short/Fuzzy Title Check across all docs
    if (!duplicateMatch && allNormalizedExisting.length > 0) {
      const extractedNormMemo = normalizeMemoKey(responseData.memoNo);
      const extractedCanonDigits = extractCanonicalMemoDigits(responseData.memoNo);
      const extractedNormDate = normalizeExtractedDocDate(responseData.docDate);
      const normShortRespTitle = convertBnDigitsToEn(responseData.title || "")
        .replace(/\[অংশ\s*[0-9]+\s*\/\s*[0-9]+\]/gi, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();

      for (const item of allNormalizedExisting) {
        if (hasConflictingPartTags(responseData.title, item.title)) continue;

        if (incomingFileHash && item.fileHash && item.fileHash === incomingFileHash) {
          duplicateMatch = {
            isDuplicate: true,
            matchedId: item.id,
            matchedTitle: item.title,
            matchedMemoNo: item.memoNo,
            matchedDocDate: item.docDate,
            location: item.location,
            similarityPercent: 100,
            matchSource: "file_hash",
            reason: "মূল ফাইলের ডিজিটাল ফিঙ্গারপ্রিন্ট (SHA-256) পূর্ববর্তী নথির সাথে শতভাগ মিলে গেছে।"
          };
          break;
        }

        if (incomingPageHashes.length > 0 && (item.visualHash || (item.pageVisualHashes && item.pageVisualHashes.some(Boolean)))) {
          const vis = findBestVisualPageMatchServer(incomingPageHashes, item);
          if (vis.sim >= 0.92) {
            const pct = Math.round(vis.sim * 100);
            duplicateMatch = {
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
                incomingTotalPages: incomingPageHashes.length,
                incomingPageNumber: vis.incomingPageNumber,
                similarityPercent: pct
              })
            };
            break;
          }
        }

        const itemNormMemo = normalizeMemoKey(item.memoNo);
        const itemNormDate = normalizeExtractedDocDate(item.docDate);
        const conflictingDate = Boolean(extractedNormDate && itemNormDate && extractedNormDate !== itemNormDate);

        if (extractedNormMemo && extractedNormMemo.length >= 5 && itemNormMemo && itemNormMemo === extractedNormMemo) {
          duplicateMatch = {
            isDuplicate: true,
            matchedId: item.id,
            matchedTitle: item.title,
            matchedMemoNo: item.memoNo,
            matchedDocDate: item.docDate,
            location: item.location,
            similarityPercent: 99,
            matchSource: "memo_no",
            reason: `স্মারক নম্বর (${item.memoNo}) পূর্ববর্তী নথির সাথে মিলে গেছে।`
          };
          break;
        }

        if (
          !conflictingDate &&
          extractedCanonDigits &&
          extractedCanonDigits.length >= 8 &&
          item.canonicalMemoDigits &&
          extractedCanonDigits === item.canonicalMemoDigits
        ) {
          duplicateMatch = {
            isDuplicate: true,
            matchedId: item.id,
            matchedTitle: item.title,
            matchedMemoNo: item.memoNo,
            matchedDocDate: item.docDate,
            location: item.location,
            similarityPercent: 98,
            matchSource: "canonical_memo",
            reason: `স্মারক নম্বরের মূল সংখ্যা (${item.memoNo}) পূর্ববর্তী নথির সাথে মিলে গেছে।`
          };
          break;
        }

        const conflictingMemo = Boolean(
          extractedNormMemo && itemNormMemo && extractedNormMemo.length >= 6 && itemNormMemo.length >= 6 && extractedNormMemo !== itemNormMemo
        );
        if (conflictingMemo || conflictingDate) continue;

        const normShortItemTitle = convertBnDigitsToEn(item.title || "")
          .replace(/\[অংশ\s*[0-9]+\s*\/\s*[0-9]+\]/gi, " ")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
        const exactShortMatch = Boolean(normShortRespTitle && normShortItemTitle && normShortRespTitle === normShortItemTitle);
        const titleSim = computeFuzzyTitleScore(responseData.title, item.title);
        if (exactShortMatch || titleSim >= 0.9) {
          duplicateMatch = {
            isDuplicate: true,
            matchedId: item.id,
            matchedTitle: item.title,
            matchedMemoNo: item.memoNo,
            matchedDocDate: item.docDate,
            location: item.location,
            similarityPercent: exactShortMatch ? 100 : Math.round(titleSim * 100),
            reason: `ডকুমেন্টের মূল বিষয়/শিরোনাম পূর্ববর্তী নথির সাথে প্রায় হুবহু মিলে গেছে।`
          };
          break;
        }
      }
    }

    let pageCue: any = undefined;
    if (shouldExtractPageCue && parsedData.pageCue && typeof parsedData.pageCue === "object") {
      const rawCue = parsedData.pageCue;
      const toOptInt = (v: any): number | null => {
        if (typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 2000) return v;
        if (typeof v === "string") {
          const n = Number(convertBnDigitsToEn(v).trim());
          if (Number.isInteger(n) && n > 0 && n <= 2000) return n;
        }
        return null;
      };
      pageCue = {
        printedPageLabel: typeof rawCue.printedPageLabel === "string" ? rawCue.printedPageLabel.trim().slice(0, 60) : "",
        printedPageNumber: toOptInt(rawCue.printedPageNumber),
        totalPrintedPages: toOptInt(rawCue.totalPrintedPages),
        openingSnippet: typeof rawCue.openingSnippet === "string" ? rawCue.openingSnippet.trim().slice(0, 200) : "",
        closingSnippet: typeof rawCue.closingSnippet === "string" ? rawCue.closingSnippet.trim().slice(0, 200) : "",
        hasOfficialHeader: Boolean(rawCue.hasOfficialHeader),
        hasOfficialClosing: Boolean(rawCue.hasOfficialClosing)
      };
    }

    return res.status(200).json({
      success: true,
      isAiAnalyzed: true,
      data: responseData,
      duplicateMatch,
      ...(pageCue ? { pageCue } : {})
    });
  } catch (err: any) {
    console.error("Vercel analyze document error:", err);
    return res.status(500).json({
      success: false,
      error: err.message || "ডকুমেন্ট বিশ্লেষণ করতে সমস্যা হয়েছে।"
    });
  }
}
