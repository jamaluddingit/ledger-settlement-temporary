import {
  requireAdminAuth,
  checkRateLimit,
  CORS_ALLOW_HEADERS
} from "./_security.js";
import {
  validateOfficialGovUrl,
  safeOfficialFetch
} from "./_officialSources.js";

const MAX_OFFICIAL_PDF_BYTES = 22 * 1024 * 1024; // 22 MB cap

const detectSafeDocumentMime = (contentTypeRaw: string, urlStr: string, firstBytes: Buffer): string => {
  const ct = (contentTypeRaw || "").split(";")[0].trim().toLowerCase();
  const headerAscii = firstBytes.subarray(0, 8).toString("ascii");

  if (headerAscii.startsWith("%PDF-")) {
    return "application/pdf";
  }

  // PNG magic
  if (
    firstBytes.length >= 4 &&
    firstBytes[0] === 0x89 &&
    firstBytes[1] === 0x50 &&
    firstBytes[2] === 0x4e &&
    firstBytes[3] === 0x47
  ) {
    return "image/png";
  }

  // JPEG magic
  if (firstBytes.length >= 3 && firstBytes[0] === 0xff && firstBytes[1] === 0xd8 && firstBytes[2] === 0xff) {
    return "image/jpeg";
  }

  if (ct === "application/pdf" || ct === "image/png" || ct === "image/jpeg" || ct === "image/webp") {
    return ct;
  }

  if (ct === "application/octet-stream" && /\.pdf(?:$|\?)/i.test(urlStr)) {
    return "application/pdf";
  }

  return "";
};

export default async function handler(req: any, res: any) {
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", CORS_ALLOW_HEADERS);

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "GET") {
    return res.status(405).json({ success: false, error: "Method Not Allowed" });
  }

  if (!(await requireAdminAuth(req, res))) return;

  const rate = checkRateLimit(req, "fetch-official-pdf", 30, 60 * 1000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfterSec));
    return res.status(429).json({
      success: false,
      error: `অনুগ্রহ করে ${rate.retryAfterSec} সেকেন্ড পর আবার চেষ্টা করুন।`
    });
  }

  const rawUrl = String(req.query?.url || "").trim();
  const urlCheck = validateOfficialGovUrl(rawUrl);
  if (!urlCheck.ok || !urlCheck.normalizedUrl) {
    return res.status(400).json({
      success: false,
      error: urlCheck.error || "অননুমোদিত সরকারি লিংক।"
    });
  }

  try {
    const { response, finalUrl } = await safeOfficialFetch(urlCheck.normalizedUrl, {
      method: "GET",
      timeoutMs: 18000
    });

    if (!response.ok) {
      return res.status(502).json({
        success: false,
        error: `সরকারি পোর্টাল থেকে ফাইলটি আনা যায়নি (HTTP ${response.status})।`
      });
    }

    const contentLengthHeader = Number(response.headers.get("content-length") || "0");
    if (contentLengthHeader > MAX_OFFICIAL_PDF_BYTES) {
      return res.status(413).json({
        success: false,
        error: "ফাইলটির আকার ২২ মেগাবাইটের বেশি হওয়ায় সরাসরি প্রসেস করা সম্ভব নয়।"
      });
    }

    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_OFFICIAL_PDF_BYTES) {
            try {
              await reader.cancel();
            } catch {}
            return res.status(413).json({
              success: false,
              error: "ফাইলটির আকার ২২ মেগাবাইট সীমা অতিক্রম করেছে।"
            });
          }
          chunks.push(value);
        }
      }
    } else {
      const ab = await response.arrayBuffer();
      if (ab.byteLength > MAX_OFFICIAL_PDF_BYTES) {
        return res.status(413).json({
          success: false,
          error: "ফাইলটির আকার ২২ মেগাবাইট সীমা অতিক্রম করেছে।"
        });
      }
      chunks.push(new Uint8Array(ab));
    }

    const buffer = Buffer.concat(chunks);
    if (buffer.length === 0) {
      return res.status(502).json({
        success: false,
        error: "সরকারি সার্ভার থেকে খালি ফাইল পাওয়া গেছে।"
      });
    }

    const contentType = response.headers.get("content-type") || "";
    const safeMime = detectSafeDocumentMime(contentType, finalUrl, buffer);
    if (!safeMime) {
      return res.status(415).json({
        success: false,
        error: "লিঙ্কটি সরাসরি বৈধ PDF বা ছবি ফাইল নয় (সম্ভবত HTML ওয়েবপেজ)।"
      });
    }

    const rawFileName =
      decodeURIComponent(finalUrl.split("?")[0].split("#")[0].split("/").pop() || "official_circular.pdf")
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 120) || "official_circular.pdf";

    res.setHeader("Content-Type", safeMime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("Content-Disposition", `inline; filename="${rawFileName}"`);
    return res.status(200).send(buffer);
  } catch (err: any) {
    return res.status(502).json({
      success: false,
      error: err?.message || "সরকারি ফাইল ডাউনলোড করতে সমস্যা হয়েছে।"
    });
  }
}
