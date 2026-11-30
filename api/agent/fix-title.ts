import fs from "fs";
import path from "path";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { requireAdminOrUploaderAuth, checkRateLimit, CORS_ALLOW_HEADERS } from "./_security.js";

interface ArchiveConfig {
  accessKey: string;
  secretKey: string;
}

const getArchiveKeys = (): ArchiveConfig => {
  const envAccess = process.env.ARCHIVE_ACCESS_KEY || "";
  const envSecret = process.env.ARCHIVE_SECRET_KEY || "";
  if (envAccess && envSecret) {
    return { accessKey: envAccess.trim(), secretKey: envSecret.trim() };
  }
  try {
    const configPath = path.join(process.cwd(), "archive_config.json");
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, "utf-8");
      const parsed = JSON.parse(raw);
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
    if (!name || skipPattern.test(name)) return false;
    return true;
  });

  if (candidates.length === 0) return "";

  const originalPreferred = candidates.find(
    (f) => f?.source === "original" && preferredExtPattern.test(String(f?.name || ""))
  );
  if (originalPreferred) return String(originalPreferred.name);

  const anyPreferred = candidates.find((f) => preferredExtPattern.test(String(f?.name || "")));
  if (anyPreferred) return String(anyPreferred.name);

  const anyOriginal = candidates.find((f) => f?.source === "original");
  return String((anyOriginal || candidates[0]).name || "");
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
  if (lowerFile.endsWith(".jpg") || lowerFile.endsWith(".jpeg")) return "image/jpeg";
  return lowerMime || "";
};

const fetchWithTimeout = async (url: string, init: RequestInit = {}, timeoutMs = 12000): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      redirect: "follow",
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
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

  const auth = await requireAdminOrUploaderAuth(req, res);
  if (!auth) {
    return;
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    if (!auth.isAdmin && body?.mode !== "verify_duplicate") {
      return res.status(403).json({
        success: false,
        error: "অ্যাক্সেস অনুমোদিত নয়: ভল্ট নথির শিরোনাম পরিবর্তন শুধুমাত্র এডমিন করতে পারবেন।"
      });
    }
    if (!auth.isAdmin) {
      const rl = checkRateLimit(req, `uploader_dupcheck:${auth.email}`, 60, 24 * 60 * 60 * 1000);
      if (!rl.allowed) {
        return res.status(429).json({
          success: false,
          error: "আপলোডারের দৈনিক ডুপ্লিকেট যাচাই সীমা পূর্ণ হয়েছে।"
        });
      }
    }
    const {
      mode,
      fileBase64,
      mimeType: providedMime,
      archiveId,
      fileName,
      downloadUrl,
      category,
      memoNo,
      authority,
      currentTitle,
      suggestedTitle,
      docDate,
      contentSignature,
      existingDocs,
      candidates
    } = body;

    const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      return res.status(200).json({
        success: false,
        apiKeyMissing: true,
        error: "GEMINI_API_KEY কনফিগার করা নেই। সার্ভার এনভায়রনমেন্ট সেটিংসে GEMINI_API_KEY যুক্ত করুন।"
      });
    }

    const extractPartTag = (t: string): string => {
      const m = String(t || "").match(/\[অংশ\s*([০-৯0-9]+)\s*\/\s*([০-৯0-9]+)\]/i);
      if (!m) return "";
      const toEn = (s: string) => s.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
      return `${toEn(m[1])}/${toEn(m[2])}`;
    };

    if (mode === "verify_duplicate") {
      const safeSuggestedTitle = String(suggestedTitle || "").trim();
      const candidateList = Array.isArray(candidates) ? candidates.slice(0, 15) : [];
      if (!safeSuggestedTitle || candidateList.length === 0) {
        return res.status(200).json({ success: true, duplicateMatch: null });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { "User-Agent": "aistudio-build" } }
      });

      const candidateText = candidateList
        .map((c: any, idx: number) => {
          const parts = [
            `[${idx}] শিরোনাম: ${String(c?.title || "").trim()}`,
            c?.memoNo ? `স্মারক: ${String(c.memoNo).trim()}` : "",
            c?.docDate ? `তারিখ: ${String(c.docDate).trim()}` : "",
            c?.authority ? `কর্তৃপক্ষ: ${String(c.authority).trim()}` : "",
            c?.contentSignature ? `মূল কীওয়ার্ড: ${String(c.contentSignature).trim()}` : ""
          ].filter(Boolean);
          return parts.join(" | ");
        })
        .join("\n");

      const verifyPrompt = `বর্তমান ডকুমেন্টের তথ্য:
- প্রস্তাবিত শিরোনাম: ${safeSuggestedTitle}
${currentTitle ? `- পূর্বের ফাইলনাম/শিরোনাম: ${String(currentTitle).trim()}\n` : ""}${memoNo ? `- স্মারক নম্বর: ${String(memoNo).trim()}\n` : ""}${docDate ? `- তারিখ: ${String(docDate).trim()}\n` : ""}${category ? `- ক্যাটাগরি: ${String(category).trim()}\n` : ""}${authority ? `- কর্তৃপক্ষ: ${String(authority).trim()}\n` : ""}${contentSignature ? `- মূল কীওয়ার্ড/সিগনেচার: ${String(contentSignature).trim()}\n` : ""}
ভল্টে পূর্বে সংরক্ষিত সম্ভাব্য নথিসমূহ:
${candidateText}

কঠোর যাচাই নিয়মাবলি:
১. বর্তমান ডকুমেন্ট এবং উপরের তালিকাভুক্ত কোনো একটি নথি যদি **একই সরকারি পরিপত্র/প্রজ্ঞাপন/অফিস আদেশ/গেজেট বা একই পাতা** হয় (শিরোনাম হুবহু না হলেও শব্দগত বা বিষয়বস্তুগতভাবে একই ডকুমেন্ট বোঝালে), তবেই "isDuplicate": true এবং সেই নথির ০-ভিত্তিক ইনডেক্স "matchedIndex"-এ দিন।
২. **ভুয়া ডুপ্লিকেট রোধ করুন**:
   - যদি বর্তমান নথি এবং প্রার্থীর শিরোনামে আলাদা অংশ নম্বর থাকে (যেমন [অংশ ১/৪] বনাম [অংশ ২/৪]), তাহলে তারা একই সার্কুলারের আলাদা পাতা — ডুপ্লিকেট নয় ("isDuplicate": false, "isBorderline": false)।
   - যদি উভয়ের স্মারক নম্বর স্পষ্টভাবে ভিন্ন হয় বা জারির তারিখ স্পষ্টভাবে আলাদা হয় বা একটি অপরটির সংশোধনী/বাতিল আদেশ হয়, তাহলে ডুপ্লিকেট নয় ("isDuplicate": false, "isBorderline": false)।
৩. যদি কেবল শিরোনাম ও বিষয়বস্তু দেখে কোনো একটি নথির সাথে বেশ সন্দেহজনক মিল মনে হয় কিন্তু স্মারক/তারিখ অস্পষ্ট থাকায় উভয় মূল ফাইল পড়ে দেখা দরকার বলে মনে হয়, তবে "isDuplicate": false, "isBorderline": true এবং সেই সন্দেহজনক নথির ইনডেক্স "borderlineIndex"-এ দিন।
৪. কোনো মিল বা সন্দেহ না থাকলে "isDuplicate": false, "matchedIndex": -1, "isBorderline": false, "borderlineIndex": -1 দিন।`;

      try {
        const verifyResult: any = await withTimeout(
          ai.models.generateContent({
            model: "gemini-3.1-flash-lite",
            contents: [{ role: "user", parts: [{ text: verifyPrompt }] }],
            config: {
              systemInstruction:
                "আপনি বাংলাদেশি সরকারি নথি ও সার্কুলার যাচাই বিশেষজ্ঞ। দুইটি শিরোনাম একই নথি নাকি আলাদা নথি বা সন্দেহজনক তা নির্ভুলভাবে তুলনা করে JSON দিন।",
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  isDuplicate: { type: Type.BOOLEAN },
                  matchedIndex: { type: Type.INTEGER },
                  isBorderline: { type: Type.BOOLEAN },
                  borderlineIndex: { type: Type.INTEGER },
                  reason: { type: Type.STRING }
                },
                required: ["isDuplicate", "matchedIndex", "reason"]
              },
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL }
            }
          }),
          10000,
          "verify-duplicate"
        );

        const verifyRaw = verifyResult?.text || "";
        const verifyMatch = verifyRaw.match(/\{[\s\S]*\}/);
        const verifyParsed = verifyMatch ? JSON.parse(verifyMatch[0]) : {};
        const matchedIdx = Number(verifyParsed?.matchedIndex);

        if (
          verifyParsed?.isDuplicate &&
          Number.isInteger(matchedIdx) &&
          matchedIdx >= 0 &&
          matchedIdx < candidateList.length
        ) {
          const matchedCandidate = candidateList[matchedIdx];
          const curPart = extractPartTag(String(currentTitle || ""));
          const matPart = extractPartTag(String(matchedCandidate?.title || ""));
          if (curPart && matPart && curPart !== matPart) {
            return res.status(200).json({ success: true, duplicateMatch: null });
          }

          return res.status(200).json({
            success: true,
            duplicateMatch: {
              isDuplicate: true,
              matchedId: matchedCandidate?.id ? String(matchedCandidate.id) : undefined,
              matchedTitle: String(matchedCandidate?.title || ""),
              matchedMemoNo: matchedCandidate?.memoNo ? String(matchedCandidate.memoNo) : undefined,
              matchedDocDate: matchedCandidate?.docDate ? String(matchedCandidate.docDate) : undefined,
              location: matchedCandidate?.location === "pending" ? "pending" : "vault",
              reason:
                String(verifyParsed?.reason || "").trim() ||
                "নতুন শিরোনাম ও বিষয়বস্তু ভল্টে পূর্বে সংরক্ষিত নথির সাথে মিল রয়েছে।"
            }
          });
        }

        const borderlineIdx = Number(verifyParsed?.borderlineIndex);
        if (
          verifyParsed?.isBorderline &&
          Number.isInteger(borderlineIdx) &&
          borderlineIdx >= 0 &&
          borderlineIdx < candidateList.length
        ) {
          const borderlineCandidate = candidateList[borderlineIdx];
          const curPart = extractPartTag(String(currentTitle || ""));
          const matPart = extractPartTag(String(borderlineCandidate?.title || ""));
          if (!(curPart && matPart && curPart !== matPart)) {
            return res.status(200).json({
              success: true,
              duplicateMatch: null,
              isBorderline: true,
              borderlineCandidate: {
                id: borderlineCandidate?.id ? String(borderlineCandidate.id) : undefined,
                title: String(borderlineCandidate?.title || ""),
                memoNo: borderlineCandidate?.memoNo ? String(borderlineCandidate.memoNo) : undefined,
                docDate: borderlineCandidate?.docDate ? String(borderlineCandidate.docDate) : undefined,
                archiveId: borderlineCandidate?.archiveId ? String(borderlineCandidate.archiveId) : undefined,
                archiveUrl: borderlineCandidate?.archiveUrl ? String(borderlineCandidate.archiveUrl) : undefined,
                downloadUrl: borderlineCandidate?.downloadUrl ? String(borderlineCandidate.downloadUrl) : undefined,
                originalFileName: borderlineCandidate?.originalFileName ? String(borderlineCandidate.originalFileName) : undefined,
                location: borderlineCandidate?.location === "pending" ? "pending" : "vault"
              }
            });
          }
        }
      } catch (verifyErr) {
        console.warn("verify_duplicate error:", verifyErr);
      }

      return res.status(200).json({ success: true, duplicateMatch: null, isBorderline: false });
    }

    let rawBase64 = "";
    let detectedMime = "";

    if (fileBase64 && typeof fileBase64 === "string") {
      if (fileBase64.startsWith("data:") && fileBase64.includes(";base64,")) {
        const mimeMatch = fileBase64.match(/^data:([^;]+);/i);
        rawBase64 = fileBase64.split(",")[1] || "";
        detectedMime = detectMimeFromHint(providedMime || (mimeMatch ? mimeMatch[1] : ""), fileName || "");
      } else {
        rawBase64 = fileBase64.includes(",") ? fileBase64.split(",")[1] : fileBase64;
        detectedMime = detectMimeFromHint(providedMime || "", fileName || "");
      }
    } else {
      const cleanId = extractCleanArchiveId(String(archiveId || downloadUrl || ""));
      const rawFileName = String(fileName || "").trim();
      const rawDownloadUrl = String(downloadUrl || "").trim();

      if (!cleanId && !rawDownloadUrl) {
        return res.status(400).json({
          success: false,
          error: "শিরোনাম তৈরির জন্য Archive.org আইডি বা ফাইল পাওয়া যায়নি।"
        });
      }

      const keys = getArchiveKeys();
      const attemptedUrls = new Set<string>();
      const candidateRequests: Array<{ url: string; headers?: Record<string, string>; fileHint?: string }> = [];

      if (rawDownloadUrl && /^https:\/\/(?:[a-z0-9-]+\.)*archive\.org\//i.test(rawDownloadUrl)) {
        candidateRequests.push({ url: rawDownloadUrl, fileHint: rawFileName || rawDownloadUrl.split("/").pop() });
      }

      if (cleanId && rawFileName) {
        const encodedName = encodeURIComponent(rawFileName);
        candidateRequests.push({
          url: `https://archive.org/download/${encodeURIComponent(cleanId)}/${encodedName}`,
          fileHint: rawFileName
        });
        if (keys.accessKey && keys.secretKey) {
          candidateRequests.push({
            url: `https://s3.us.archive.org/${encodeURIComponent(cleanId)}/${encodedName}`,
            headers: { Authorization: `LOW ${keys.accessKey}:${keys.secretKey}` },
            fileHint: rawFileName
          });
        }
      }

      let resolvedMetadataFile = "";
      const tryResolveFromMetadata = async () => {
        if (!cleanId || resolvedMetadataFile) return "";
        try {
          const metaResp = await fetchWithTimeout(
            `https://archive.org/metadata/${encodeURIComponent(cleanId)}/files`,
            { headers: { "User-Agent": "AuditCriteriaVault/1.0" } },
            6000
          );
          if (metaResp.ok) {
            const metaJson: any = await metaResp.json().catch(() => null);
            const picked = pickBestArchiveFile(metaJson?.result || []);
            if (picked) {
              resolvedMetadataFile = picked;
              return picked;
            }
          }
        } catch (e) {}
        return "";
      };

      if (!rawFileName && cleanId) {
        const picked = await tryResolveFromMetadata();
        if (picked) {
          candidateRequests.push({
            url: `https://archive.org/download/${encodeURIComponent(cleanId)}/${encodeURIComponent(picked)}`,
            fileHint: picked
          });
        }
      }

      let finalResp: Response | null = null;
      let finalFileHint = rawFileName || resolvedMetadataFile || "circular";

      for (const candidate of candidateRequests) {
        if (attemptedUrls.has(candidate.url)) continue;
        attemptedUrls.add(candidate.url);
        try {
          const resp = await fetchWithTimeout(
            candidate.url,
            {
              headers: {
                "User-Agent": "AuditCriteriaVault/1.0",
                ...(candidate.headers || {})
              }
            },
            10000
          );
          const contentType = (resp.headers.get("content-type") || "").toLowerCase();
          if (resp.ok && !contentType.includes("text/html")) {
            finalResp = resp;
            if (candidate.fileHint) finalFileHint = candidate.fileHint;
            break;
          }
        } catch (e) {}
      }

      if (!finalResp && cleanId && rawFileName) {
        const picked = await tryResolveFromMetadata();
        if (picked) {
          const fallbackUrl = `https://archive.org/download/${encodeURIComponent(cleanId)}/${encodeURIComponent(picked)}`;
          if (!attemptedUrls.has(fallbackUrl)) {
            try {
              const resp = await fetchWithTimeout(
                fallbackUrl,
                { headers: { "User-Agent": "AuditCriteriaVault/1.0" } },
                10000
              );
              const contentType = (resp.headers.get("content-type") || "").toLowerCase();
              if (resp.ok && !contentType.includes("text/html")) {
                finalResp = resp;
                finalFileHint = picked;
              }
            } catch (e) {}
          }
        }
      }

      if (!finalResp) {
        return res.status(404).json({
          success: false,
          error: "Archive.org থেকে ফাইলটি এখনো পাওয়া যায়নি (নতুন আপলোড হলে ইনডেক্স হতে ১–৩ মিনিট সময় লাগতে পারে)। কিছুক্ষণ পর পুনরায় চেষ্টা করুন।"
        });
      }

      const arrayBuffer = await finalResp.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (buffer.length === 0) {
        return res.status(422).json({
          success: false,
          error: "ফাইলটি খালি পাওয়া গেছে, তাই শিরোনাম তৈরি করা যায়নি।"
        });
      }
      if (buffer.length > 18 * 1024 * 1024) {
        return res.status(413).json({
          success: false,
          error: "ফাইলের আকার ১৮ MB-এর বেশি হওয়ায় এআই সরাসরি পড়তে পারছে না।"
        });
      }

      rawBase64 = buffer.toString("base64");
      detectedMime = detectMimeFromHint(finalResp.headers.get("content-type") || "", finalFileHint);
    }

    if (!rawBase64) {
      return res.status(400).json({
        success: false,
        error: "ডকুমেন্টের ফাইল ডেটা পাওয়া যায়নি।"
      });
    }

    if (!detectedMime || (!detectedMime.startsWith("image/") && detectedMime !== "application/pdf")) {
      return res.status(415).json({
        success: false,
        error: "এআই শুধুমাত্র PDF বা ছবি (JPG/PNG/WEBP) ফরম্যাটের ডকুমেন্ট পড়ে শিরোনাম ঠিক করতে পারে।"
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });

    const docContextHint = [
      category ? `ক্যাটাগরি: ${String(category).trim()}` : "",
      memoNo ? `স্মারক নম্বর: ${String(memoNo).trim()}` : "",
      authority ? `কর্তৃপক্ষ: ${String(authority).trim()}` : "",
      currentTitle ? `বর্তমান শিরোনাম: ${String(currentTitle).trim()}` : ""
    ]
      .filter(Boolean)
      .join(" | ");

    const safeExistingDocs = Array.isArray(existingDocs) ? existingDocs.slice(0, 40) : [];
    const existingDocsContext =
      safeExistingDocs.length > 0
        ? `\n\nভল্টে পূর্বে সংরক্ষিত নথির আংশিক তালিকা (ডুপ্লিকেট যাচাইয়ের জন্য):\n${safeExistingDocs
            .map((d: any, idx: number) => {
              const info = [
                `[${idx}] ${String(d?.title || "").trim()}`,
                d?.memoNo ? `স্মারক: ${String(d.memoNo).trim()}` : "",
                d?.docDate ? `তারিখ: ${String(d.docDate).trim()}` : ""
              ]
                .filter(Boolean)
                .join(" | ");
              return info;
            })
            .join("\n")}`
        : "";

    const systemInstruction = `আপনি একজন অভিজ্ঞ বাংলাদেশি সরকারি অডিট ও প্রশাসন বিশেষজ্ঞ। আপনার কাজ হলো সংযুক্ত সরকারি সার্কুলার, প্রজ্ঞাপন, অফিস আদেশ, আইন বা গেজেটের পাতা মনোযোগ দিয়ে পড়ে ডকুমেন্টটির বিষয়বস্তুর সাথে ১০০% সামঞ্জস্যপূর্ণ একটি স্পষ্ট, সংক্ষিপ্ত ও প্রমিত বাংলা শিরোনাম (Title) তৈরি করা, এবং প্রয়োজনে স্মারক নম্বর/তারিখ ও ডুপ্লিকেট তথ্য নির্ভুলভাবে শনাক্ত করা।

কঠোর নিয়মাবলি:
১. **ডকুমেন্ট পড়ে শিরোনাম**: ডকুমেন্টের 'বিষয়', আইনের ধারা/অধ্যায়, প্রজ্ঞাপন/গেজেটের মূল বিষয় বা সিদ্ধান্ত সরাসরি পড়ে সেখান থেকে একটি যথাযথ দাপ্তরিক বাংলা শিরোনাম লিখুন (সাধারণত ৬ থেকে ১৮ শব্দের মধ্যে, যেন দেখলেই বোঝা যায় নথিটি কী বিষয়ে)।
২. **অপ্রাসঙ্গিক সংখ্যা/ফাইলনাম বর্জন**: কোনো সংখ্যা, তারিখ-কোড, হিজিবিজি ক্যামেরা বা হোয়াটসঅ্যাপ ফাইলনাম (যেমন 20261117... বা IMG_...) কখনোই শিরোনামে রাখবেন না।
৩. **অনুমান নিষিদ্ধ**: ডকুমেন্টটি সম্পূর্ণ অপাঠ্য/ঝাপসা হলে "isUnclear": true দিন এবং "unclearNote"-এ বাংলায় কারণ লিখুন। আর পড়া গেলে "isUnclear": false দিয়ে সরাসরি উপযুক্ত বাংলা "title" দিন।
৪. **বিশুদ্ধ শিরোনাম**: শিরোনামের শুরুতে "শিরোনাম:", "Title:" বা কোটেশন চিহ্ন দেবেন না।
৫. **ডুপ্লিকেট যাচাই**: যদি পূর্বে সংরক্ষিত নথির তালিকা দেওয়া থাকে এবং বর্তমান ডকুমেন্টের সাথে কোনো নথির বিষয়বস্তু/স্মারক হুবহু বা অর্থগতভাবে একই ডকুমেন্ট হয়, তবে "matchedIndex"-এ সেই নথির ০-ভিত্তিক ইনডেক্স দিন; ভিন্ন অংশ যেমন [অংশ ১/৪] বনাম [অংশ ২/৪] বা ভিন্ন স্মারক/তারিখ হলে ডুপ্লিকেট ধরবেন না (-1 দিন)।`;

    const prompt = `${docContextHint ? `সহায়ক তথ্য: ${docContextHint}\n\n` : ""}সংযুক্ত ডকুমেন্টটি পড়ে এর মূল বিষয়বস্তুর সাথে সামঞ্জস্যপূর্ণ একটি স্পষ্ট ও অর্থবহ বাংলা শিরোনাম এবং সংশ্লিষ্ট তথ্য নিচের JSON ফরম্যাটে দিন:
- "isUnclear": লেখা অস্পষ্ট/অপাঠ্য হলে true, পড়া গেলে false।
- "unclearNote": অস্পষ্ট হলে তার কারণ (বাংলায়), নাহলে ""।
- "title": ডকুমেন্টের বিষয়বস্তুর সাথে সামঞ্জস্যপূর্ণ প্রমিত বাংলা শিরোনাম।
- "memoNo": ডকুমেন্টে দৃশ্যমান স্মারক নম্বর / এসআরও নম্বর (না পেলে "")।
- "docDate": ডকুমেন্ট জারির তারিখ (YYYY-MM-DD বা দৃশ্যমান তারিখ, না পেলে "")।
- "matchedIndex": নিচের তালিকার কোনো নথির সাথে এটি একই ডকুমেন্ট হলে তার ০-ভিত্তিক ইনডেক্স, নাহলে -1।
- "duplicateReason": ডুপ্লিকেট হলে সংক্ষিপ্ত বাংলা কারণ, নাহলে ""।${existingDocsContext}`;

    const modelConfigs = [
      { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 12000 },
      { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, timeoutMs: 15000 }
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
              systemInstruction,
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  isUnclear: {
                    type: Type.BOOLEAN,
                    description: "True if the document is blurry or illegible."
                  },
                  unclearNote: {
                    type: Type.STRING,
                    description: "Reason in Bengali if unclear, otherwise empty string."
                  },
                  title: {
                    type: Type.STRING,
                    description: "Clean, concise, accurate official Bengali title matching the document content."
                  },
                  memoNo: {
                    type: Type.STRING,
                    description: "Visible memo or SRO number in the document, or empty string."
                  },
                  docDate: {
                    type: Type.STRING,
                    description: "Visible issuance date (YYYY-MM-DD preferred), or empty string."
                  },
                  matchedIndex: {
                    type: Type.INTEGER,
                    description: "0-based index in existingDocs if exact or semantic duplicate, otherwise -1."
                  },
                  duplicateReason: {
                    type: Type.STRING,
                    description: "Short Bengali reason if duplicate, otherwise empty string."
                  }
                },
                required: ["isUnclear", "unclearNote", "title", "memoNo", "docDate", "matchedIndex", "duplicateReason"]
              },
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
        console.warn(`Model ${cfg.model} in fix-title failed, trying next:`, err?.message || err);
      }
    }

    if (!result || !result.text) {
      throw lastError || new Error("সকল এআই মডেল বর্তমানে ব্যস্ত বা সময়সীমা অতিক্রম করেছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।");
    }

    const rawText = result.text || "";
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    let parsed: any = {};
    if (jsonMatch) {
      try {
        parsed = JSON.parse(jsonMatch[0]);
      } catch (e) {
        console.warn("Failed to parse fix-title JSON:", e);
      }
    }

    const isUnclear = Boolean(parsed.isUnclear);
    const unclearNote = typeof parsed.unclearNote === "string" ? parsed.unclearNote.trim() : "";
    const cleanedTitle = typeof parsed.title === "string"
      ? parsed.title.replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").replace(/^(?:শিরোনাম|Title)\s*[:ঃ-]\s*/i, "").trim()
      : "";
    const extractedMemoNo = typeof parsed.memoNo === "string" ? parsed.memoNo.trim() : "";
    const extractedDocDate = typeof parsed.docDate === "string" ? parsed.docDate.trim() : "";

    let duplicateMatch: any = null;
    const matchedIdx = Number(parsed.matchedIndex);
    if (
      safeExistingDocs.length > 0 &&
      Number.isInteger(matchedIdx) &&
      matchedIdx >= 0 &&
      matchedIdx < safeExistingDocs.length
    ) {
      const candidateDoc = safeExistingDocs[matchedIdx];
      const curPart = extractPartTag(String(currentTitle || ""));
      const candPart = extractPartTag(String(candidateDoc?.title || ""));
      if (!(curPart && candPart && curPart !== candPart)) {
        duplicateMatch = {
          isDuplicate: true,
          matchedId: candidateDoc?.id ? String(candidateDoc.id) : undefined,
          matchedTitle: String(candidateDoc?.title || ""),
          matchedMemoNo: candidateDoc?.memoNo ? String(candidateDoc.memoNo) : undefined,
          matchedDocDate: candidateDoc?.docDate ? String(candidateDoc.docDate) : undefined,
          location: "vault",
          reason:
            (typeof parsed.duplicateReason === "string" && parsed.duplicateReason.trim()) ||
            "নতুন শিরোনাম ও বিষয়বস্তু ভল্টে পূর্বে সংরক্ষিত নথির সাথে মিল রয়েছে।"
        };
      }
    }

    if (isUnclear && !cleanedTitle) {
      return res.status(200).json({
        success: false,
        error: unclearNote || "ডকুমেন্টটির লেখা অস্পষ্ট হওয়ায় এআই নিশ্চিতভাবে শিরোনাম তৈরি করতে পারেনি।"
      });
    }

    if (!cleanedTitle) {
      return res.status(502).json({
        success: false,
        error: "এআই ডকুমেন্টটি পড়ে উপযুক্ত শিরোনাম তৈরি করতে পারেনি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।"
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        title: cleanedTitle,
        memoNo: extractedMemoNo || undefined,
        docDate: extractedDocDate || undefined,
        isUnclear,
        unclearNote,
        duplicateMatch
      }
    });
  } catch (err: any) {
    console.error("Fix document title error:", err);
    const rawMsg = String(err?.message || err || "");
    let friendlyError = "ডকুমেন্টের শিরোনাম তৈরি করতে সমস্যা হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।";
    if (/429|RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(rawMsg)) {
      friendlyError = "এই মুহূর্তে এআই সার্ভারের দৈনিক ফ্রি ব্যবহারের সীমা পূর্ণ হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।";
    } else if (/503|UNAVAILABLE|high demand|overloaded/i.test(rawMsg)) {
      friendlyError = "এআই সার্ভারে সাময়িক উচ্চ চাপ রয়েছে। অনুগ্রহ করে কয়েক সেকেন্ড পর আবার চেষ্টা করুন।";
    } else if (/timeout/i.test(rawMsg)) {
      friendlyError = "ডকুমেন্টটি পড়তে নির্ধারিত সময়ের বেশি সময় লেগেছে। অনুগ্রহ করে আবার চেষ্টা করুন।";
    } else if (rawMsg && !rawMsg.trim().startsWith("{")) {
      friendlyError = rawMsg;
    }
    return res.status(500).json({
      success: false,
      error: friendlyError
    });
  }
}
