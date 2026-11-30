import { createClient } from "@supabase/supabase-js";
import { getSupabaseServerConfig } from "./agent/_security.js";

const SYSTEM_DOC_IDS = new Set([
  "doc_whitelisted_emails",
  "doc_uploader_emails",
  "doc_audit_register_emails",
  "doc_bkash_payment_requests",
  "doc_user_subscriptions",
  "doc_bkash_payment_number",
  "doc_lock_settings",
  "doc_bulk_delete_settings",
  "doc_free_subscribers",
  "doc_adsense_settings"
]);

const DEMO_DOC_IDS = new Set(["doc_101", "doc_102", "doc_103", "doc_104", "doc_105", "doc_106"]);

const escapeHtml = (str: string): string =>
  String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const escapeXml = (str: string): string =>
  String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const getOriginFromReq = (req: any): string => {
  const protoHeader = req?.headers?.["x-forwarded-proto"];
  const proto = typeof protoHeader === "string" ? protoHeader.split(",")[0].trim() : "https";
  const host = req?.headers?.["x-forwarded-host"] || req?.headers?.host || "localhost:3000";
  return `${proto}://${host}`;
};

const extractCleanArchiveId = (archiveId: unknown): string => {
  const raw = String(archiveId || "").trim();
  if (!raw) return "";
  if (!raw.includes("/") && !raw.includes("http")) return raw;
  const parts = raw.split("/").filter(Boolean);
  const markers = ["details", "items", "download", "stream", "metadata"];
  for (let i = 0; i < parts.length - 1; i++) {
    if (markers.includes(parts[i].toLowerCase())) {
      return parts[i + 1].split(/[?#]/)[0];
    }
  }
  return parts[parts.length - 1]?.split(/[?#]/)[0] || "";
};

async function handleAdsTxt(_req: any, res: any) {
  let clientId = (process.env.VITE_ADSENSE_CLIENT_ID || "").trim();

  const { url, anonKey } = getSupabaseServerConfig();
  if (url && anonKey) {
    try {
      const client = createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
      const { data } = await client
        .from("settlement_entries")
        .select("content")
        .eq("id", "doc_adsense_settings")
        .maybeSingle();

      if (data?.content) {
        const parsed = typeof data.content === "string" ? JSON.parse(data.content) : data.content;
        if (parsed && typeof parsed.clientId === "string" && parsed.clientId.trim()) {
          clientId = parsed.clientId.trim();
        }
      }
    } catch {}
  }

  const normalizedPubId = clientId.replace(/^ca-/, "").trim();
  const isValidPub = /^pub-\d{10,20}$/.test(normalizedPubId);

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=900");

  if (!isValidPub) {
    res.status(200).send("# Google AdSense publisher ID is not configured yet.\n");
    return;
  }

  res.status(200).send(`google.com, ${normalizedPubId}, DIRECT, f08c47fec0942fa0\n`);
}

async function handleSitemap(req: any, res: any) {
  const origin = getOriginFromReq(req);
  const { url, anonKey } = getSupabaseServerConfig();

  const urlEntries: { loc: string; lastmod?: string; priority: string }[] = [
    { loc: `${origin}/`, lastmod: new Date().toISOString().slice(0, 10), priority: "1.0" }
  ];

  if (url && anonKey) {
    try {
      const client = createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
      const { data } = await client
        .from("settlement_entries")
        .select("id, content, created_at")
        .like("id", "doc_%")
        .order("created_at", { ascending: false })
        .limit(2000);

      if (Array.isArray(data)) {
        for (const row of data) {
          if (!row?.id || SYSTEM_DOC_IDS.has(row.id) || DEMO_DOC_IDS.has(row.id)) continue;
          let parsed: any = null;
          try {
            parsed = typeof row.content === "string" ? JSON.parse(row.content) : row.content;
          } catch {}
          if (!parsed || parsed.status === "pending" || parsed.status === "rejected" || !parsed.title) {
            continue;
          }
          const rawDate = String(parsed.updatedAt || parsed.docDate || row.created_at || "").slice(0, 10);
          const validLastMod = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
          urlEntries.push({
            loc: `${origin}/circular/${encodeURIComponent(row.id)}`,
            lastmod: validLastMod,
            priority: "0.8"
          });
        }
      }
    } catch (err) {
      console.error("Sitemap fetch error:", err);
    }
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlEntries
  .map(
    (entry) => `  <url>
    <loc>${escapeXml(entry.loc)}</loc>${entry.lastmod ? `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : ""}
    <changefreq>weekly</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
  )
  .join("\n")}
</urlset>`;

  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=900");
  res.status(200).send(xml);
}

async function handleCircular(req: any, res: any) {
  const rawId =
    (typeof req?.query?.id === "string" ? req.query.id : "") ||
    (typeof req?.params?.id === "string" ? req.params.id : "");
  const docId = decodeURIComponent(String(rawId || "").trim());

  if (!docId || !docId.startsWith("doc_") || SYSTEM_DOC_IDS.has(docId) || DEMO_DOC_IDS.has(docId)) {
    res
      .status(404)
      .setHeader("Content-Type", "text/html; charset=utf-8")
      .send('<!DOCTYPE html><html lang="bn"><head><meta charset="utf-8"><title>নথি পাওয়া যায়নি</title></head><body><h1>নথি পাওয়া যায়নি</h1></body></html>');
    return;
  }

  const { url, anonKey } = getSupabaseServerConfig();
  if (!url || !anonKey) {
    res.status(503).send("Service unavailable");
    return;
  }

  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  try {
    const [{ data: row }, { data: adsRow }] = await Promise.all([
      client.from("settlement_entries").select("id, content, created_at").eq("id", docId).maybeSingle(),
      client.from("settlement_entries").select("content").eq("id", "doc_adsense_settings").maybeSingle()
    ]);

    if (!row || !row.content) {
      res
        .status(404)
        .setHeader("Content-Type", "text/html; charset=utf-8")
        .send('<!DOCTYPE html><html lang="bn"><head><meta charset="utf-8"><title>সার্কুলার পাওয়া যায়নি</title></head><body><h1>সার্কুলার পাওয়া যায়নি</h1></body></html>');
      return;
    }

    const doc: any = typeof row.content === "string" ? JSON.parse(row.content) : row.content;
    if (!doc || doc.status === "pending" || doc.status === "rejected" || !doc.title) {
      res
        .status(404)
        .setHeader("Content-Type", "text/html; charset=utf-8")
        .send('<!DOCTYPE html><html lang="bn"><head><meta charset="utf-8"><title>সার্কুলার পাওয়া যায়নি</title></head><body><h1>সার্কুলার পাওয়া যায়নি</h1></body></html>');
      return;
    }

    let adsClientId = "";
    try {
      if (adsRow?.content) {
        const parsedAds = typeof adsRow.content === "string" ? JSON.parse(adsRow.content) : adsRow.content;
        if (
          parsedAds?.enabled &&
          typeof parsedAds.clientId === "string" &&
          /^ca-pub-\d{10,20}$/.test(parsedAds.clientId.trim())
        ) {
          adsClientId = parsedAds.clientId.trim();
        }
      }
    } catch {}

    const origin = getOriginFromReq(req);
    const canonicalUrl = `${origin}/circular/${encodeURIComponent(docId)}`;
    const title = String(doc.title || "সরকারি অডিট সার্কুলার").trim();
    const category = String(doc.category || "সার্কুলার").trim();
    const memoNo = String(doc.memoNo || "").trim();
    const authority = String(doc.authority || "বাণিজ্যিক অডিট অধিদপ্তর / সরকারি দপ্তর").trim();
    const docDate = String(doc.docDate || row.created_at || "").slice(0, 10);
    const summaryText = String(doc.description || doc.keyTakeaway?.summary || "").trim();
    const exampleText = String(doc.keyTakeaway?.example || "").trim();
    const cleanArchiveId = extractCleanArchiveId(doc.archiveId);
    const ogImage = cleanArchiveId
      ? `https://archive.org/services/img/${encodeURIComponent(cleanArchiveId)}`
      : `${origin}/favicon.png`;

    const metaDescSource =
      summaryText ||
      `${title} — ${authority}${memoNo ? ` (স্মারক: ${memoNo})` : ""}। সরকারি অডিট সার্কুলার ও গেজেট ভল্ট।`;
    const metaDesc = metaDescSource.replace(/\s+/g, " ").slice(0, 160);

    const jsonLd = {
      "@context": "https://schema.org",
      "@type": "DigitalDocument",
      name: title,
      headline: title,
      description: summaryText || metaDesc,
      inLanguage: "bn",
      datePublished: docDate || undefined,
      identifier: memoNo || docId,
      genre: category,
      publisher: {
        "@type": "Organization",
        name: authority
      },
      url: canonicalUrl,
      isAccessibleForFree: true
    };

    const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — সরকারি অডিট সার্কুলার ও গেজেট ভল্ট</title>
  <meta name="description" content="${escapeHtml(metaDesc)}" />
  <meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <meta property="og:type" content="article" />
  <meta property="og:locale" content="bn_BD" />
  <meta property="og:site_name" content="স্মার্ট অডিট ক্রাইটেরিয়া ও সরকারি গেজেট ভল্ট" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(metaDesc)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:image" content="${escapeHtml(ogImage)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(metaDesc)}" />
  <meta name="twitter:image" content="${escapeHtml(ogImage)}" />
  ${adsClientId ? `<meta name="google-adsense-account" content="${escapeHtml(adsClientId)}" />` : ""}
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
</head>
<body style="font-family: system-ui, -apple-system, sans-serif; max-width: 820px; margin: 32px auto; padding: 0 20px; color: #0f172a; line-height: 1.7; background: #f8fafc;">
  <main style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px;">
    <div style="font-size: 13px; font-weight: 700; color: #1d4ed8; margin-bottom: 8px;">${escapeHtml(category)} • সরকারি অডিট সার্কুলার ও গেজেট ভল্ট</div>
    <h1 style="font-size: 26px; margin: 0 0 16px 0; line-height: 1.35;">${escapeHtml(title)}</h1>
    <dl style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; background: #f1f5f9; padding: 14px; border-radius: 12px; font-size: 14px;">
      ${memoNo ? `<div><dt style="color:#64748b;font-weight:700;">স্মারক নম্বর</dt><dd style="margin:0;font-weight:800;">${escapeHtml(memoNo)}</dd></div>` : ""}
      ${docDate ? `<div><dt style="color:#64748b;font-weight:700;">জারির তারিখ</dt><dd style="margin:0;font-weight:800;">${escapeHtml(docDate)}</dd></div>` : ""}
      <div><dt style="color:#64748b;font-weight:700;">ইস্যুকারী কর্তৃপক্ষ</dt><dd style="margin:0;font-weight:800;">${escapeHtml(authority)}</dd></div>
    </dl>
    ${summaryText ? `<section style="margin-top: 20px;"><h2 style="font-size: 18px; margin-bottom: 8px;">বিবরণ ও মূল তথ্য</h2><p style="white-space: pre-line; margin: 0;">${escapeHtml(summaryText)}</p></section>` : ""}
    ${exampleText ? `<section style="margin-top: 16px; background: #ecfdf5; border: 1px solid #a7f3d0; padding: 14px; border-radius: 12px;"><h2 style="font-size: 16px; color: #065f46; margin: 0 0 6px 0;">সহজ উদাহরণ</h2><p style="white-space: pre-line; margin: 0; color: #064e3b;">${escapeHtml(exampleText)}</p></section>` : ""}
    <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #e2e8f0; display: flex; gap: 16px; flex-wrap: wrap;">
      <a href="${escapeHtml(origin)}/?doc=${encodeURIComponent(docId)}" style="display: inline-block; padding: 10px 18px; background: #2563eb; color: #ffffff; text-decoration: none; border-radius: 10px; font-weight: 700;">সম্পূর্ণ নথি ও PDF দেখুন</a>
      <a href="${escapeHtml(origin)}/" style="display: inline-block; padding: 10px 18px; background: #f1f5f9; color: #0f172a; text-decoration: none; border-radius: 10px; font-weight: 700;">সকল সার্কুলার ভল্ট</a>
    </div>
  </main>
</body>
</html>`;

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300, s-maxage=900");
    res.status(200).send(html);
  } catch (err) {
    console.error("SEO circular endpoint error:", err);
    res.status(500).send("Internal error");
  }
}

export default async function handler(req: any, res: any) {
  const typeParam = String(req?.query?.type || "").trim().toLowerCase();
  const reqUrl = String(req?.url || "").toLowerCase();

  if (typeParam === "ads-txt" || reqUrl.includes("ads.txt") || reqUrl.includes("ads-txt")) {
    return handleAdsTxt(req, res);
  }
  if (typeParam === "sitemap" || reqUrl.includes("sitemap")) {
    return handleSitemap(req, res);
  }
  return handleCircular(req, res);
}
