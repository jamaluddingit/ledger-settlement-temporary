import dns from "dns";
import net from "net";
import {
  OfficialSourceGroup,
  OfficialFilterKey,
  OfficialFeedSource,
  OFFICIAL_FEED_SOURCES,
  OFFICIAL_MINISTRIES,
  ALL_OFFICIAL_INSTITUTIONS,
  VALID_OFFICIAL_FILTER_KEYS,
  INSTITUTION_BY_KEY,
  MINISTRY_BY_KEY,
  expandMinistryOrInstitutionKeys,
  inferFilterKeyFromHostname,
  filterKeyToSiteExpr
} from "./_officialCatalog.js";

export type { OfficialSourceGroup, OfficialFilterKey, OfficialFeedSource };
export {
  OFFICIAL_FEED_SOURCES,
  OFFICIAL_MINISTRIES,
  ALL_OFFICIAL_INSTITUTIONS,
  VALID_OFFICIAL_FILTER_KEYS,
  INSTITUTION_BY_KEY,
  MINISTRY_BY_KEY,
  expandMinistryOrInstitutionKeys,
  inferFilterKeyFromHostname,
  filterKeyToSiteExpr
};

export const isPrivateOrReservedIp = (ipRaw: string): boolean => {
  const ip = ipRaw.trim().toLowerCase();
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (ip.startsWith("::ffff:")) {
    return isPrivateOrReservedIp(ip.slice(7));
  }

  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / Reserved
    return false;
  }

  if (version === 6) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("ff")) {
      return true;
    }
    return false;
  }

  return true;
};

const ALLOWED_STATE_BANK_DOMAINS = [
  "sonalibank.com.bd",
  "jb.com.bd",
  "janatabank-bd.com",
  "agranibank.org",
  "rupalibank.org",
  "rupalibank.com.bd",
  "bdbl.com.bd",
  "basicbankplc.com",
  "basicbanklimited.com",
  "krishibank.org.bd",
  "rakub.org.bd"
];

export const classifyOfficialDomain = (
  hostnameRaw: string
): { allowed: boolean; group: OfficialSourceGroup } => {
  const hostname = (hostnameRaw || "").trim().toLowerCase().replace(/\.+$/, "");
  if (!hostname || hostname.length > 253) {
    return { allowed: false, group: "ministry" };
  }

  // Block IP literals, localhost, and internal hostnames
  if (
    net.isIP(hostname) !== 0 ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".arpa")
  ) {
    return { allowed: false, group: "ministry" };
  }

  if (hostname === "bb.org.bd" || hostname.endsWith(".bb.org.bd")) {
    return { allowed: true, group: "bangladesh_bank" };
  }

  if (
    hostname === "bjmc.gov.bd" ||
    hostname.endsWith(".bjmc.gov.bd") ||
    hostname === "bjmc.portal.gov.bd" ||
    hostname.endsWith(".bjmc.portal.gov.bd")
  ) {
    return { allowed: true, group: "bjmc" };
  }

  // All official Bangladesh Government Ministries / Directorates / BG Press / DPP (*.gov.bd)
  if (hostname.endsWith(".gov.bd") && hostname.length > ".gov.bd".length) {
    return { allowed: true, group: "ministry" };
  }

  // Official Bangladesh state-owned commercial & specialized government banks
  if (ALLOWED_STATE_BANK_DOMAINS.some((d) => hostname === d || hostname.endsWith(`.${d}`))) {
    return { allowed: true, group: "ministry" };
  }

  return { allowed: false, group: "ministry" };
};

export const validateOfficialGovUrl = (
  rawUrl: string
): { ok: boolean; normalizedUrl?: string; hostname?: string; group?: OfficialSourceGroup; error?: string } => {
  if (!rawUrl || typeof rawUrl !== "string") {
    return { ok: false, error: "URL পাওয়া যায়নি।" };
  }

  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: "URL ফরম্যাট সঠিক নয়।" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "অবৈধ URL।" };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "শুধুমাত্র HTTP/HTTPS সরকারি লিংক অনুমোদিত।" };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "URL-এ ক্রেডেনশিয়াল অনুমোদিত নয়।" };
  }

  if (parsed.port && parsed.port !== "80" && parsed.port !== "443") {
    return { ok: false, error: "অঅনুমোদিত পোর্ট।" };
  }

  const domainCheck = classifyOfficialDomain(parsed.hostname);
  if (!domainCheck.allowed) {
    return {
      ok: false,
      error:
        "সিকিউরিটি প্রটোকল: শুধুমাত্র অনুমোদিত সরকারি (*.gov.bd), বাংলাদেশ ব্যাংক (bb.org.bd), রাষ্ট্রায়ত্ত সরকারি ব্যাংক ও বিজেএমসি (bjmc.gov.bd) ডোমেইন অনুমোদিত।"
    };
  }

  return {
    ok: true,
    normalizedUrl: parsed.toString(),
    hostname: parsed.hostname.toLowerCase(),
    group: domainCheck.group
  };
};

export const assertPublicDnsHost = async (hostname: string): Promise<void> => {
  const clean = hostname.trim().toLowerCase();
  if (!clean || net.isIP(clean) !== 0) {
    throw new Error("অঅনুমোদিত হোস্ট ঠিকানা।");
  }
  const records = await dns.promises.lookup(clean, { all: true });
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error("সরকারি ডোমেইনের DNS ঠিকানা পাওয়া যায়নি।");
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error("সিকিউরিটি ব্লক: অভ্যন্তরীণ বা সংরক্ষিত IP ঠিকানা অনুমোদিত নয়।");
    }
  }
};

export const safeOfficialFetch = async (
  rawUrl: string,
  options: {
    method?: "GET" | "HEAD";
    timeoutMs?: number;
    headers?: Record<string, string>;
    maxRedirects?: number;
  } = {}
): Promise<{ response: Response; finalUrl: string; group: OfficialSourceGroup; hostname: string }> => {
  const maxRedirects = options.maxRedirects ?? 3;
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = validateOfficialGovUrl(currentUrl);
    if (!check.ok || !check.normalizedUrl || !check.hostname || !check.group) {
      throw new Error(check.error || "অবৈধ সরকারি লিংক।");
    }

    await assertPublicDnsHost(check.hostname);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8000);

    let resp: Response;
    try {
      resp = await fetch(check.normalizedUrl, {
        method: options.method || "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "AuditLedgerGovCollector/1.0 (+https://audit-ledger)",
          Accept: "application/pdf,text/html,application/xhtml+xml,image/*;q=0.8,*/*;q=0.5",
          ...(options.headers || {})
        }
      });
    } finally {
      clearTimeout(timer);
    }

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get("location");
      if (!location) {
        throw new Error(`Redirect (${resp.status}) location header missing`);
      }
      if (hop >= maxRedirects) {
        throw new Error("Too many redirects on official source");
      }
      currentUrl = new URL(location, check.normalizedUrl).toString();
      continue;
    }

    return {
      response: resp,
      finalUrl: check.normalizedUrl,
      group: check.group,
      hostname: check.hostname
    };
  }

  throw new Error("সরকারি লিংকে সংযোগ ব্যর্থ হয়েছে।");
};
