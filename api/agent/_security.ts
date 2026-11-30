import fs from "fs";
import path from "path";
import { createClient, SupabaseClient } from "@supabase/supabase-js";

export const ADMIN_EMAIL = "jamaluddinkh3424@gmail.com";

export const CORS_ALLOW_HEADERS =
  "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization";

let cachedEnvConfig: { url: string; anonKey: string } | null = null;
let cachedSupabaseClient: { key: string; client: SupabaseClient } | null = null;

export const readEnvFileKey = (keyNames: string[]): string => {
  const candidates = [".env.local", ".env"];
  for (const fileName of candidates) {
    try {
      const filePath = path.join(process.cwd(), fileName);
      if (!fs.existsSync(filePath)) continue;
      const content = fs.readFileSync(filePath, "utf-8");
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx <= 0) continue;
        const k = trimmed.slice(0, eqIdx).trim();
        if (keyNames.includes(k)) {
          let v = trimmed.slice(eqIdx + 1).trim();
          if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
            v = v.slice(1, -1);
          }
          if (v) return v;
        }
      }
    } catch {
      // ignore read errors
    }
  }
  return "";
};

export const getSupabaseServerConfig = (): { url: string; anonKey: string } => {
  if (cachedEnvConfig && cachedEnvConfig.url && cachedEnvConfig.anonKey) {
    return cachedEnvConfig;
  }
  const rawUrl = (
    process.env.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    readEnvFileKey(["VITE_SUPABASE_URL", "SUPABASE_URL"])
  )
    .trim()
    .replace(/\/rest\/v1\/?$/, "")
    .replace(/\/+$/, "");

  const anonKey = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    readEnvFileKey(["VITE_SUPABASE_ANON_KEY", "SUPABASE_ANON_KEY"])
  ).trim();

  cachedEnvConfig = { url: rawUrl, anonKey };
  return cachedEnvConfig;
};

const getSupabaseServerClient = (): SupabaseClient | null => {
  const { url, anonKey } = getSupabaseServerConfig();
  if (!url || !url.startsWith("http") || !anonKey) {
    return null;
  }
  const cacheKey = `${url}|${anonKey}`;
  if (!cachedSupabaseClient || cachedSupabaseClient.key !== cacheKey) {
    cachedSupabaseClient = {
      key: cacheKey,
      client: createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      })
    };
  }
  return cachedSupabaseClient.client;
};

export const getBearerToken = (req: any): string => {
  const header = req?.headers?.authorization || req?.headers?.Authorization || "";
  if (typeof header !== "string") return "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match && match[1] ? match[1].trim() : "";
};

export interface VerifiedUserResult {
  ok: boolean;
  email?: string;
  isAdmin?: boolean;
  userId?: string;
  status?: number;
  error?: string;
}

export const verifySupabaseUser = async (req: any): Promise<VerifiedUserResult> => {
  const token = getBearerToken(req);
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: "অনুমোদিত লগইন টোকেন পাওয়া যায়নি। দয়া করে Google অ্যাকাউন্ট দিয়ে পুনরায় লগইন করুন।"
    };
  }

  const client = getSupabaseServerClient();
  if (!client) {
    return {
      ok: false,
      status: 401,
      error: "সার্ভারে অথেনটিকেশন যাচাইকরণ (Supabase) কনফিগার করা নেই।"
    };
  }

  try {
    const { data, error } = await client.auth.getUser(token);
    if (error || !data?.user?.email) {
      return {
        ok: false,
        status: 401,
        error: "আপনার লগইন সেশনটি বৈধ নয় বা মেয়াদোত্তীর্ণ হয়েছে। অনুগ্রহ করে পুনরায় লগইন করুন।"
      };
    }
    const email = data.user.email.trim().toLowerCase();
    return {
      ok: true,
      email,
      isAdmin: email === ADMIN_EMAIL,
      userId: data.user.id
    };
  } catch {
    return {
      ok: false,
      status: 401,
      error: "টোকেন যাচাই করতে সমস্যা হয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।"
    };
  }
};

export const WHITELIST_CONFIG_ID = "doc_whitelisted_emails";
export const UPLOADER_CONFIG_ID = "doc_uploader_emails";

const readEmailListFromLocalFile = (fileName: string): string[] => {
  try {
    const filePath = path.join(process.cwd(), fileName);
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(parsed.map((e) => String(e).trim().toLowerCase()).filter(Boolean)));
  } catch {
    return [];
  }
};

const fetchEmailListFromConfig = async (
  configId: string,
  fallbackFileName: string
): Promise<string[]> => {
  const client = getSupabaseServerClient();
  if (client) {
    try {
      const { data, error } = await client
        .from("settlement_entries")
        .select("content")
        .eq("id", configId)
        .maybeSingle();
      if (!error && data && data.content !== undefined && data.content !== null) {
        let parsed = data.content;
        if (typeof parsed === "string") {
          try {
            parsed = JSON.parse(parsed);
          } catch {
            parsed = null;
          }
        }
        if (Array.isArray(parsed)) {
          return Array.from(new Set(parsed.map((e) => String(e).trim().toLowerCase()).filter(Boolean)));
        }
      }
    } catch {
      // fall back to local JSON config
    }
  }
  return readEmailListFromLocalFile(fallbackFileName);
};

export interface AdminOrUploaderAuthResult {
  ok: boolean;
  email?: string;
  isAdmin?: boolean;
  isUploader?: boolean;
  status?: number;
  error?: string;
}

export const verifyAdminOrUploaderAuth = async (req: any): Promise<AdminOrUploaderAuthResult> => {
  const auth = await verifySupabaseUser(req);
  if (!auth.ok || !auth.email) {
    return {
      ok: false,
      status: auth.status || 401,
      error: auth.error || "অননুমোদিত অ্যাক্সেস।"
    };
  }
  if (auth.isAdmin) {
    return {
      ok: true,
      email: auth.email,
      isAdmin: true,
      isUploader: false
    };
  }

  const [whitelisted, uploaders] = await Promise.all([
    fetchEmailListFromConfig(WHITELIST_CONFIG_ID, "whitelisted_emails.json"),
    fetchEmailListFromConfig(UPLOADER_CONFIG_ID, "uploader_emails.json")
  ]);

  const isWhitelisted = whitelisted.includes(auth.email);
  const isUploader = isWhitelisted && uploaders.includes(auth.email);

  if (!isUploader) {
    return {
      ok: false,
      status: 403,
      error: "অ্যাক্সেস অনুমোদিত নয়: এই কাজটি শুধুমাত্র অনুমোদিত এডমিন বা অনুমোদিত আপলোডার করতে পারবেন।"
    };
  }

  return {
    ok: true,
    email: auth.email,
    isAdmin: false,
    isUploader: true
  };
};

export const requireAdminOrUploaderAuth = async (
  req: any,
  res: any
): Promise<{ email: string; isAdmin: boolean; isUploader: boolean } | null> => {
  const auth = await verifyAdminOrUploaderAuth(req);
  if (!auth.ok || !auth.email) {
    res.status(auth.status || 403).json({
      success: false,
      error: auth.error || "অননুমোদিত অ্যাক্সেস।"
    });
    return null;
  }
  return {
    email: auth.email,
    isAdmin: Boolean(auth.isAdmin),
    isUploader: Boolean(auth.isUploader)
  };
};

export const requireAdminAuth = async (req: any, res: any): Promise<boolean> => {
  const auth = await verifySupabaseUser(req);
  if (!auth.ok) {
    res.status(auth.status || 401).json({ success: false, error: auth.error || "অননুমোদিত অ্যাক্সেস।" });
    return false;
  }
  if (!auth.isAdmin) {
    res.status(403).json({
      success: false,
      error: "অ্যাক্সেস অনুমোদিত নয়: এই কাজটি শুধুমাত্র অনুমোদিত এডমিন করতে পারবেন।"
    });
    return false;
  }
  return true;
};

export const getClientIp = (req: any): string => {
  const raw = String(
    req?.headers?.["x-forwarded-for"] || req?.ip || req?.socket?.remoteAddress || "unknown"
  );
  return raw.split(",")[0].trim().slice(0, 64) || "unknown";
};

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitBucket>();

export const checkRateLimit = (
  req: any,
  prefix: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; remaining: number; retryAfterSec: number } => {
  const now = Date.now();
  if (rateLimitStore.size > 2000) {
    for (const [k, v] of rateLimitStore.entries()) {
      if (v.resetAt <= now) rateLimitStore.delete(k);
    }
  }

  const ip = getClientIp(req);
  const key = `${prefix}:${ip}`;
  const current = rateLimitStore.get(key);

  if (!current || current.resetAt <= now) {
    rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: Math.max(0, maxRequests - 1), retryAfterSec: Math.ceil(windowMs / 1000) };
  }

  if (current.count >= maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000))
    };
  }

  current.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - current.count),
    retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000))
  };
};
