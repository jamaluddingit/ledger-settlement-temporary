import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { requireAdminOrUploaderAuth, checkRateLimit, CORS_ALLOW_HEADERS } from "./_security.js";

export interface SerialPageCuePayload {
  printedPageLabel?: string;
  printedPageNumber?: number | null;
  totalPrintedPages?: number | null;
  openingSnippet?: string;
  closingSnippet?: string;
  hasOfficialHeader?: boolean;
  hasOfficialClosing?: boolean;
}

export interface SerialPageCheckEntry {
  serialPosition: number;
  fileName: string;
  title?: string;
  status: string;
  pageCue?: SerialPageCuePayload | null;
}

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

const toBengaliDigits = (val: string | number): string => {
  const en = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];
  const bn = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
  return String(val).replace(/[0-9]/g, (d) => bn[en.indexOf(d)] ?? d);
};

const convertBnDigitsToEn = (s: string): string =>
  s.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));

const parsePrintedNumber = (cue?: SerialPageCuePayload | null): number | null => {
  if (!cue) return null;
  if (typeof cue.printedPageNumber === "number" && Number.isInteger(cue.printedPageNumber) && cue.printedPageNumber > 0) {
    return cue.printedPageNumber;
  }
  if (cue.printedPageLabel) {
    const converted = convertBnDigitsToEn(cue.printedPageLabel);
    const m = converted.match(/\b(\d{1,4})\b/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isInteger(n) && n > 0 && n <= 1000) return n;
    }
  }
  return null;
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

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed. Use POST." });
  }

  const auth = await requireAdminOrUploaderAuth(req, res);
  if (!auth) {
    return;
  }
  if (!auth.isAdmin) {
    const rl = checkRateLimit(req, `uploader_serial:${auth.email}`, 40, 24 * 60 * 60 * 1000);
    if (!rl.allowed) {
      return res.status(429).json({
        success: false,
        error: "আপলোডারের দৈনিক সিরিয়াল যাচাই সীমা পূর্ণ হয়েছে।"
      });
    }
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const rawPages: SerialPageCheckEntry[] = Array.isArray(body.pages) ? body.pages : [];

    if (rawPages.length === 0) {
      return res.status(400).json({
        success: false,
        error: "যাচাইয়ের জন্য কোনো সিরিয়াল পেজ পাওয়া যায়নি।"
      });
    }

    const pages = [...rawPages]
      .sort((a, b) => (a.serialPosition || 0) - (b.serialPosition || 0))
      .map((p, idx) => ({
        serialPosition: Number(p.serialPosition) || idx + 1,
        fileName: String(p.fileName || `পৃষ্ঠা-${idx + 1}`).slice(0, 120),
        title: String(p.title || "").slice(0, 140),
        status: String(p.status || "done"),
        pageCue: p.pageCue || null,
        parsedPageNo: parsePrintedNumber(p.pageCue)
      }));

    // Deterministic pre-analysis hints for printed page numbers & failed uploads
    const preHints: string[] = [];
    const failedUploads = pages.filter((p) => p.status === "error");
    if (failedUploads.length > 0) {
      preHints.push(
        `আপলোড ব্যর্থ হওয়া ফাইল: ${failedUploads.map((f) => `#${f.serialPosition} (${f.fileName})`).join(", ")}`
      );
    }

    const numberedPages = pages.filter((p) => p.parsedPageNo !== null);
    if (numberedPages.length >= 2) {
      const firstNumbered = numberedPages[0];
      if (firstNumbered.serialPosition === 1 && firstNumbered.parsedPageNo && firstNumbered.parsedPageNo > 1) {
        const missingStart = Array.from({ length: firstNumbered.parsedPageNo - 1 }, (_, i) => i + 1);
        preHints.push(`প্রথম ফাইল (#১)-এ মুদ্রিত পৃষ্ঠা নম্বর ${firstNumbered.parsedPageNo}; অর্থাৎ শুরুর পৃষ্ঠা ${missingStart.join(", ")} মিসিং থাকতে পারে।`);
      }
      for (let i = 0; i < numberedPages.length - 1; i++) {
        const cur = numberedPages[i];
        const nxt = numberedPages[i + 1];
        const serialGap = nxt.serialPosition - cur.serialPosition;
        const pageDiff = (nxt.parsedPageNo || 0) - (cur.parsedPageNo || 0);
        // Only flag if printed page jump is strictly larger than the number of intermediate uploaded slots
        if (pageDiff > serialGap) {
          const expectedFrom = (cur.parsedPageNo || 0) + 1;
          const expectedTo = (nxt.parsedPageNo || 0) - 1;
          const missingNums: number[] = [];
          for (let n = expectedFrom; n <= expectedTo && missingNums.length < 30; n++) {
            missingNums.push(n);
          }
          preHints.push(
            `সিরিয়াল #${cur.serialPosition} (পৃষ্ঠা ${cur.parsedPageNo}) থেকে #${nxt.serialPosition} (পৃষ্ঠা ${nxt.parsedPageNo})-এর মধ্যে মুদ্রিত পৃষ্ঠা নম্বর বাদ পড়েছে: সম্ভবত পৃষ্ঠা ${missingNums.join(", ")} মিসিং।`
          );
        }
      }
    }

    const maxTotalPrinted = pages.reduce((max, p) => {
      const t = p.pageCue?.totalPrintedPages;
      return typeof t === "number" && t > max && t <= 1000 ? t : max;
    }, 0);
    const lastNumbered = numberedPages[numberedPages.length - 1];
    if (maxTotalPrinted > 0 && lastNumbered?.parsedPageNo && lastNumbered.parsedPageNo < maxTotalPrinted) {
      const missingTail: number[] = [];
      for (let n = lastNumbered.parsedPageNo + 1; n <= maxTotalPrinted && missingTail.length < 20; n++) {
        missingTail.push(n);
      }
      preHints.push(
        `ডকুমেন্টের মোট মুদ্রিত পৃষ্ঠা ${maxTotalPrinted} উল্লেখ আছে, কিন্তু শেষ নম্বরিং করা ফাইল (#${lastNumbered.serialPosition})-এ পৃষ্ঠা ${lastNumbered.parsedPageNo} পর্যন্ত পাওয়া গেছে; অর্থাৎ শেষের পৃষ্ঠা ${missingTail.join(", ")} মিসিং থাকতে পারে।`
      );
    }

    const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      // Pure deterministic fallback when API key is missing
      const hasNumberGap = preHints.length > 0;
      return res.status(200).json({
        success: true,
        isAiChecked: false,
        hasMissingPages: hasNumberGap,
        summaryMessage: hasNumberGap
          ? "সতর্কতা: আপলোডকৃত সিরিয়াল পেজে সম্ভাব্য মিসিং পাওয়া গেছে।"
          : "সবগুলো আপলোডকৃত পেজের প্রাথমিক সিরিয়াল ঠিক রয়েছে (এআই কী না থাকায় শুধু পৃষ্ঠা নম্বর যাচাই হয়েছে)।",
        missingItems: preHints.map((msg) => ({
          type: "page_number",
          message: msg
        }))
      });
    }

    const pageSummaryLines = pages.map((p) => {
      const c = p.pageCue;
      if (!c) {
        return `[সিরিয়াল #${p.serialPosition}] ফাইল: "${p.fileName}" | স্ট্যাটাস: ${p.status} | (পাতার তথ্য পাওয়া যায়নি)`;
      }
      const parts = [
        `[সিরিয়াল #${p.serialPosition}] ফাইল: "${p.fileName}"`,
        `স্ট্যাটাস: ${p.status}`,
        c.printedPageLabel || p.parsedPageNo
          ? `মুদ্রিত পৃষ্ঠা: ${p.parsedPageNo ?? ""}${c.printedPageLabel ? ` ("${c.printedPageLabel}")` : ""}${c.totalPrintedPages ? ` / মোট ${c.totalPrintedPages}` : ""}`
          : "মুদ্রিত পৃষ্ঠা নম্বর: নেই",
        c.hasOfficialHeader ? "শুরুতে মূল সার্কুলার হেডার/স্মারক আছে" : "",
        c.hasOfficialClosing ? "শেষে স্বাক্ষর/বিতরণ/অনুলিপি দিয়ে সমাপ্ত হয়েছে" : "",
        c.openingSnippet ? `শুরুর অংশ: "${c.openingSnippet}"` : "",
        c.closingSnippet ? `শেষের অংশ: "${c.closingSnippet}"` : ""
      ].filter(Boolean);
      return parts.join(" | ");
    });

    const prompt = `আপনি একজন অত্যন্ত সূক্ষ্মদর্শী বাংলাদেশ সরকারি অডিট ও ডকুমেন্ট যাচাই বিশেষজ্ঞ।
একজন এডমিন একটি সরকারি সার্কুলার/গেজেট/আদেশের ধারাবাহিক পেজগুলো (মোট ${pages.length}টি ফাইল) "একই সার্কুলারের সিরিয়াল অংশ (Serial Lock)" মোডে আপলোড করেছেন।
নিচে প্রতিটি সিরিয়াল ফাইলের (#১ থেকে #${pages.length}) মুদ্রিত পৃষ্ঠা নম্বর এবং পাতার শুরু ও শেষের পাঠ্য-অংশ দেওয়া হলো।

আপনার কাজ হলো খতিয়ে দেখা—এই সিরিয়ালের মধ্যে কোনো ১টি বা একাধিক পেজ মিসিং (বাদ পড়েছে) আছে কিনা:

যাচাইয়ের নিয়ম (অত্যন্ত সতর্কভাবে অনুসরণ করুন):
১. **মুদ্রিত পৃষ্ঠা নম্বর থাকলে (Printed Page Numbers):**
   - যদি পৃষ্ঠা নম্বরের ধারাবাহিকতায় গ্যাপ থাকে (যেমন: পৃষ্ঠা ২-এর পর পৃষ্ঠা ৪, অর্থাৎ ৩ নং পেজ নেই; অথবা #১ ফাইলটিই পৃষ্ঠা ২ দিয়ে শুরু হয়েছে, অর্থাৎ ১ নং পেজ মিসিং; অথবা মোট পৃষ্ঠা ১০ উল্লেখ থাকলেও ৮ পর্যন্ত পাওয়া গেছে), তবে স্পষ্টভাবে **কত নং পেজ মিসিং** তা উল্লেখ করুন (type: "page_number" / "before_first" / "after_last")।
   - সতর্কতা: অনেক সরকারি সার্কুলারের ১ম পাতায় "১" লেখা থাকে না (২য় পাতা থেকে "২", "৩" লেখা শুরু হয়)। তাই #১ পাতায় পৃষ্ঠা নম্বর না থেকে যদি শুরুতে মূল হেডার/স্মারক/বিষয় থাকে এবং #২ পাতায় পৃষ্ঠা "২" থাকে, তবে ১ নং পেজ মিসিং ধরবেন না!
২. **পৃষ্ঠা নম্বর না থাকলে বা অস্পষ্ট থাকলে (Content & Clause Continuity):**
   - পাশাপাশি দুটি পেজের ('#k' এর "শেষের অংশ" এবং '#k+1' এর "শুরুর অংশ") ধারাবাহিকতা দেখুন:
     - যদি দেখেন ধারা/অনুচ্ছেদ/উপ-ধারা বা টেবিল/ক্রমিক নম্বরে লাফ দিয়েছে (যেমন: #৪ শেষ হয়েছে "(ক)" বা "৩।" দিয়ে, কিন্তু #৫ শুরু হয়েছে "(ঘ)" বা "৬।" দিয়ে; অথবা #১২-এর শেষের অসমাপ্ত বাক্যের সাথে #১৩-এর শুরুর অংশের কোনো মিল নেই), তবে বুঝতে হবে মাঝে পেজ মিসিং! তখন type: "after_serial" দিয়ে afterSerialPosition: k, beforeSerialPosition: k+1 এবং কোন পেজের পরে মিসিং তা পরিষ্কার বাংলায় লিখুন।
     - কোনো পাতা স্বাভাবিক বাক্য/অনুচ্ছেদ শেষ করে পরের পাতায় নতুন অনুচ্ছেদ শুরু হলে (যেমন: "২।" শেষে "৩।" শুরু) সেটিকে মিসিং ধরবেন না।
     - যদি কোনো নির্দিষ্ট সিরিয়াল নম্বরের "(পাতার তথ্য পাওয়া যায়নি)" লেখা থাকে, তবে কেবল এই কারণে অনুমান করে মিসিং বলবেন না—পাশের পেজগুলোর নম্বর/ধারাবাহিকতা মিলে গেলে সেটি ঠিক আছে বলে ধরুন; কেবল সত্যিই গ্যাপ থাকলে তবেই মিসিং বলুন।
৩. **আপলোড ব্যর্থ ফাইল থাকলে:**
   - যদি কোনো আইটেমের স্ট্যাটাস "error" থাকে, তবে সেটির সিরিয়াল নম্বর ও ফাইলের নাম type: "upload_failed" হিসেবে উল্লেখ করুন।
৪. **সবকিছু ঠিক থাকলে:**
   - যদি কোনো পেজ মিসিং না থাকে, তবে \`"hasMissingPages": false\`, \`"missingItems": []\` এবং \`"summaryMessage"\`-এ খাঁটি বাংলায় লিখুন: "সবগুলো পেজ সম্পূর্ণ ও ধারাবাহিক রয়েছে — কোনো পেজ মিসিং পাওয়া যায়নি।"
   - যদি ১টি বা একাধিক পেজ মিসিং থাকে, তবে \`"hasMissingPages": true\`, স্পষ্ট \`"summaryMessage"\`, এবং \`"missingItems"\`-এ প্রতিটি মিসিংয়ের সুনির্দিষ্ট বাংলা বিবরণ দিন (সংখ্যা বাংলা অঙ্কে যেমন ১, ২, ৩ লিখুন)।

${preHints.length > 0 ? `প্রাথমিক সংখ্যাগত পর্যবেক্ষণ:\n${preHints.map((h) => `- ${h}`).join("\n")}\n\n` : ""}সিরিয়াল পেজ তালিকা:
${pageSummaryLines.join("\n")}`;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        hasMissingPages: { type: Type.BOOLEAN },
        summaryMessage: { type: Type.STRING },
        missingItems: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              type: {
                type: Type.STRING,
                enum: ["page_number", "after_serial", "before_first", "after_last", "upload_failed"]
              },
              missingPageNumber: { type: Type.STRING },
              afterSerialPosition: { type: Type.INTEGER },
              beforeSerialPosition: { type: Type.INTEGER },
              message: { type: Type.STRING }
            },
            required: ["type", "message"]
          }
        }
      },
      required: ["hasMissingPages", "summaryMessage", "missingItems"]
    };

    const modelConfigs = [
      { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, timeoutMs: 18000 },
      { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 12000 }
    ];

    let result: any = null;
    let lastError: any = null;

    for (const cfg of modelConfigs) {
      try {
        result = await withTimeout(
          ai.models.generateContent({
            model: cfg.model,
            contents: prompt,
            config: {
              responseMimeType: "application/json",
              responseSchema,
              thinkingConfig: { thinkingLevel: cfg.thinkingLevel }
            }
          }),
          cfg.timeoutMs,
          cfg.model
        );
        if (result && result.text) break;
      } catch (err: any) {
        lastError = err;
        console.warn(`Serial check model ${cfg.model} failed:`, err?.message || err);
      }
    }

    if (!result || !result.text) {
      throw lastError || new Error("জেমিনি এআই দিয়ে পেজ ধারাবাহিকতা যাচাই করা যায়নি।");
    }

    let parsed: any = {};
    try {
      const raw = String(result.text || "");
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
    } catch {
      parsed = {};
    }

    const rawItems = Array.isArray(parsed.missingItems) ? parsed.missingItems : [];
    const normalizedItems = rawItems
      .filter((it: any) => it && typeof it.message === "string" && it.message.trim())
      .map((it: any) => {
        const afterPos = typeof it.afterSerialPosition === "number" ? it.afterSerialPosition : undefined;
        const matchedAfter = afterPos ? pages.find((p) => p.serialPosition === afterPos) : undefined;
        return {
          type: it.type || "after_serial",
          missingPageNumber: it.missingPageNumber ? String(it.missingPageNumber).trim() : undefined,
          afterSerialPosition: afterPos,
          afterFileName: matchedAfter?.fileName,
          beforeSerialPosition: typeof it.beforeSerialPosition === "number" ? it.beforeSerialPosition : undefined,
          message: String(it.message).trim()
        };
      });

    const hasMissingPages = Boolean(parsed.hasMissingPages) || normalizedItems.length > 0;
    const summaryMessage =
      typeof parsed.summaryMessage === "string" && parsed.summaryMessage.trim()
        ? parsed.summaryMessage.trim()
        : hasMissingPages
        ? `সতর্কতা: মোট ${toBengaliDigits(pages.length)}টি ফাইলের সিরিয়ালে পেজ মিসিং পাওয়া গেছে!`
        : `সব ঠিক আছে: মোট ${toBengaliDigits(pages.length)}টি পেজ সম্পূর্ণ ও ধারাবাহিক রয়েছে — কোনো পেজ মিসিং নেই।`;

    return res.status(200).json({
      success: true,
      isAiChecked: true,
      hasMissingPages,
      summaryMessage,
      missingItems: normalizedItems
    });
  } catch (err: any) {
    console.error("check-serial-pages error:", err);
    return res.status(500).json({
      success: false,
      error: err?.message || "সিরিয়াল পেজ যাচাই করতে সমস্যা হয়েছে।"
    });
  }
}
