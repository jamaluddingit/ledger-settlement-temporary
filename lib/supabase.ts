
import { createClient } from '@supabase/supabase-js';

/**
 * @security-protocol LOCKED_MODE
 * @zero-alteration-policy ACTIVE
 */

const getEnv = (key: string) => {
  try {
    const viteEnv = (import.meta as any).env;
    if (viteEnv && viteEnv[key]) return viteEnv[key];
    if (typeof process !== 'undefined' && process.env && process.env[key]) {
      return process.env[key];
    }
    return '';
  } catch {
    return '';
  }
};

const rawSupabaseUrl = getEnv('VITE_SUPABASE_URL') || '';
const rawSupabaseAnonKey = getEnv('VITE_SUPABASE_ANON_KEY') || '';

// Sanitize URL by removing /rest/v1 or trailing slashes
const sanitizeUrl = (url: string) => {
  if (!url) return '';
  return url.trim().replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
};

const supabaseUrl = sanitizeUrl(rawSupabaseUrl);
const supabaseAnonKey = rawSupabaseAnonKey.trim();

const isValidUrl = (url: string) => {
  try {
    return url && typeof url === 'string' && url.startsWith('http');
  } catch {
    return false;
  }
};

const getSupabaseUrlProjectRef = (url: string): string | null => {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const match = host.match(/^([a-z0-9-]+)\.supabase\.co$/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
};

const getSupabaseJwtProjectRef = (token: string): string | null => {
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[0].startsWith('eyJ')) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(json);
    return typeof payload?.ref === 'string' ? payload.ref : null;
  } catch {
    return null;
  }
};

const urlProjectRef = isValidUrl(supabaseUrl) ? getSupabaseUrlProjectRef(supabaseUrl) : null;
const keyProjectRef = supabaseAnonKey ? getSupabaseJwtProjectRef(supabaseAnonKey) : null;
export const hasSupabaseProjectMismatch = Boolean(
  urlProjectRef && keyProjectRef && urlProjectRef !== keyProjectRef
);

if (hasSupabaseProjectMismatch && typeof console !== 'undefined') {
  console.warn(
    `Supabase config mismatch: VITE_SUPABASE_URL project (${urlProjectRef}) does not match VITE_SUPABASE_ANON_KEY project (${keyProjectRef}). Using local/server fallback until env vars match.`
  );
}

// Check if actual valid matching credentials exist
export const isSupabaseConfigured =
  isValidUrl(supabaseUrl) && !!supabaseAnonKey && !hasSupabaseProjectMismatch;

const createMockClient = () => {
  const mockAuth = {
    onAuthStateChange: (callback: any) => {
      // Return a dummy subscription object that matches Supabase's structure
      return { data: { subscription: { unsubscribe: () => {} } } };
    },
    getSession: () => Promise.resolve({ data: { session: null }, error: null }),
    getUser: () => Promise.resolve({ data: { user: null }, error: null }),
    signInWithPassword: () => Promise.resolve({ data: { user: null, session: null }, error: { message: 'Mock mode active' } }),
    refreshSession: () => Promise.resolve({ data: { session: null, user: null }, error: null }),
    signOut: () => Promise.resolve({ error: null }),
  };

  const chainable = () => new Proxy({}, handler);
  const handler: ProxyHandler<any> = {
    get(target, prop) {
      // Provide the mock auth object when requested
      if (prop === 'auth') {
        return mockAuth;
      }
      
      if (prop === 'then') {
        return (onfulfilled: any) => 
          Promise.resolve({ 
            data: null, 
            error: null 
          }).then(onfulfilled);
      }
      
      const chainableMethods = [
        'from', 'select', 'eq', 'neq', 'gt', 'lt', 'gte', 'lte', 'like', 'ilike', 
        'is', 'in', 'contains', 'containedBy', 'range', 'textSearch', 'match', 
        'not', 'or', 'filter', 'order', 'limit', 'single', 'maybeSingle', 
        'insert', 'update', 'upsert', 'delete', 'rpc', 'channel', 'on'
      ];
      
      if (chainableMethods.includes(prop as string)) {
        return chainable;
      }

      if (prop === 'subscribe') {
        return () => ({ unsubscribe: () => {} });
      }
      
      return target[prop];
    }
  };
  return new Proxy({}, handler);
};

export const signInWithGoogle = async () => {
  if (!isSupabaseConfigured) {
    alert('সুপাবেজ (Supabase) কনফিগারেশন পাওয়া যায়নি। দয়া করে VITE_SUPABASE_URL এবং VITE_SUPABASE_ANON_KEY সেট করুন।');
    return;
  }
  
  try {
    // Current host URL where the user is browsing
    const redirectUrl = window.location.origin + window.location.pathname;
    
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirectUrl,
      },
    });

    if (error) {
      console.error('গুগল লগইন ত্রুটি:', error.message);
      if (error.message.includes('provider is not enabled') || error.message.includes('Unsupported provider')) {
        alert('সুপাবেজ (Supabase) ড্যাশবোর্ডে Google Provider টি Enable করা নেই। দয়া করে Supabase Dashboard > Authentication > Providers > Google টি Enable করুন।');
      } else {
        alert('গুগল লগইন ব্যর্থ হয়েছে: ' + error.message);
      }
    }
    
    return { data, error };
  } catch (err: any) {
    console.error('Google Sign-in exception:', err);
    alert('গুগল সাইন-ইন সম্পন্ন করা সম্ভব হয়নি। সুপাবেজ ড্যাশবোর্ডে Google Provider টি Enable করা আছে কিনা তা চেক করুন।');
  }
};

export const supabase = isSupabaseConfigured 
  ? createClient(supabaseUrl, supabaseAnonKey) 
  : createMockClient() as any;

let activeRefreshPromise: Promise<string | null> | null = null;

export const forceRefreshSupabaseAccessToken = async (): Promise<string | null> => {
  if (!isSupabaseConfigured || !supabase?.auth?.refreshSession) {
    return null;
  }
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }
  activeRefreshPromise = (async () => {
    try {
      const { data, error } = await supabase.auth.refreshSession();
      if (error) return null;
      return data?.session?.access_token || null;
    } catch {
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();
  return activeRefreshPromise;
};

export const getSupabaseAccessToken = async (): Promise<string | null> => {
  if (!isSupabaseConfigured || !supabase?.auth?.getSession) {
    return null;
  }
  try {
    const { data } = await supabase.auth.getSession();
    const session = data?.session;
    if (!session) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    const expiresAt = Number(session.expires_at || 0);
    if (expiresAt > 0 && expiresAt - nowSec <= 120) {
      const refreshed = await forceRefreshSupabaseAccessToken();
      if (refreshed) return refreshed;
    }

    return session.access_token || null;
  } catch {
    return null;
  }
};

export const getAuthHeaders = async (
  extraHeaders: Record<string, string> = {}
): Promise<Record<string, string>> => {
  const token = await getSupabaseAccessToken();
  if (token) {
    return {
      ...extraHeaders,
      Authorization: `Bearer ${token}`,
    };
  }
  return { ...extraHeaders };
};