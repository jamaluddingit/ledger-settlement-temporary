import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Navbar from './components/Navbar';
import Sidebar from './components/Sidebar';
import SettlementForm from './components/SettlementForm';
import SettlementTable from './components/SettlementTable';
import CorrespondenceTable from './components/CorrespondenceTable';
import ReturnView from './components/ReturnView';
import LandingPage from './components/LandingPage';
import AnimatedPremiumBg from './components/AnimatedPremiumBg';
// @ts-ignore
import bengaliHeritageBg from './src/assets/images/gov_audit_bg_v2_1780851709850.png';
import VotingSystem from './components/VotingSystem';
import DocumentArchive from './document-library/DocumentArchive';
import ReceiverManagement from './components/ReceiverManagement';
import AdminDashboard from './components/AdminDashboard';
import ChangePasswordModal from './components/ChangePasswordModal';
import AdminAnalytics from './subapps/admin_analytics/AdminAnalytics';
import { AdminLoginModal } from './components/AdminLoginModal';
import AutoTruncateTooltip from './components/AutoTruncateTooltip';
import { SettlementEntry, GroupOption, CumulativeStats, ModuleVisibility, CorrespondenceEntry } from './types';
import { getCurrentCycle } from './utils/cycleHelper';
import { toBengaliDigits } from './utils/numberUtils';
import { supabase, isSupabaseConfigured, signInWithGoogle, getAuthHeaders } from './lib/supabase';
import { getWheelSettings, saveWheelSettings } from './utils/cycleWheelConfig';
import { syncCorrespondenceToSettlements, normalizeSettlementDates } from './utils/syncHelper';
import { ShieldCheck, CheckCircle2, XCircle, AlertTriangle, ArrowRight, BellRing, Sparkles, Mail, ClipboardList, ArrowRightCircle, ChevronLeft, Loader2, Maximize2, X } from 'lucide-react';

export const THEMES = [
  {
    id: 'royal-blue',
    name: 'রাজকীয় নীল (Royal Blue)',
    primary: '#2563eb', // Blue 600
    hover: '#1d4ed8',   // Blue 700
    light: '#eff6ff',   // Blue 50
    gradientStart: '#3b82f6',
    gradientEnd: '#1d4ed8'
  },
  {
    id: 'elite-emerald',
    name: 'অভিজাত সবুজ (Elite Emerald)',
    primary: '#059669', // Emerald 600
    hover: '#047857',   // Emerald 700
    light: '#ecfdf5',   // Emerald 50
    gradientStart: '#10b981',
    gradientEnd: '#047857'
  },
  {
    id: 'cosmic-purple',
    name: 'কসমিক বেগুনি (Cosmic Purple)',
    primary: '#7c3aed', // Violet 600
    hover: '#6d28d9',   // Violet 700
    light: '#f5f3ff',   // Violet 50
    gradientStart: '#8b5cf6',
    gradientEnd: '#6d28d9'
  },
  {
    id: 'velvet-rose',
    name: 'অভিজাত গোলাপী (Velvet Rose)',
    primary: '#e11d48', // Rose 600
    hover: '#be123c',   // Rose 700
    light: '#fff1f2',   // Rose 50
    gradientStart: '#f43f5e',
    gradientEnd: '#be123c'
  },
  {
    id: 'ocean-teal',
    name: 'মহাসাগরীয় নীল (Ocean Teal)',
    primary: '#0d9488', // Teal 600
    hover: '#0f766e',   // Teal 700
    light: '#f0fdfa',   // Teal 50
    gradientStart: '#14b8a6',
    gradientEnd: '#0f766e'
  },
  {
    id: 'luxury-gold',
    name: 'সোনালী জাফরান (Luxury Gold)',
    primary: '#d97706', // Amber 600
    hover: '#b45309',   // Amber 700
    light: '#fef3c7',   // Amber 50
    gradientStart: '#f59e0b',
    gradientEnd: '#b45309'
  },
  {
    id: 'slate-iron',
    name: 'লৌহ স্লেট (Slate Iron)',
    primary: '#475569', // Slate 600
    hover: '#334155',   // Slate 700
    light: '#f1f5f9',   // Slate 50
    gradientStart: '#64748b',
    gradientEnd: '#334155'
  }
];

const hexToRgb = (hex: string): string => {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `${r}, ${g}, ${b}`;
};

const STORAGE_KEY = 'ledger_settlement_v10_stable';
const CORR_STORAGE_KEY = 'ledger_correspondence_v1';
const PREV_STATS_KEY = 'ledger_prev_stats_v1';
const LOCK_MODE_KEY = 'ledger_lock_mode_status';
const ADMIN_MODE_KEY = 'ledger_admin_access_v1';
const OFFLINE_QUEUE_KEY = 'ledger_offline_sync_queue_v1';

const generateId = () => {
  return 'id-' + Math.random().toString(36).substring(2, 11) + '-' + Date.now().toString(36);
};

const isNonRegisterSystemRow = (rowId: string, rowContent: any): boolean => {
  const idStr = String(rowId || '');
  if (
    idStr.startsWith('doc_') ||
    idStr.startsWith('pending_doc_') ||
    idStr.startsWith('agent_inbox_') ||
    idStr.startsWith('vote_') ||
    idStr.startsWith('session_') ||
    idStr.startsWith('pay_') ||
    idStr.startsWith('vlog-') ||
    idStr.startsWith('audit-') ||
    idStr.startsWith('system_metadata_') ||
    idStr === 'voting_system_config'
  ) {
    return true;
  }
  if (
    rowContent &&
    typeof rowContent === 'object' &&
    (rowContent.archiveId ||
      rowContent.archiveUrl ||
      rowContent.archiveDownloadUrl ||
      rowContent.sourcePdfUrl ||
      rowContent.uploadedByRole === 'ai_collector')
  ) {
    return true;
  }
  return false;
};

const getInitialSessionEmail = (): string | null => {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && /^sb-.*-auth-token$/i.test(key)) {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          const tokEmail = parsed?.user?.email || parsed?.currentSession?.user?.email;
          if (typeof tokEmail === 'string' && tokEmail.trim()) {
            return tokEmail.trim().toLowerCase();
          }
        }
      }
    }
    if (!isSupabaseConfigured) {
      const cached =
        localStorage.getItem('audit_doc_logged_in_user_email') ||
        localStorage.getItem('audit_doc_current_user_email');
      if (cached && cached.trim()) {
        return cached.trim().toLowerCase();
      }
    }
  } catch (e) {}
  return null;
};

const getCachedRegisterSnapshot = () => {
  try {
    const rawSet = localStorage.getItem('cached_settlement_entries');
    const rawCorr = localStorage.getItem('cached_correspondence_entries');
    const hasCache = rawSet !== null || rawCorr !== null;
    const parsedSet: SettlementEntry[] = rawSet
      ? (JSON.parse(rawSet) || []).filter((item: any) => item && !isNonRegisterSystemRow(item.id, item))
      : [];
    const parsedCorr: CorrespondenceEntry[] = rawCorr
      ? (JSON.parse(rawCorr) || []).filter((item: any) => item && !isNonRegisterSystemRow(item.id, item))
      : [];
    return { hasCache, entries: parsedSet, correspondenceEntries: parsedCorr };
  } catch (e) {
    return {
      hasCache: false,
      entries: [] as SettlementEntry[],
      correspondenceEntries: [] as CorrespondenceEntry[],
    };
  }
};

const App: React.FC = () => {
  const [initialAuthEmail] = useState<string | null>(() => getInitialSessionEmail());
  const [initialCacheSnapshot] = useState(() => getCachedRegisterSnapshot());
  const [isAdmin, setIsAdmin] = useState<boolean>(() => initialAuthEmail === 'jamaluddinkh3424@gmail.com');
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  
  useEffect(() => {
    console.log("App mounted, isAdmin:", isAdmin);
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('admin') === 'true') {
      setShowAdminLogin(true);
      // Clean query parameters to keep the URL clean
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [isAdmin]);

  const navigate = useNavigate();
  const [entries, setEntries] = useState<SettlementEntry[]>(() => initialCacheSnapshot.entries);
  const [correspondenceEntries, setCorrespondenceEntries] = useState<CorrespondenceEntry[]>(() => initialCacheSnapshot.correspondenceEntries);
  const [isDataLoaded, setIsDataLoaded] = useState<boolean>(() => initialCacheSnapshot.hasCache);
  const [vaultBackfillOverlay, setVaultBackfillOverlay] = useState<{
    isRunning: boolean;
    isModalOpen: boolean;
    processed: number;
    total: number;
    enrichedCount: number;
    currentTitle: string;
    message: string | null;
  } | null>(null);
  const [dismissedBackfillFloating, setDismissedBackfillFloating] = useState(false);
  const [agentUploadOverlay, setAgentUploadOverlay] = useState<{
    visible: boolean;
    isRunning: boolean;
    doneCount: number;
    errorCount: number;
    queuedCount: number;
    totalCount: number;
    currentTitle: string;
    statusLine: string;
  } | null>(null);

  useEffect(() => {
    if (vaultBackfillOverlay?.isRunning) {
      setDismissedBackfillFloating(false);
    }
  }, [vaultBackfillOverlay?.isRunning]);
  const hasOAuthReturnTabRef = useRef<boolean>((() => {
    try {
      return Boolean(localStorage.getItem('audit_oauth_return_tab'));
    } catch (e) {
      return false;
    }
  })());
  const hasManualTabNavRef = useRef<boolean>(false);
  const { docId: routeCircularId } = useParams<{ docId?: string }>();
  const initialDeepLinkDocId = useMemo(() => {
    if (routeCircularId) return routeCircularId;
    try {
      const m = window.location.pathname.match(/^\/circular\/([^/?#]+)/i);
      if (m && m[1]) return decodeURIComponent(m[1]);
      const params = new URLSearchParams(window.location.search);
      return params.get('doc') || null;
    } catch {
      return null;
    }
  }, [routeCircularId]);

  const [activeTab, setActiveTab] = useState(() => {
    try {
      if (window.location.pathname.startsWith('/circular/') || new URLSearchParams(window.location.search).get('doc')) {
        return 'archive';
      }

      const returnTab = localStorage.getItem('audit_oauth_return_tab');
      if (returnTab) return returnTab;

      const isCachedAdmin = initialAuthEmail === 'jamaluddinkh3424@gmail.com';

      let cachedArchiveEnabled = true;
      const savedAll = localStorage.getItem('ledger_module_visibility_v1');
      if (savedAll) {
        const parsed = JSON.parse(savedAll);
        if (parsed && typeof parsed === 'object') {
          if (parsed.archive === false) cachedArchiveEnabled = false;
        }
      }

      const singleArchive = localStorage.getItem('show_archive');
      if (singleArchive === 'false') cachedArchiveEnabled = false;
      else if (singleArchive === 'true') cachedArchiveEnabled = true;

      if (isCachedAdmin || !cachedArchiveEnabled) {
        return 'landing';
      }
    } catch (e) {}
    return 'archive';
  });
  const [hasMountedArchive, setHasMountedArchive] = useState<boolean>(() => activeTab === 'archive' || isAdmin || Boolean(initialDeepLinkDocId));

  useEffect(() => {
    if (activeTab === 'archive' || isAdmin) {
      setHasMountedArchive(true);
    }
  }, [activeTab, isAdmin]);

  useEffect(() => {
    try {
      if (localStorage.getItem('audit_oauth_return_tab')) {
        const t = setTimeout(() => {
          localStorage.removeItem('audit_oauth_return_tab');
        }, 1000);
        return () => clearTimeout(t);
      }
    } catch (e) {}
  }, []);
  const [resetKey, setResetKey] = useState(0); 
  const [editingEntry, setEditingEntry] = useState<any | null>(null);
  const [isLockedMode, setIsLockedMode] = useState<boolean>(() => initialAuthEmail !== 'jamaluddinkh3424@gmail.com');
  const [userEmail, setUserEmail] = useState<string | null>(() => initialAuthEmail);
  const [isLoading, setIsLoading] = useState<boolean>(() => !initialCacheSnapshot.hasCache);
  const [isAuthVerifying, setIsAuthVerifying] = useState<boolean>(() => {
    try {
      return (
        window.location.hash.includes('access_token=') ||
        window.location.search.includes('code=') ||
        Boolean(localStorage.getItem('audit_oauth_return_tab'))
      );
    } catch (e) {}
    return false;
  });
  const [showRegisterFilters, setShowRegisterFilters] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [showPendingOnly, setShowPendingOnly] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [moduleVisibility, setModuleVisibility] = useState<ModuleVisibility>(() => {
    const defaults: ModuleVisibility = {
      entry: true,
      register: true,
      return: true,
      archive: true,
      voting: true,
      setup_receivers: true,
      initial_balance: true,
      change_pass: true,
      admin_analytics: true,
      audit_details: true,
      navbar: true,
      links: true,
      cycle_wheel: true,
      audit_register: false,
      home_button: true,
    };
    try {
      const savedAll = localStorage.getItem('ledger_module_visibility_v1');
      if (savedAll) {
        const parsed = JSON.parse(savedAll);
        if (parsed && typeof parsed === 'object') {
          Object.assign(defaults, parsed);
        }
      }
      (Object.keys(defaults) as (keyof ModuleVisibility)[]).forEach((k) => {
        const v = localStorage.getItem(`show_${k}`);
        if (v === 'true') defaults[k] = true;
        else if (v === 'false') defaults[k] = false;
      });
    } catch (e) {}
    return defaults;
  });

  const [whitelistedEmails, setWhitelistedEmails] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('audit_doc_whitelisted_emails');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return Array.from(new Set(parsed.map((e: unknown) => String(e).trim().toLowerCase()).filter(Boolean)));
        }
      }
    } catch (e) {}
    return [];
  });
  const [auditRegisterEmails, setAuditRegisterEmails] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('audit_doc_audit_register_emails');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return Array.from(new Set(parsed.map((e: unknown) => String(e).trim().toLowerCase()).filter(Boolean)));
        }
      }
    } catch (e) {}
    return [];
  });
  const [activeArchiveCategory, setActiveArchiveCategory] = useState<string>('সকল');
  const [archiveCategoryCounts, setArchiveCategoryCounts] = useState<Record<string, number>>({
    'সকল': 0,
    'সার্কুলার': 0,
    'অফিস আদেশ': 0,
    'গেজেট': 0,
    'অন্যান্য': 0,
  });
  const [archiveSearchTerm, setArchiveSearchTerm] = useState<string>('');
  const [archiveViewMode, setArchiveViewMode] = useState<'grid' | 'list'>('grid');
  const [adminArchiveToolbarState, setAdminArchiveToolbarState] = useState<{
    sortOrder: 'newest' | 'oldest';
    hideListHeader: boolean;
    isBulkDownloading: boolean;
    weeklyAutoEnabled: boolean;
    weeklyNextDaysLeft: number;
    newFreeTrafficCount: number;
    isVaultBackfillRunning: boolean;
    isVaultBulkDeleteEnabled: boolean;
    isDeletingAllVault: boolean;
    realDocCount: number;
  }>({
    sortOrder: 'newest',
    hideListHeader: false,
    isBulkDownloading: false,
    weeklyAutoEnabled: false,
    weeklyNextDaysLeft: 7,
    newFreeTrafficCount: 0,
    isVaultBackfillRunning: false,
    isVaultBulkDeleteEnabled: false,
    isDeletingAllVault: false,
    realDocCount: 0
  });
  const [isGoogleNavbarLoading, setIsGoogleNavbarLoading] = useState<boolean>(false);

  const cleanUserEmail = userEmail ? userEmail.trim().toLowerCase() : '';
  const isWhitelistedGmailUser = Boolean(
    !isAdmin &&
    cleanUserEmail &&
    whitelistedEmails.some((e) => e.toLowerCase() === cleanUserEmail)
  );
  const hasAuditRegisterAccess = Boolean(
    isAdmin ||
    (moduleVisibility.audit_register === true &&
      isWhitelistedGmailUser &&
      auditRegisterEmails.some((e) => e.toLowerCase() === cleanUserEmail))
  );

  useEffect(() => {
    const handleWhitelistEvent = (e: Event) => {
      const detail = (e as CustomEvent<string[]>).detail;
      if (Array.isArray(detail)) {
        setWhitelistedEmails(Array.from(new Set(detail.map((item) => String(item).trim().toLowerCase()).filter(Boolean))));
      }
    };
    const handleAuditRegEvent = (e: Event) => {
      const detail = (e as CustomEvent<string[]>).detail;
      if (Array.isArray(detail)) {
        setAuditRegisterEmails(Array.from(new Set(detail.map((item) => String(item).trim().toLowerCase()).filter(Boolean))));
      }
    };
    const handleArchiveCategoryChanged = (e: Event) => {
      const cat = (e as CustomEvent<string>).detail;
      if (typeof cat === 'string' && cat.trim()) {
        setActiveArchiveCategory(cat);
      }
    };
    const handleArchiveCountsChanged = (e: Event) => {
      const counts = (e as CustomEvent<Record<string, number>>).detail;
      if (counts && typeof counts === 'object') {
        setArchiveCategoryCounts(counts);
      }
    };
    const handleArchiveSearchChanged = (e: Event) => {
      const term = (e as CustomEvent<string>).detail;
      if (typeof term === 'string') {
        setArchiveSearchTerm(term);
      }
    };
    const handleArchiveViewModeChanged = (e: Event) => {
      const mode = (e as CustomEvent<string>).detail;
      if (mode === 'grid' || mode === 'list') {
        setArchiveViewMode(mode);
      }
    };
    const handleAdminArchiveToolbarState = (e: Event) => {
      const detail = (e as CustomEvent<any>).detail;
      if (detail && typeof detail === 'object') {
        setAdminArchiveToolbarState(detail);
      }
    };
    window.addEventListener('whitelisted-emails-updated', handleWhitelistEvent);
    window.addEventListener('audit-register-emails-updated', handleAuditRegEvent);
    window.addEventListener('archive-category-changed', handleArchiveCategoryChanged);
    window.addEventListener('archive-counts-changed', handleArchiveCountsChanged);
    window.addEventListener('archive-search-changed', handleArchiveSearchChanged);
    window.addEventListener('archive-view-mode-changed', handleArchiveViewModeChanged);
    window.addEventListener('archive-admin-toolbar-state', handleAdminArchiveToolbarState);
    return () => {
      window.removeEventListener('whitelisted-emails-updated', handleWhitelistEvent);
      window.removeEventListener('audit-register-emails-updated', handleAuditRegEvent);
      window.removeEventListener('archive-category-changed', handleArchiveCategoryChanged);
      window.removeEventListener('archive-counts-changed', handleArchiveCountsChanged);
      window.removeEventListener('archive-search-changed', handleArchiveSearchChanged);
      window.removeEventListener('archive-view-mode-changed', handleArchiveViewModeChanged);
      window.removeEventListener('archive-admin-toolbar-state', handleAdminArchiveToolbarState);
    };
  }, []);

  useEffect(() => {
    if (!isAuthVerifying) {
      setIsGoogleNavbarLoading(false);
    }
  }, [isAuthVerifying, userEmail]);

  useEffect(() => {
    if (!cleanUserEmail || !navigator.onLine) return;
    if (isSupabaseConfigured) return;
    let isCancelled = false;
    const syncAccessListsFromServer = async () => {
      try {
        const headers = await getAuthHeaders();
        const [wlRes, arRes] = await Promise.all([
          fetch('/api/admin/whitelisted-emails?t=' + Date.now(), { headers }),
          fetch('/api/admin/audit-register-emails?t=' + Date.now(), { headers }),
        ]);
        if (!isCancelled && wlRes.ok) {
          const wlData = await wlRes.json();
          if (Array.isArray(wlData?.emails)) {
            const cleanList = Array.from(new Set(wlData.emails.map((e: unknown) => String(e).trim().toLowerCase()).filter(Boolean)));
            setWhitelistedEmails(cleanList);
            if (isAdmin) {
              try { localStorage.setItem('audit_doc_whitelisted_emails', JSON.stringify(cleanList)); } catch (e) {}
            }
          }
        }
        if (!isCancelled && arRes.ok) {
          const arData = await arRes.json();
          if (Array.isArray(arData?.emails)) {
            const cleanList = Array.from(new Set(arData.emails.map((e: unknown) => String(e).trim().toLowerCase()).filter(Boolean)));
            setAuditRegisterEmails(cleanList);
            if (isAdmin) {
              try { localStorage.setItem('audit_doc_audit_register_emails', JSON.stringify(cleanList)); } catch (e) {}
            }
          }
        }
      } catch (e) {}
    };
    syncAccessListsFromServer();
    return () => {
      isCancelled = true;
    };
  }, [cleanUserEmail, isAdmin]);

  useEffect(() => {
    if (isAuthVerifying) return;
    if (isAdmin) return;
    if (moduleVisibility.archive === false) return;

    const isProtectedAuditTab =
      activeTab === 'landing' ||
      activeTab === 'entry' ||
      activeTab === 'register' ||
      activeTab === 'return' ||
      activeTab === 'moderation' ||
      activeTab === 'voting' ||
      activeTab === 'dashboard' ||
      activeTab === 'setup_receivers';

    if (!isProtectedAuditTab) return;

    const moduleAllowed =
      hasAuditRegisterAccess &&
      !(activeTab === 'dashboard' || activeTab === 'setup_receivers') &&
      !(activeTab === 'landing' && moduleVisibility.home_button === false) &&
      !(activeTab === 'entry' && moduleVisibility.entry === false) &&
      !((activeTab === 'register' || activeTab === 'moderation') && moduleVisibility.register === false) &&
      !(activeTab === 'return' && moduleVisibility.return === false) &&
      !(activeTab === 'voting' && moduleVisibility.voting === false);

    if (!moduleAllowed) {
      setActiveTab('archive');
    }
  }, [
    isAdmin,
    isAuthVerifying,
    hasAuditRegisterAccess,
    activeTab,
    moduleVisibility.archive,
    moduleVisibility.home_button,
    moduleVisibility.entry,
    moduleVisibility.register,
    moduleVisibility.return,
    moduleVisibility.voting,
  ]);
  
  const [wheelSettings, setWheelSettings] = useState<Record<string, boolean>>(() => getWheelSettings());

  const handleToggleWheelItem = async (itemId: string) => {
    const currentVal = wheelSettings[itemId] !== undefined ? wheelSettings[itemId] : true;
    const nextVal = !currentVal;
    const nextSettings = { ...wheelSettings, [itemId]: nextVal };
    setWheelSettings(nextSettings);
    saveWheelSettings(nextSettings);

    if (isSupabaseConfigured && supabase && typeof supabase.from === 'function') {
      try {
        await supabase
          .from('app_settings')
          .upsert({ key: `show_wheel_${itemId}`, value: nextVal }, { onConflict: 'key' });

        await supabase
          .from('app_settings')
          .upsert({ key: 'cycle_wheel_settings', value: JSON.stringify(nextSettings) }, { onConflict: 'key' });
      } catch (err) {
        console.error('Failed to sync cycle wheel settings to Supabase:', err);
      }
    }
  };
  
  const [contactLink, setContactLink] = useState<string>(() => {
    return localStorage.getItem('admin_contact_link') || 'https://wa.me/8801700000000';
  });

  const [allowPriorPeriodSettlement, setAllowPriorPeriodSettlement] = useState<boolean>(() => {
    return localStorage.getItem('allow_prior_period_settlement') === 'true';
  });

  const handleToggleAllowPriorPeriodSettlement = async () => {
    const nextVal = !allowPriorPeriodSettlement;
    setAllowPriorPeriodSettlement(nextVal);
    localStorage.setItem('allow_prior_period_settlement', String(nextVal));
    if (isSupabaseConfigured && supabase && typeof supabase.from === 'function') {
      try {
        await supabase
          .from('app_settings')
          .upsert({ key: 'allow_prior_period_settlement', value: nextVal }, { onConflict: 'key' });
      } catch (err) {
        console.error("Error updating allow_prior_period_settlement in supabase:", err);
      }
    }
  };

  const handleUpdateContactLink = async (newLink: string) => {
    setContactLink(newLink);
    localStorage.setItem('admin_contact_link', newLink);
    try {
      if (isSupabaseConfigured && supabase && typeof supabase.from === 'function') {
        const { error } = await supabase
          .from('app_settings')
          .upsert({ key: 'contact_link', value: newLink }, { onConflict: 'key' });
        if (error) {
          console.error("Error updating contact link in supabase:", error);
        }
      }
    } catch (err) {
      console.error("Error updating contact link:", err);
    }
  };
  
  // State for direct module entry from sidebar
  const [entryModule, setEntryModule] = useState<'settlement' | 'correspondence' | null>(null);
  
  // Register Selection State
  const [registerSubModule, setRegisterSubModule] = useState<'settlement' | 'correspondence' | null>(null);

  // New state for direct report selection from sidebar
  const [reportType, setReportType] = useState<string | null>(null);
  const [showAdminAlert, setShowAdminAlert] = useState(false);
  const [hasShownAlert, setHasShownAlert] = useState(false);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('is_dark_mode') === 'true';
  });

  const [themeId, setThemeId] = useState<string>(() => {
    return localStorage.getItem('app_theme_id') || 'royal-blue';
  });

  useEffect(() => {
    localStorage.setItem('app_theme_id', themeId);
  }, [themeId]);

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('is_dark_mode', String(darkMode));
  }, [darkMode]);

  // Protect admin dashboard: if logged out or not admin, never remain on dashboard
  useEffect(() => {
    if (!isAdmin && activeTab === 'dashboard') {
      setActiveTab('landing');
    }
  }, [isAdmin, activeTab]);

  useEffect(() => {
    // Intercept wheel/touchmove events globally when an interactive dropdown is active
    // This freezes the main page / table from scrolling, whilst preserving scrollbars and avoiding any shaking/flickering.
    const preventScroll = (e: WheelEvent | TouchEvent) => {
      if (document.body.getAttribute('data-scroll-locked') === 'true') {
        const target = e.target as HTMLElement;
        const scrollableElement = target.closest('.overscroll-contain') || 
                                  target.closest('.overflow-y-auto') || 
                                  target.closest('.overflow-auto') || 
                                  target.closest('.no-scrollbar') || 
                                  target.closest('.scrollbar-thin');
        const isMainContainer = scrollableElement?.tagName?.toLowerCase() === 'main' || 
                                scrollableElement?.classList?.contains('return-main-container') ||
                                scrollableElement?.classList?.contains('register-main-container');
        if (scrollableElement && !isMainContainer) {
          return;
        }
        e.preventDefault();
      }
    };
    window.addEventListener('wheel', preventScroll, { passive: false });
    window.addEventListener('touchmove', preventScroll, { passive: false });
    return () => {
      window.removeEventListener('wheel', preventScroll);
      window.removeEventListener('touchmove', preventScroll);
    };
  }, []);

  const [justSubmittedEntryId, setJustSubmittedEntryId] = useState<string | null>(null);
  const [viewSingleEntryId, setViewSingleEntryId] = useState<string | null>(null);

  const pendingEntries = useMemo(() => entries.filter(e => e.approvalStatus === 'pending'), [entries]);
  const pendingCorrespondence = useMemo(() => correspondenceEntries.filter(e => e.approvalStatus === 'pending'), [correspondenceEntries]);
  const totalPendingCount = pendingEntries.length + pendingCorrespondence.length;
  
  const [allPrevStats, setAllPrevStats] = useState<Record<string, CumulativeStats>>(() => {
    const emptyStats: CumulativeStats = { inv: 0, vRec: 0, vAdj: 0, iRec: 0, iAdj: 0, oRec: 0, oAdj: 0, entitiesSFI: {}, entitiesNonSFI: {} };
    try {
      const savedPrev = localStorage.getItem(PREV_STATS_KEY);
      if (savedPrev) {
        const parsed = JSON.parse(savedPrev);
        if (parsed && parsed.monthly) {
          return parsed;
        }
        if (parsed && typeof parsed === 'object') {
          return {
            monthly: parsed,
            quarterly: { ...emptyStats },
            halfYearly: { ...emptyStats },
            yearly: { ...emptyStats }
          };
        }
      }
    } catch (e) {}
    return {
      monthly: { ...emptyStats },
      quarterly: { ...emptyStats },
      halfYearly: { ...emptyStats },
      yearly: { ...emptyStats }
    };
  });

  const currentPrevStats = useMemo(() => {
    if (reportType?.includes('ষাণ্মাসিক')) return allPrevStats.halfYearly;
    if (reportType?.includes('বাৎসরিক')) return allPrevStats.yearly;
    return allPrevStats.monthly;
  }, [allPrevStats, reportType]);

  const handleSetCurrentPrevStats = (stats: CumulativeStats) => {
    setAllPrevStats(prev => {
      const updated = {
        monthly: stats,
        quarterly: stats,
        halfYearly: stats,
        yearly: stats
      };
      try {
        localStorage.setItem(PREV_STATS_KEY, JSON.stringify(updated));
      } catch (e) {
        console.error("Failed to save prev stats to localStorage:", e);
      }
      return updated;
    });

    if (isSupabaseConfigured && supabase && typeof supabase.from === 'function' && navigator.onLine) {
      Promise.resolve(
        supabase.from('settlement_entries').upsert({
          id: 'system_metadata_prev_stats',
          content: {
            monthly: stats,
            quarterly: stats,
            halfYearly: stats,
            yearly: stats
          }
        })
      ).catch(err => console.warn("Supabase prev_stats sync error:", err));
    }
  };

  const mainScrollRef = useRef<HTMLElement>(null);
  const [mainScrollbarWidth, setMainScrollbarWidth] = useState<number>(6);
  const prevArchiveSearchActiveRef = useRef<boolean>(false);

  useEffect(() => {
    const isNowActive = archiveSearchTerm.trim().length > 0;
    if (isNowActive && !prevArchiveSearchActiveRef.current && activeTab === 'archive' && mainScrollRef.current) {
      if (mainScrollRef.current.scrollTop > 0) {
        mainScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
    prevArchiveSearchActiveRef.current = isNowActive;
  }, [archiveSearchTerm, activeTab]);

  useLayoutEffect(() => {
    const el = mainScrollRef.current;
    if (!el) return;
    const measure = () => {
      const sb = Math.max(0, el.offsetWidth - el.clientWidth);
      setMainScrollbarWidth(sb);
    };
    measure();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(el);
    }
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [isAdmin, activeTab]);

  const isSyncPausedRef = useRef(false);
  const syncTimeoutRef = useRef<any>(null);

  const triggerPrevLedgersSync = () => {
    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
    }
    syncTimeoutRef.current = setTimeout(async () => {
      if (!isSupabaseConfigured || !navigator.onLine) return;
      
      const ledgers: Record<string, string> = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('qr') || key.startsWith('opening_balance_') || key.includes('prev_ledger') || key.includes('prior_balances'))) {
          const val = localStorage.getItem(key);
          if (val) ledgers[key] = val;
        }
      }
      const cutoffMonth = localStorage.getItem('opening_balance_cutoff_month') || '';

      try {
        await supabase.from('settlement_entries').upsert({
          id: 'system_metadata_prev_ledgers',
          content: {
            opening_balance_cutoff_month: cutoffMonth,
            ledgers
          }
        });
      } catch (err) {
        console.error("Error syncing previous ledgers to Supabase:", err);
      }
    }, 1000);
  };

  useEffect(() => {
    const originalSetItem = localStorage.setItem;
    const originalRemoveItem = localStorage.removeItem;

    (localStorage as any).setItem = function(key: string, value: string) {
      originalSetItem.apply(this, [key, value]);
      if (!isSyncPausedRef.current) {
        if (key === 'opening_balance_cutoff_month' || key.startsWith('qr') || key.includes('prev_ledger') || key.includes('prior_balances')) {
          triggerPrevLedgersSync();
        }
      }
    };

    (localStorage as any).removeItem = function(key: string) {
      originalRemoveItem.apply(this, [key]);
      if (!isSyncPausedRef.current) {
        if (key === 'opening_balance_cutoff_month' || key.startsWith('qr') || key.includes('prev_ledger') || key.includes('prior_balances')) {
          triggerPrevLedgersSync();
        }
      }
    };

    return () => {
      (localStorage as any).setItem = originalSetItem;
      (localStorage as any).removeItem = originalRemoveItem;
      if (syncTimeoutRef.current) {
        clearTimeout(syncTimeoutRef.current);
      }
    };
  }, []);

  const [navHistory, setNavHistory] = useState<any[]>([]);
  const [archiveCanGoBack, setArchiveCanGoBack] = useState(false);
  const isArchiveHomeMode = !hasAuditRegisterAccess && moduleVisibility.archive !== false;

  const pushHistory = (customPrevState?: any) => {
    const prevState = customPrevState || {
      activeTab,
      entryModule,
      registerSubModule,
      reportType,
      editingEntry,
      showPendingOnly,
      highlightSearch,
      showRegisterFilters,
    };

    setNavHistory(prev => {
      // Avoid identical duplicates at the top of the history stack
      if (prev.length > 0) {
        const top = prev[prev.length - 1];
        if (
          top.activeTab === prevState.activeTab &&
          top.entryModule === prevState.entryModule &&
          top.registerSubModule === prevState.registerSubModule &&
          top.reportType === prevState.reportType &&
          top.editingEntry === prevState.editingEntry &&
          top.showPendingOnly === prevState.showPendingOnly &&
          top.highlightSearch === prevState.highlightSearch &&
          top.showRegisterFilters === prevState.showRegisterFilters
        ) {
          return prev;
        }
      }
      const updated = [...prev, prevState];
      if (updated.length > 50) updated.shift();
      return updated;
    });
  };

  const handleSetReportType = (newReportType: string | null) => {
    if (newReportType !== reportType) {
      pushHistory();
      setReportType(newReportType);
    }
  };

  const goBack = () => {
    hasManualTabNavRef.current = true;
    // 1. Dispatch custom event for active modal to handle back action
    const event = new CustomEvent('app:goback', { cancelable: true });
    const wasHandled = !window.dispatchEvent(event);
    if (wasHandled) {
      return;
    }

    window.dispatchEvent(new CustomEvent('app-close-pending-modal'));

    // 2. Clear single entry modal if open
    if (viewSingleEntryId) {
      setViewSingleEntryId(null);
      return;
    }

    // 3. Clear editing entry if active
    if (editingEntry) {
      setEditingEntry(null);
      return;
    }

    // 4. Pop the last state from history stack
    if (navHistory.length > 0) {
      let targetIdx = navHistory.length - 1;
      if (isArchiveHomeMode) {
        while (targetIdx >= 0 && navHistory[targetIdx]?.activeTab === 'landing') {
          targetIdx -= 1;
        }
      }

      if (targetIdx >= 0) {
        const previousState = navHistory[targetIdx];
        setNavHistory(prev => prev.slice(0, targetIdx));

        // Restore the state
        if (previousState.activeTab !== undefined) setActiveTab(previousState.activeTab);
        if (previousState.entryModule !== undefined) setEntryModule(previousState.entryModule);
        if (previousState.registerSubModule !== undefined) setRegisterSubModule(previousState.registerSubModule);
        if (previousState.reportType !== undefined) setReportType(previousState.reportType);
        if (previousState.editingEntry !== undefined) setEditingEntry(previousState.editingEntry);
        if (previousState.showPendingOnly !== undefined) setShowPendingOnly(previousState.showPendingOnly);
        if (previousState.highlightSearch !== undefined) setHighlightSearch(previousState.highlightSearch);
        if (previousState.showRegisterFilters !== undefined) setShowRegisterFilters(previousState.showRegisterFilters);
      } else {
        setNavHistory([]);
        if (activeTab === 'return' && reportType) {
          setReportType(null);
        } else if (activeTab !== 'archive') {
          setActiveTab('archive');
        }
      }
    } else {
      // 5. Fallback: If no history, and inside a specific report, go back to report overview, or go to home/archive
      if (activeTab === 'return' && reportType) {
        setReportType(null);
      } else if (isArchiveHomeMode) {
        if (activeTab !== 'archive') {
          setActiveTab('archive');
        }
      } else if (activeTab !== 'landing') {
        setActiveTab('landing');
      }
    }
  };

  const handleTabChange = (tab: string, subModule?: 'settlement' | 'correspondence', rType?: string, searchTerm?: string) => {
    hasManualTabNavRef.current = true;
    window.dispatchEvent(new CustomEvent('app-close-pending-modal'));
    console.log("handleTabChange called with tab:", tab, "subModule:", subModule, "rType:", rType, "searchTerm:", searchTerm);
    
    // Protect admin-only tabs
    if ((tab === 'dashboard' || tab === 'setup_receivers' || tab === 'initial_balance' || tab === 'admin_analytics') && !isAdmin) {
      setActiveTab(hasAuditRegisterAccess && moduleVisibility.home_button !== false ? 'landing' : 'archive');
      return;
    }

    // Protect Audit Register tabs for non-admin users without explicit permission or disabled module switch
    if (!isAdmin) {
      const isDeniedByAccess =
        (tab === 'landing' && (!hasAuditRegisterAccess || moduleVisibility.home_button === false)) ||
        (tab === 'entry' && (!hasAuditRegisterAccess || moduleVisibility.entry === false)) ||
        ((tab === 'register' || tab === 'moderation') && (!hasAuditRegisterAccess || moduleVisibility.register === false)) ||
        (tab === 'return' && (!hasAuditRegisterAccess || moduleVisibility.return === false)) ||
        (tab === 'voting' && (!hasAuditRegisterAccess || moduleVisibility.voting === false));
      if (isDeniedByAccess) {
        setActiveTab('archive');
        return;
      }
    }

    pushHistory();
    setViewSingleEntryId(null);
    
    if (tab === 'moderation') {
      setActiveTab('register');
      const targetSubModule = subModule || (pendingEntries.length > 0 ? 'settlement' : 'correspondence');
      setRegisterSubModule(targetSubModule);
      setShowPendingOnly(true);
      setResetKey(0);
      return;
    }

    if (tab === activeTab && !subModule && !rType && !searchTerm) setResetKey(prev => prev + 1);
    else { 
      setActiveTab(tab); 
      setResetKey(0); 
    }
    
    // Reset moderation view when switching tabs unless explicitly going to moderation
    if (tab !== 'register') {
      setShowPendingOnly(false);
    }
    
    // Handle Direct Entry Modules
    if (tab === 'entry') {
      setEntryModule(subModule || 'correspondence');
    } else {
      setEntryModule(null);
    }

    // Handle Direct Register Modules
    if (tab === 'register') {
      setRegisterSubModule(subModule || 'correspondence');
      if (searchTerm) {
        setHighlightSearch(searchTerm);
        setShowRegisterFilters(true);
      } else {
        setHighlightSearch(null);
      }
    } else {
      setRegisterSubModule(null);
      setHighlightSearch(null);
    }

    // Handle Direct Report Selection
    if (tab === 'return') {
      setReportType(rType || null);
    } else {
      setReportType(null);
    }

    if (tab !== 'register') {
      setShowPendingOnly(false);
    }
  };

  const [highlightSearch, setHighlightSearch] = useState<string | null>(null);

  const navigateToEntry = (id: string, type: 'settlement' | 'correspondence', searchNo?: string) => {
    hasManualTabNavRef.current = true;
    window.dispatchEvent(new CustomEvent('app-close-pending-modal'));
    pushHistory();
    setViewSingleEntryId(null);
    setActiveTab('register');
    setRegisterSubModule(type);
    
    // Determine if the entry is pending or approved to set the correct view
    const isPending = entries.some(e => e.id === id && e.approvalStatus === 'pending') || 
                      correspondenceEntries.some(e => e.id === id && e.approvalStatus === 'pending');
    
    setShowPendingOnly(isPending);

    if (searchNo) {
      setHighlightSearch(searchNo);
      setShowRegisterFilters(true);
    } else {
      setHighlightSearch(null);
    }
    // Scroll to top first to ensure the table is visible
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('app-close-pending-modal'));
  }, [activeTab, entryModule, registerSubModule, reportType]);

  // --- AUTO SYNC LOGIC ---
  const syncOfflineData = async () => {
    if (!isSupabaseConfigured) return;
    const queue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
    if (queue.length === 0) return;

    console.log(`Syncing ${queue.length} offline entries...`);
    const successfulSyncs: string[] = [];

    for (const entry of queue) {
      try {
        const { error } = await supabase.from('settlement_entries').upsert({ id: entry.id, content: entry });
        if (!error) {
          successfulSyncs.push(entry.id);
        }
      } catch (err) {
        console.error("Sync failed for entry:", entry.id, err);
      }
    }

    const remainingQueue = queue.filter((entry: any) => !successfulSyncs.includes(entry.id));
    if (remainingQueue.length === 0) {
      localStorage.removeItem(OFFLINE_QUEUE_KEY);
      console.log("All offline data synced successfully.");
    } else {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remainingQueue));
    }
  };

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      syncOfflineData();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    
    // Initial check on load
    if (navigator.onLine) syncOfflineData();

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // STRICT AUTO-ADMIN DETECTION
  useEffect(() => {
    const handleAdminSync = (email?: string) => {
      console.log("handleAdminSync called with email:", email);
      if (email) {
        const cleanEmail = email.trim().toLowerCase();
        localStorage.setItem('audit_doc_logged_in_user_email', cleanEmail);
        if (cleanEmail === 'jamaluddinkh3424@gmail.com') {
          console.log("User is admin based on verified Google Auth email");
          setUserEmail(cleanEmail);
          setIsAdmin(true);
          setIsLockedMode(false); // Auto-unlock for admin
          localStorage.removeItem('unauthorized_user_detected');
          if (!localStorage.getItem('ledger_login_timestamp')) {
            localStorage.setItem('ledger_login_timestamp', Date.now().toString());
          }
          // Sync existing previous ledgers to Supabase if any exist locally
          let hasLocalLedgers = false;
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && (key.startsWith('qr2_') || key.startsWith('qr3_') || key.startsWith('qr4_') || key.startsWith('qr5_') || key.startsWith('qr6_'))) {
              hasLocalLedgers = true;
              break;
            }
          }
          if (hasLocalLedgers) {
            triggerPrevLedgersSync();
          }
        } else {
          console.log("User is guest logged in based on email");
          setUserEmail(cleanEmail);
          setIsAdmin(false);
          setIsLockedMode(true);
          localStorage.removeItem(ADMIN_MODE_KEY);
          localStorage.removeItem('ledger_admin_email_v1');
          localStorage.removeItem('ledger_admin_password_v1');
          localStorage.removeItem('unauthorized_user_detected');
        }
      } else {
        setUserEmail(null);
        setIsAdmin(false);
        setIsLockedMode(true);
        localStorage.removeItem('audit_doc_logged_in_user_email');
        localStorage.removeItem('audit_doc_current_user_email');
        localStorage.removeItem(ADMIN_MODE_KEY);
        localStorage.removeItem('ledger_admin_email_v1');
        localStorage.removeItem('ledger_admin_password_v1');
      }
    };

    const cleanTrailingHash = () => {
      try {
        const { href, pathname, search, hash } = window.location;
        if (href.endsWith('#') || hash === '#') {
          window.history.replaceState(window.history.state, document.title, pathname + search);
        }
      } catch (e) {}
    };

    const cleanPostOAuthHash = () => {
      try {
        const { href, pathname, search, hash } = window.location;
        if (
          href.endsWith('#') ||
          hash === '#' ||
          hash.includes('access_token=') ||
          hash.includes('refresh_token=') ||
          hash.includes('provider_token=') ||
          hash.includes('error=')
        ) {
          window.history.replaceState(window.history.state, document.title, pathname + search);
        }
      } catch (e) {}
    };

    cleanTrailingHash();
    window.addEventListener('hashchange', cleanTrailingHash);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      handleAdminSync(session?.user?.email);
      setIsAuthVerifying(false);
      fetchSettings(); // Re-fetch settings on auth change
      if (_event === 'SIGNED_IN' || _event === 'TOKEN_REFRESHED' || _event === 'USER_UPDATED' || session) {
        setTimeout(cleanPostOAuthHash, 0);
      } else {
        setTimeout(cleanTrailingHash, 0);
      }
      console.log("Auth State Changed:", _event, session?.user?.email);
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      handleAdminSync(session?.user?.email);
      setIsAuthVerifying(false);
      cleanPostOAuthHash();
      setTimeout(cleanPostOAuthHash, 50);
    }).catch(() => {
      setIsAuthVerifying(false);
      cleanTrailingHash();
    });

    const authFallbackTimer = setTimeout(() => {
      setIsAuthVerifying(false);
      cleanTrailingHash();
    }, 4000);

    // Sync Global Settings (Visibility & Contact Link)
    const fetchSettings = async () => {
      if (!isSupabaseConfigured) {
        console.log("সুপাবেজ (Supabase) কনফিগার করা নেই। লোকাল ডেটা ব্যবহার করা হচ্ছে।");
        return;
      }
      if (!supabase || typeof supabase.from !== 'function') {
        console.warn("সুপাবেজ (Supabase) কনফিগার করা নেই। সেটিংস সিঙ্ক্রোনাইজেশন কাজ করবে না।");
        return;
      }

      try {
        const { data, error } = await supabase
          .from('app_settings')
          .select('key, value');
        
        if (!error && data) {
          const newVisibility = { ...moduleVisibility };
          data.forEach((setting: any) => {
            if (setting.key === 'contact_link') {
              if (setting.value) {
                setContactLink(setting.value);
                localStorage.setItem('admin_contact_link', setting.value);
              }
            } else if (setting.key === 'allow_prior_period_settlement') {
              const boolVal = setting.value === true || setting.value === 'true';
              setAllowPriorPeriodSettlement(boolVal);
              localStorage.setItem('allow_prior_period_settlement', String(boolVal));
            } else if (setting.key === 'cycle_wheel_settings' && setting.value) {
              try {
                const settingsObj = typeof setting.value === 'string' ? JSON.parse(setting.value) : setting.value;
                if (settingsObj && typeof settingsObj === 'object') {
                  setWheelSettings(prev => ({ ...prev, ...settingsObj }));
                }
              } catch (e) {
                console.error("Error parsing cycle_wheel_settings from Supabase:", e);
              }
            } else if (setting.key && setting.key.startsWith('show_wheel_')) {
              const wheelItemId = setting.key.replace('show_wheel_', '');
              const boolVal = setting.value === true || setting.value === 'true';
              setWheelSettings(prev => ({ ...prev, [wheelItemId]: boolVal }));
            } else if (setting.key === 'module_visibility_settings' && setting.value) {
              try {
                const visObj = typeof setting.value === 'string' ? JSON.parse(setting.value) : setting.value;
                if (visObj && typeof visObj === 'object') {
                  Object.keys(visObj).forEach((k) => {
                    if (k in newVisibility) {
                      (newVisibility as any)[k] = visObj[k] !== false && visObj[k] !== 'false';
                    }
                  });
                }
              } catch (e) {}
            } else if (setting.key && setting.key.startsWith('show_')) {
              const key = setting.key.replace('show_', '');
              if (key in newVisibility) {
                (newVisibility as any)[key] = setting.value !== false && setting.value !== 'false';
              }
            }
          });
          setModuleVisibility(newVisibility);
          try {
            localStorage.setItem('ledger_module_visibility_v1', JSON.stringify(newVisibility));
          } catch (e) {}
        } else if (error) {
          console.warn("Supabase app_settings fetch skipped (using local config):", error.message || error);
        }
      } catch (err: any) {
        console.warn("সেটিংস লোড করতে সমস্যা হয়েছে (লোকাল সেটিংস সচল):", err?.message || err);
      }
    };

    fetchSettings();

    let settingsSubscription: { unsubscribe: () => void } | null = null;
    if (isSupabaseConfigured) {
      settingsSubscription = supabase
        .channel('app_settings_changes')
        .on('postgres_changes', { 
          event: '*', 
          schema: 'public', 
          table: 'app_settings'
        }, (payload: any) => {
          if (payload.new) {
            if (payload.new.key === 'contact_link') {
              if (payload.new.value) {
                setContactLink(payload.new.value);
                localStorage.setItem('admin_contact_link', payload.new.value);
              }
            } else if (payload.new.key === 'allow_prior_period_settlement') {
              const boolVal = payload.new.value === true || payload.new.value === 'true';
              setAllowPriorPeriodSettlement(boolVal);
              localStorage.setItem('allow_prior_period_settlement', String(boolVal));
            } else if (payload.new.key === 'cycle_wheel_settings' && payload.new.value) {
              try {
                const settingsObj = typeof payload.new.value === 'string' ? JSON.parse(payload.new.value) : payload.new.value;
                if (settingsObj && typeof settingsObj === 'object') {
                  setWheelSettings(prev => ({ ...prev, ...settingsObj }));
                }
              } catch (e) {
                console.error("Error parsing realtime cycle_wheel_settings:", e);
              }
            } else if (payload.new.key && payload.new.key.startsWith('show_wheel_')) {
              const wheelItemId = payload.new.key.replace('show_wheel_', '');
              const boolVal = payload.new.value === true || payload.new.value === 'true';
              setWheelSettings(prev => ({ ...prev, [wheelItemId]: boolVal }));
            } else if (payload.new.key === 'module_visibility_settings' && payload.new.value) {
              try {
                const visObj = typeof payload.new.value === 'string' ? JSON.parse(payload.new.value) : payload.new.value;
                if (visObj && typeof visObj === 'object') {
                  setModuleVisibility(prev => {
                    const updated = { ...prev, ...visObj };
                    try { localStorage.setItem('ledger_module_visibility_v1', JSON.stringify(updated)); } catch (e) {}
                    return updated;
                  });
                }
              } catch (e) {}
            } else if (payload.new.key && payload.new.key.startsWith('show_')) {
              const key = payload.new.key.replace('show_', '');
              const boolVal = payload.new.value !== false && payload.new.value !== 'false';
              setModuleVisibility(prev => {
                if (key in prev) {
                  const updated = { ...prev, [key]: boolVal };
                  try { localStorage.setItem('ledger_module_visibility_v1', JSON.stringify(updated)); } catch (e) {}
                  return updated;
                }
                return prev;
              });
            }
          }
        })
        .subscribe();
    }

    return () => {
      clearTimeout(authFallbackTimer);
      window.removeEventListener('hashchange', cleanTrailingHash);
      subscription.unsubscribe();
      if (settingsSubscription) {
        settingsSubscription.unsubscribe();
      }
    };
  }, []);

  // Proactive Admin Notification Effect
  useEffect(() => {
    if (isAdmin && totalPendingCount > 0 && !hasShownAlert && !isLoading) {
      setShowAdminAlert(true);
      setHasShownAlert(true);
    }
  }, [isAdmin, totalPendingCount, hasShownAlert, isLoading]);

  useEffect(() => {
    if (mainScrollRef.current) mainScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeTab, resetKey, entryModule, registerSubModule, reportType]);

  useEffect(() => {
    const fetchData = async () => {
      if (!isDataLoaded) {
        setIsLoading(true);
      }
      try {
        console.log("fetchData started");
        const savedPrev = localStorage.getItem(PREV_STATS_KEY);
        if (savedPrev) {
          const parsed = JSON.parse(savedPrev);
          if (parsed.monthly) {
            setAllPrevStats(parsed);
          } else {
            // Migration: put old data into monthly and initialize others
            const migrated = {
              monthly: parsed,
              quarterly: { inv: 0, vRec: 0, vAdj: 0, iRec: 0, iAdj: 0, oRec: 0, oAdj: 0, entitiesSFI: {}, entitiesNonSFI: {} },
              halfYearly: { inv: 0, vRec: 0, vAdj: 0, iRec: 0, iAdj: 0, oRec: 0, oAdj: 0, entitiesSFI: {}, entitiesNonSFI: {} },
              yearly: { inv: 0, vRec: 0, vAdj: 0, iRec: 0, iAdj: 0, oRec: 0, oAdj: 0, entitiesSFI: {}, entitiesNonSFI: {} }
            };
            setAllPrevStats(migrated);
          }
        }
        const savedLock = localStorage.getItem(LOCK_MODE_KEY);
        if (savedLock !== null) setIsLockedMode(JSON.parse(savedLock));

        let data: any[] | null = null;
        let error: any = null;

        if (isSupabaseConfigured) {
          const res = await supabase.from('settlement_entries').select('*');
          data = res.data;
          error = res.error;
        }

        if (!error && data) {
          const processedEntries: SettlementEntry[] = [];
          const corrEntries: any[] = [];
          
          data.forEach((row: any) => {
            if (!row || !row.id) return;
            
            // Safe content parsing
            let content = row.content;
            if (typeof content === 'string') {
              try { content = JSON.parse(content); } catch (e) { return; }
            }
            if (!content) return;

            if (row.id === 'system_metadata_prev_stats') {
              if (content.monthly) {
                setAllPrevStats(content);
                localStorage.setItem(PREV_STATS_KEY, JSON.stringify(content));
              } else {
                // Migration: put old data into monthly and initialize others
                const migrated = {
                  monthly: content,
                  quarterly: { inv: 0, vRec: 0, vAdj: 0, iRec: 0, iAdj: 0, oRec: 0, oAdj: 0, entitiesSFI: {}, entitiesNonSFI: {} },
                  halfYearly: { inv: 0, vRec: 0, vAdj: 0, iRec: 0, iAdj: 0, oRec: 0, oAdj: 0, entitiesSFI: {}, entitiesNonSFI: {} },
                  yearly: { inv: 0, vRec: 0, vAdj: 0, iRec: 0, iAdj: 0, oRec: 0, oAdj: 0, entitiesSFI: {}, entitiesNonSFI: {} }
                };
                setAllPrevStats(migrated);
                localStorage.setItem(PREV_STATS_KEY, JSON.stringify(migrated));
              }
              window.dispatchEvent(new CustomEvent('prev_stats_updated'));
            } else if (row.id === 'doc_whitelisted_emails') {
              if (Array.isArray(content)) {
                const cleanList = Array.from(new Set(content.map((e: unknown) => String(e).trim().toLowerCase()).filter(Boolean)));
                setWhitelistedEmails(cleanList);
                try { localStorage.setItem('audit_doc_whitelisted_emails', JSON.stringify(cleanList)); } catch (e) {}
              }
            } else if (row.id === 'doc_audit_register_emails') {
              if (Array.isArray(content)) {
                const cleanList = Array.from(new Set(content.map((e: unknown) => String(e).trim().toLowerCase()).filter(Boolean)));
                setAuditRegisterEmails(cleanList);
                try { localStorage.setItem('audit_doc_audit_register_emails', JSON.stringify(cleanList)); } catch (e) {}
              }
            } else if (row.id === 'system_metadata_prev_ledgers') {
              isSyncPausedRef.current = true;
              if (content.opening_balance_cutoff_month) {
                localStorage.setItem('opening_balance_cutoff_month', content.opening_balance_cutoff_month);
              }
              if (content.ledgers) {
                Object.entries(content.ledgers).forEach(([k, v]) => {
                  localStorage.setItem(k, v as string);
                });
              }
              isSyncPausedRef.current = false;
              window.dispatchEvent(new CustomEvent('prev_ledgers_updated'));
            } else if (!isNonRegisterSystemRow(row.id, content)) {
              // Distinguish between entry types - robust check
              const isCorrespondence = content.type === 'correspondence' || (content.description !== undefined && content.description !== null);
              
              // Ensure type and ID are set correctly in the content object for consistent handling
              const normalizedContent = {
                ...content,
                id: row.id, // Ensure ID matches the database row ID
                type: isCorrespondence ? 'correspondence' : 'settlement'
              };

              if (isCorrespondence) {
                corrEntries.push(normalizedContent);
              } else {
                processedEntries.push(normalizedContent);
              }
            }
          });
          
          console.log(`Fetched ${processedEntries.length} settlement and ${corrEntries.length} correspondence entries from Supabase`);
          
          setEntries(processedEntries);
          setCorrespondenceEntries(corrEntries);
          
          // Securely save to local offline backup
          localStorage.setItem('cached_settlement_entries', JSON.stringify(processedEntries));
          localStorage.setItem('cached_correspondence_entries', JSON.stringify(corrEntries));
        } else {
          console.log("Supabase fetch unavailable or empty, checking offline local storage backup...");
          const localSettlements = localStorage.getItem('cached_settlement_entries');
          const localCorrespondence = localStorage.getItem('cached_correspondence_entries');
          
          if (localSettlements) {
            const parsedSet = (JSON.parse(localSettlements) || []).filter(
              (item: any) => item && !isNonRegisterSystemRow(item.id, item)
            );
            console.log(`Loaded ${parsedSet.length} settlement entries from local backup cache`);
            setEntries(parsedSet);
          }
          if (localCorrespondence) {
            const parsedCorr = (JSON.parse(localCorrespondence) || []).filter(
              (item: any) => item && !isNonRegisterSystemRow(item.id, item)
            );
            console.log(`Loaded ${parsedCorr.length} correspondence entries from local backup cache`);
            setCorrespondenceEntries(parsedCorr);
          }
        }
      } catch (e) {
        console.error('Data loading error:', e);
        // Fallback on error
        const localSettlements = localStorage.getItem('cached_settlement_entries');
        const localCorrespondence = localStorage.getItem('cached_correspondence_entries');
        if (localSettlements) {
          setEntries(
            (JSON.parse(localSettlements) || []).filter(
              (item: any) => item && !isNonRegisterSystemRow(item.id, item)
            )
          );
        }
        if (localCorrespondence) {
          setCorrespondenceEntries(
            (JSON.parse(localCorrespondence) || []).filter(
              (item: any) => item && !isNonRegisterSystemRow(item.id, item)
            )
          );
        }
      } finally { 
        console.log("fetchData finally called");
        setIsLoading(false); 
        setIsDataLoaded(true);
      }
    };
    fetchData();
  }, [userEmail, isAdmin]);

  // Sync state changes back to local storage cache immediately when data has loaded
  useEffect(() => {
    if (isDataLoaded) {
      localStorage.setItem('cached_settlement_entries', JSON.stringify(entries));
    }
  }, [entries, isDataLoaded]);

  useEffect(() => {
    if (isDataLoaded) {
      localStorage.setItem('cached_correspondence_entries', JSON.stringify(correspondenceEntries));
    }
  }, [correspondenceEntries, isDataLoaded]);

  // Auto-sync correspondence updates (letter no/date, diary, archive) and normalize dates to DD/MM/YYYY
  useEffect(() => {
    if (!isDataLoaded) return;

    setEntries(prevEntries => {
      if (prevEntries.length === 0) return prevEntries;
      let hasAnyChange = false;
      let reconciled = prevEntries;

      if (correspondenceEntries && correspondenceEntries.length > 0) {
        correspondenceEntries.forEach(corr => {
          const { updatedSettlements, hasChanges } = syncCorrespondenceToSettlements(corr, reconciled);
          if (hasChanges) {
            reconciled = updatedSettlements;
            hasAnyChange = true;
          }
        });
      }

      // Ensure all settlement entries have dates normalized strictly to DD/MM/YYYY (দিন/মাস/বছর)
      reconciled = reconciled.map(se => {
        const { updatedSe, hasChanged } = normalizeSettlementDates(se);
        if (hasChanged) {
          hasAnyChange = true;
          return updatedSe;
        }
        return se;
      });

      if (hasAnyChange) {
        reconciled.forEach(se => {
          const orig = prevEntries.find(p => p.id === se.id);
          if (orig && (
            orig.letterNoDate !== se.letterNoDate || 
            orig.workpaperNoDate !== se.workpaperNoDate || 
            orig.issueLetterNoDate !== se.issueLetterNoDate ||
            orig.meetingWorkpaper !== se.meetingWorkpaper ||
            orig.archiveNo !== se.archiveNo
          )) {
            if (navigator.onLine) {
              supabase.from('settlement_entries').upsert({ id: se.id, content: se });
            }
          }
        });
        return reconciled;
      }

      return prevEntries;
    });
  }, [correspondenceEntries, isDataLoaded]);

  useEffect(() => {
    const syncPrevStats = async () => {
      if (!isDataLoaded) return;
      if (Object.keys(allPrevStats.monthly.entitiesSFI).length > 0 || 
          Object.keys(allPrevStats.quarterly.entitiesSFI).length > 0 ||
          Object.keys(allPrevStats.halfYearly.entitiesSFI).length > 0 ||
          Object.keys(allPrevStats.yearly.entitiesSFI).length > 0) {
        if (navigator.onLine) {
          await supabase.from('settlement_entries').upsert({ 
            id: 'system_metadata_prev_stats', 
            content: allPrevStats 
          });
        }
        localStorage.setItem(PREV_STATS_KEY, JSON.stringify(allPrevStats));
      }
    };
    syncPrevStats();
  }, [allPrevStats, isDataLoaded]);

  const cycleInfo = useMemo(() => getCurrentCycle(), []);
  const cycleLabelBengali = useMemo(() => toBengaliDigits(cycleInfo.label), [cycleInfo.label]);

  const handleAddOrUpdateEntry = async (data: any) => {
    // If data comes from Correspondence Module, it will have a specific structure
    const isCorrespondence = data.description !== undefined && data.description !== null;

    if (editingEntry && !isAdmin) {
      alert("দুঃখিত, শুধুমাত্র এডমিন তথ্য এডিট করতে পারেন।");
      return;
    }

    const status = editingEntry 
      ? (editingEntry.approvalStatus || 'approved') 
      : (isAdmin ? 'approved' : 'pending');

    let entryToSync: any;

    if (editingEntry) {
      entryToSync = { 
        ...editingEntry, 
        ...data, 
        approvalStatus: status,
        type: isCorrespondence ? 'correspondence' : 'settlement',
        ...(isCorrespondence ? {} : { isManuallyEdited: true })
      };
      
      // Update the correct list without unnecessarily mutating the other list
      if (isCorrespondence) {
        setEntries(prev => prev.filter(e => e.id !== editingEntry.id));
        setCorrespondenceEntries(prev => {
          const exists = prev.some(e => e.id === editingEntry.id);
          return exists ? prev.map(e => e.id === editingEntry.id ? entryToSync : e) : [entryToSync, ...prev];
        });
        setEntries(prev => {
          const { updatedSettlements, hasChanges } = syncCorrespondenceToSettlements(entryToSync, prev, true);
          if (hasChanges) {
            updatedSettlements.forEach(se => {
              const orig = prev.find(p => p.id === se.id);
              if (orig && orig !== se) {
                if (navigator.onLine) {
                  supabase.from('settlement_entries').upsert({ id: se.id, content: se });
                }
              }
            });
            return updatedSettlements;
          }
          return prev;
        });
      } else {
        setCorrespondenceEntries(prev => {
          const filtered = prev.some(e => e.id === editingEntry.id) ? prev.filter(e => e.id !== editingEntry.id) : prev;
          if (entryToSync.correspondenceId) {
            return filtered.map(c => {
              if (c.id === entryToSync.correspondenceId) {
                const updatedCorr = {
                  ...c,
                  ...(entryToSync.diaryNo ? { diaryNo: entryToSync.diaryNo } : {}),
                  ...(entryToSync.diaryDate ? { diaryDate: entryToSync.diaryDate } : {}),
                  ...(entryToSync.letterNo ? { letterNo: entryToSync.letterNo } : {}),
                  ...(entryToSync.issueNo ? { issueLetterNo: entryToSync.issueNo } : {})
                };
                if (navigator.onLine) {
                  supabase.from('settlement_entries').upsert({ id: updatedCorr.id, content: updatedCorr });
                }
                return updatedCorr;
              }
              return c;
            });
          }
          return filtered;
        });
        setEntries(prev => {
          const exists = prev.some(e => e.id === editingEntry.id);
          return exists ? prev.map(e => e.id === editingEntry.id ? entryToSync : e) : [...prev, entryToSync];
        });
      }
      
      setEditingEntry(null);
    } else {
      const newId = generateId();
      entryToSync = { 
        ...data, 
        id: newId, 
        userEmail: userEmail,
        type: isCorrespondence ? 'correspondence' : 'settlement',
        sl: isCorrespondence ? correspondenceEntries.length + 1 : entries.length + 1, 
        createdAt: new Date().toISOString(),
        approvalStatus: status
      };
      
      if (isCorrespondence) {
        setCorrespondenceEntries(prev => [entryToSync, ...prev]);
        setEntries(prev => {
          const { updatedSettlements, hasChanges } = syncCorrespondenceToSettlements(entryToSync, prev);
          if (hasChanges) {
            updatedSettlements.forEach(se => {
              const orig = prev.find(p => p.id === se.id);
              if (orig && orig !== se) {
                if (navigator.onLine) {
                  supabase.from('settlement_entries').upsert({ id: se.id, content: se });
                }
              }
            });
            return updatedSettlements;
          }
          return prev;
        });
      } else {
        setEntries(prev => [...prev, entryToSync]);
      }
    }
    
    setJustSubmittedEntryId(entryToSync.id);

    // OFFLINE HANDLING
    if (!navigator.onLine) {
      const queue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify([...queue, entryToSync]));
      alert("ইন্টারনেট সংযোগ নেই। তথ্যটি আপনার ডিভাইসে (Offline Queue) জমা রাখা হয়েছে এবং ইন্টারনেট সংযোগ পাওয়ার সাথে সাথে এটি স্বয়ংক্রিয়ভাবে মূল ডাটাবেজে সংরক্ষিত হবে।");
    } else {
      await supabase.from('settlement_entries').upsert({ id: entryToSync.id, content: entryToSync });
    }
    return entryToSync;
  };

  // Specialized update handler for inline fields (date/person) to avoid jumping tabs
  const handleInlineUpdateEntry = async (updatedEntry: any) => {
    const isCorrespondence = updatedEntry.type === 'correspondence' || (updatedEntry.description !== undefined && updatedEntry.description !== null);
    
    if (isCorrespondence) {
      setCorrespondenceEntries(prev => prev.map(e => e.id === updatedEntry.id ? updatedEntry : e));
      setEntries(prev => {
        const { updatedSettlements, hasChanges } = syncCorrespondenceToSettlements(updatedEntry, prev);
        if (hasChanges) {
          updatedSettlements.forEach(se => {
            const orig = prev.find(p => p.id === se.id);
            if (orig && orig !== se) {
              if (navigator.onLine) {
                supabase.from('settlement_entries').upsert({ id: se.id, content: se });
              }
            }
          });
          return updatedSettlements;
        }
        return prev;
      });
    } else {
      setEntries(prev => prev.map(e => e.id === updatedEntry.id ? updatedEntry : e));
    }
    
    // Silent sync to DB
    if (navigator.onLine) {
      await supabase.from('settlement_entries').upsert({ id: updatedEntry.id, content: updatedEntry });
    } else {
      const queue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify([...queue, updatedEntry]));
    }
  };

  const handleViewRegister = (module: 'settlement' | 'correspondence', entryId?: string) => {
    pushHistory();
    setActiveTab('register');
    setRegisterSubModule(module);

    const targetId = entryId || justSubmittedEntryId;
    if (!isAdmin && targetId) {
      setViewSingleEntryId(targetId);
      const isPending = entries.some(e => e.id === targetId && e.approvalStatus === 'pending') || 
                        correspondenceEntries.some(e => e.id === targetId && e.approvalStatus === 'pending');
      setShowPendingOnly(isPending);
    } else {
      setViewSingleEntryId(null);
    }
  };

  const handleApproveEntry = async (id: string) => {
    if (!isAdmin) {
      alert("দুঃখিত, শুধুমাত্র এডমিন অনুমোদন দিতে পারেন।");
      return;
    }
    const entry = [...entries, ...correspondenceEntries].find(e => e.id === id);
    if (!entry) return;
    
    const updatedEntry = { ...entry, approvalStatus: 'approved' as const };
    
    if (entry.type === 'correspondence') {
      setCorrespondenceEntries(prev => prev.map(e => e.id === id ? updatedEntry : e));
    } else {
      setEntries(prev => prev.map(e => e.id === id ? updatedEntry : e));
    }

    if (navigator.onLine) {
      await supabase.from('settlement_entries').upsert({ id: updatedEntry.id, content: updatedEntry });
    } else {
      const queue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify([...queue, updatedEntry]));
    }
  };

  const handleRejectEntry = async (id: string) => {
    if (!isAdmin) return;
    if (!window.confirm("আপনি কি নিশ্চিতভাবে এই এন্ট্রিটি প্রত্যাখ্যান করতে চান? এটি মুছে ফেলা হবে।")) return;
    
    setEntries(prev => prev.filter(e => e.id !== id));
    setCorrespondenceEntries(prev => prev.filter(e => e.id !== id));
    
    if (navigator.onLine) {
      await supabase.from('settlement_entries').delete().eq('id', id);
    } else {
      const queue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue.filter((e: any) => e.id !== id)));
    }
  };

  const handleDelete = async (id: string, paraId?: string) => {
    if (!isAdmin) {
      alert("দুঃখিত, শুধুমাত্র এডমিন তথ্য মুছে ফেলতে পারেন।");
      return;
    }

    if (paraId) {
      const entry = entries.find(e => e.id === id);
      if (!entry) return;

      const remainingParas = entry.paragraphs.filter(p => p.id !== paraId);
      const mRaisedCountRaw = entry.manualRaisedCount?.toString().trim() || "";
      const hasRaisedData = (mRaisedCountRaw !== "" && mRaisedCountRaw !== "0" && mRaisedCountRaw !== "০") || 
                            (entry.manualRaisedAmount !== null && entry.manualRaisedAmount !== 0);
      
      if (remainingParas.length === 0 && !hasRaisedData) {
        setEntries(prev => prev.filter(e => e.id !== id));
        if (navigator.onLine) {
          await supabase.from('settlement_entries').delete().eq('id', id);
        } else {
          const queue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
          localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue.filter((e: any) => e.id !== id)));
        }
      } else {
        const updatedEntry = { ...entry, paragraphs: remainingParas };
        setEntries(prev => prev.map(e => e.id === id ? updatedEntry : e));
        if (navigator.onLine) {
          await supabase.from('settlement_entries').upsert({ id: id, content: updatedEntry });
        } else {
          const queue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
          localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify([...queue, updatedEntry]));
        }
      }
    } else {
      // For correspondence and other single-level entries
      setEntries(prev => prev.filter(e => e.id !== id));
      setCorrespondenceEntries(prev => prev.filter(e => e.id !== id));
      
      if (navigator.onLine) {
        // Correspondence entries are also stored in 'settlement_entries' table
        const { error } = await supabase.from('settlement_entries').delete().eq('id', id);
        if (error) {
          console.error("Error deleting entry:", error);
          alert("তথ্যটি মুছে ফেলতে সমস্যা হয়েছে। আবার চেষ্টা করুন।");
        }
      } else {
        const queue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
        localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue.filter((e: any) => e.id !== id)));
      }
    }
  };

  const handleViewEntries = (name: string, type: 'settlement' | 'correspondence') => {
    pushHistory();
    setRegisterSubModule(type);
    setActiveTab('register');
    setHighlightSearch(name);
    setShowRegisterFilters(true);
  };

  const approvedEntries = useMemo(() => entries.filter(e => e.approvalStatus === 'approved' || !e.approvalStatus), [entries]);
  const approvedCorrespondence = useMemo(() => correspondenceEntries.filter(e => e.approvalStatus === 'approved' || !e.approvalStatus), [correspondenceEntries]);

  const displayedPendingEntries = useMemo(() => {
    if (!isAdmin) {
      if (viewSingleEntryId) {
        return pendingEntries.filter(e => e.id === viewSingleEntryId);
      }
      if (userEmail) {
        return pendingEntries.filter(e => e.userEmail === userEmail || e.id === justSubmittedEntryId);
      }
      if (justSubmittedEntryId) {
        return pendingEntries.filter(e => e.id === justSubmittedEntryId);
      }
      return pendingEntries.filter(e => e.userEmail === userEmail);
    }
    return pendingEntries;
  }, [pendingEntries, isAdmin, viewSingleEntryId, userEmail, justSubmittedEntryId]);

  const displayedPendingCorrespondence = useMemo(() => {
    if (!isAdmin) {
      if (viewSingleEntryId) {
        return pendingCorrespondence.filter(e => e.id === viewSingleEntryId);
      }
      if (userEmail) {
        return pendingCorrespondence.filter(e => e.userEmail === userEmail || e.id === justSubmittedEntryId);
      }
      if (justSubmittedEntryId) {
        return pendingCorrespondence.filter(e => e.id === justSubmittedEntryId);
      }
      return pendingCorrespondence.filter(e => e.userEmail === userEmail);
    }
    return pendingCorrespondence;
  }, [pendingCorrespondence, isAdmin, viewSingleEntryId, userEmail, justSubmittedEntryId]);

  const displayedApprovedEntries = useMemo(() => {
    if (!isAdmin && viewSingleEntryId) {
      return approvedEntries.filter(e => e.id === viewSingleEntryId);
    }
    return approvedEntries;
  }, [approvedEntries, isAdmin, viewSingleEntryId]);

  const displayedApprovedCorrespondence = useMemo(() => {
    if (!isAdmin && viewSingleEntryId) {
      return approvedCorrespondence.filter(e => e.id === viewSingleEntryId);
    }
    return approvedCorrespondence;
  }, [approvedCorrespondence, isAdmin, viewSingleEntryId]);
  
  const unassignedCorrespondence = useMemo(() => {
    return approvedCorrespondence.filter(e => 
      (!e.receiverName || e.receiverName.trim() === "") && 
      (!e.presentedToName || e.presentedToName.trim() === "")
    );
  }, [approvedCorrespondence]);
  
  const branchSuggestions: GroupOption[] = useMemo(() => {
    const branches = new Set<string>();
    entries.forEach(e => {
      if (e.branchName) branches.add(e.branchName);
    });
    correspondenceEntries.forEach(e => {
      if (e.branchName) branches.add(e.branchName);
    });
    const sortedBranches = Array.from(branches).sort();
    return sortedBranches.length > 0 ? [{ label: 'পূর্বের শাখা তালিকা', options: sortedBranches }] : [];
  }, [entries, correspondenceEntries]);

  const handleAutoLogout = async () => {
    setUserEmail(null);
    setIsAdmin(false);
    setIsLockedMode(true);
    localStorage.removeItem('audit_doc_logged_in_user_email');
    localStorage.removeItem('audit_doc_current_user_email');
    localStorage.removeItem(ADMIN_MODE_KEY);
    localStorage.removeItem('ledger_admin_access_v1');
    localStorage.removeItem('ledger_admin_email_v1');
    localStorage.removeItem('unauthorized_user_detected');
    localStorage.removeItem('show_admin_login_portal');
    localStorage.removeItem('ledger_login_timestamp');
    try {
      if (isSupabaseConfigured && supabase) {
        await supabase.auth.signOut();
      }
    } catch (e) {
      console.error("Error signing out:", e);
    }
    setActiveTab('landing');
    setEntryModule(null);
    setRegisterSubModule(null);
    setReportType(null);
    alert("নিরাপত্তা জনিত কারণে আপনার ৪ ঘন্টার সেশন শেষ হয়েছে এবং আপনি স্বয়ংক্রিয়ভাবে লগআউট হয়েছেন।");
  };

  const handleLogout = async () => {
    if (window.confirm("আপনি কি এডমিন একাউন্ট থেকে লগআউট করতে চান?")) {
      setUserEmail(null);
      setIsAdmin(false);
      setIsLockedMode(true);
      localStorage.removeItem('audit_doc_logged_in_user_email');
      localStorage.removeItem('audit_doc_current_user_email');
      localStorage.removeItem(ADMIN_MODE_KEY);
      localStorage.removeItem('ledger_admin_access_v1');
      localStorage.removeItem('ledger_admin_email_v1');
      localStorage.removeItem('unauthorized_user_detected');
      localStorage.removeItem('show_admin_login_portal');
      localStorage.removeItem('ledger_login_timestamp');
      try {
        if (isSupabaseConfigured && supabase) {
          await supabase.auth.signOut();
        }
      } catch (e) {
        console.error("Error signing out:", e);
      }
      setActiveTab('landing');
      setEntryModule(null);
      setRegisterSubModule(null);
      setReportType(null);
    }
  };

  const handleNavbarGoogleSignIn = async () => {
    setIsGoogleNavbarLoading(true);
    try {
      localStorage.setItem('audit_oauth_return_tab', activeTab || 'archive');
    } catch (e) {}
    const res = await signInWithGoogle();
    if (res?.error) {
      setIsGoogleNavbarLoading(false);
      try {
        localStorage.removeItem('audit_oauth_return_tab');
      } catch (e) {}
    }
  };

  const handleNavbarGoogleSignOut = async () => {
    setUserEmail(null);
    localStorage.removeItem('audit_doc_logged_in_user_email');
    localStorage.removeItem('audit_doc_current_user_email');
    try {
      if (isSupabaseConfigured && supabase) {
        await supabase.auth.signOut();
      }
    } catch (e) {}
    setActiveTab('archive');
    setEntryModule(null);
    setRegisterSubModule(null);
    setReportType(null);
  };

  // Auto-logout background session check every 10 seconds (pauses during active admin uploads)
  useEffect(() => {
    if (!isAdmin) return;

    const isUploadActive = () => {
      const locks = (window as any).__auditAdminUploadLocks;
      return locks instanceof Set && locks.size > 0;
    };

    const checkTimeout = () => {
      const loginTimeStr = localStorage.getItem('ledger_login_timestamp');
      if (loginTimeStr) {
        const loginTime = parseInt(loginTimeStr, 10);
        const currentTime = Date.now();
        const duration = currentTime - loginTime;
        // 4 hours = 14400000 ms
        if (duration >= 14400000) {
          if (isUploadActive()) {
            localStorage.setItem('ledger_login_timestamp', currentTime.toString());
            return;
          }
          handleAutoLogout();
        }
      } else {
        localStorage.setItem('ledger_login_timestamp', Date.now().toString());
      }
    };

    let finishTimer: ReturnType<typeof setTimeout> | null = null;
    const handleUploadFinished = () => {
      if (finishTimer) clearTimeout(finishTimer);
      finishTimer = setTimeout(() => {
        if (!isUploadActive()) {
          checkTimeout();
        }
      }, 900);
    };

    checkTimeout();
    const interval = setInterval(checkTimeout, 10000);
    window.addEventListener('admin-upload-finished', handleUploadFinished);
    return () => {
      clearInterval(interval);
      if (finishTimer) clearTimeout(finishTimer);
      window.removeEventListener('admin-upload-finished', handleUploadFinished);
    };
  }, [isAdmin]);

  const handleExportDatabase = () => {
    try {
      const ledgers: Record<string, string> = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('qr2_') || key.startsWith('qr3_') || key.startsWith('qr4_') || key.startsWith('qr5_') || key.startsWith('qr6_'))) {
          const val = localStorage.getItem(key);
          if (val) ledgers[key] = val;
        }
      }
      const cutoffMonth = localStorage.getItem('opening_balance_cutoff_month') || '';

      const exportData = {
        exportedAt: new Date().toISOString(),
        version: "1.0.0",
        settlementEntries: entries,
        correspondenceEntries: correspondenceEntries,
        allPrevStats: allPrevStats,
        moduleVisibility: moduleVisibility,
        prevLedgers: {
          opening_balance_cutoff_month: cutoffMonth,
          ledgers
        }
      };

      const jsonString = JSON.stringify(exportData, null, 2);
      const blob = new Blob([jsonString], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      
      const downloadAnchor = document.createElement('a');
      downloadAnchor.href = url;
      downloadAnchor.download = `audit_ledger_backup_${new Date().toISOString().slice(0,10)}.json`;
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      document.body.removeChild(downloadAnchor);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Export database error:", error);
      alert("ডাটাবেস এক্সপোর্ট করার সময় একটি ত্রুটি ঘটেছে।");
    }
  };

  const handleImportDatabase = async (file: File) => {
    try {
      const text = await file.text();
      const importData = JSON.parse(text);

      if (!importData || typeof importData !== 'object') {
        throw new Error("Invalid format");
      }

      // Safe checks for mandatory lists
      const importedSettlements = Array.isArray(importData.settlementEntries) ? importData.settlementEntries : [];
      const importedCorrespondence = Array.isArray(importData.correspondenceEntries) ? importData.correspondenceEntries : [];
      const importedPrevStats = importData.allPrevStats;
      const importedVisibility = importData.moduleVisibility;
      const importedPrevLedgers = importData.prevLedgers;

      if (importedSettlements.length === 0 && importedCorrespondence.length === 0) {
        if (!window.confirm("ইমপোর্ট করা ফাইলে কোনো এন্ট্রি পাওয়া যায়নি। আপনি কি তবুও শূন্য ডাটাবেস দিয়ে বর্তমান ডাটা প্রতিস্থাপন করতে চান?")) {
          return;
        }
      } else {
        if (!window.confirm(`আপনি কি আমদানিকৃত ${importedSettlements.length}টি সেটেলমেন্ট এবং ${importedCorrespondence.length}টি করেসপনডেন্স এন্ট্রি দিয়ে আপনার বর্তমান ডাটাবেস আপডেট করতে চান?`)) {
          return;
        }
      }

      // Update Local State first
      setEntries(importedSettlements);
      setCorrespondenceEntries(importedCorrespondence);
      if (importedPrevStats) {
        setAllPrevStats(importedPrevStats);
        localStorage.setItem(PREV_STATS_KEY, JSON.stringify(importedPrevStats));
      }
      if (importedPrevLedgers) {
        isSyncPausedRef.current = true;
        if (importedPrevLedgers.opening_balance_cutoff_month) {
          localStorage.setItem('opening_balance_cutoff_month', importedPrevLedgers.opening_balance_cutoff_month);
        }
        if (importedPrevLedgers.ledgers) {
          Object.entries(importedPrevLedgers.ledgers).forEach(([k, v]) => {
            localStorage.setItem(k, v as string);
          });
        }
        isSyncPausedRef.current = false;
      }
      if (importedVisibility) {
        setModuleVisibility(importedVisibility);
      }

      // Store in Localstorage offline caches
      localStorage.setItem('cached_settlement_entries', JSON.stringify(importedSettlements));
      localStorage.setItem('cached_correspondence_entries', JSON.stringify(importedCorrespondence));

      // Attempt to upsert/write back to Supabase if config is valid
      if (isOnline) {
        alert("ডাটাবেস সফলভাবে ইমপোর্ট করা হয়েছে এবং ব্যাকগ্রাউন্ডে দূরবর্তী ডেটাবেসের সাথে সিঙ্ক করা হচ্ছে।");
        
        const allSystemRows: { id: string; content: any }[] = [];
        importedSettlements.forEach((e: any) => {
          allSystemRows.push({ id: e.id, content: e });
        });
        importedCorrespondence.forEach((e: any) => {
          allSystemRows.push({ id: e.id, content: e });
        });
        if (importedPrevStats) {
          allSystemRows.push({ id: 'system_metadata_prev_stats', content: importedPrevStats });
        }
        if (importedPrevLedgers) {
          allSystemRows.push({ id: 'system_metadata_prev_ledgers', content: importedPrevLedgers });
        }

        // Upload in background chunk by chunk to prevent overload
        for (const row of allSystemRows) {
          try {
            await supabase.from('settlement_entries').upsert({ id: row.id, content: row.content });
          } catch (e) {
            console.error("Backing up rows to cloud error", e);
          }
        }
      } else {
        alert("ডাটাবেস সফলভাবে লোড করা হয়েছে অফলাইন মোডে। এটি পরে অনলাইনের সাথে সিঙ্ক হবে।");
      }
    } catch (error) {
      console.error("Import database error:", error);
      alert("ডাটা ফাইল নির্বাচন অথবা ফাইলে ভুল ফরম্যাটের কারণে আমদানি ব্যর্থ হয়েছে। সঠিক ব্যাকআপ .json ফাইল যাচাই করুন।");
    }
  };

  const viewMode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('mode');
  }, []);

  const isDirectMode = viewMode === 'vote' || viewMode === 'poll';

  const currentTheme = useMemo(() => {
    return THEMES.find(t => t.id === themeId) || THEMES[0];
  }, [themeId]);

  const dynamicThemeCSS = useMemo(() => {
    const primaryRgb = hexToRgb(currentTheme.primary);
    const hoverRgb = hexToRgb(currentTheme.hover);
    return `
      :root {
        --primary-theme-color: ${currentTheme.primary};
        --primary-theme-hover: ${currentTheme.hover};
        --primary-theme-light: ${currentTheme.light};
        --primary-theme-start: ${currentTheme.gradientStart};
        --primary-theme-end: ${currentTheme.gradientEnd};
        --primary-theme-rgb: ${primaryRgb};
        --primary-theme-hover-rgb: ${hoverRgb};
        --landing-bg-start: rgba(${primaryRgb}, 0.12);
        --landing-bg-mid: rgba(${primaryRgb}, 0.04);
        --landing-bg-end: rgba(${primaryRgb}, 0.08);
        --landing-bg-inner-start: rgba(${primaryRgb}, 0.15);
        --landing-bg-inner-mid: rgba(${primaryRgb}, 0.02);
        --landing-bg-inner-end: rgba(${primaryRgb}, 0.06);
      }

      /* Core overrides for primary/indigo colors */
      .bg-blue-600, .bg-indigo-600, .bg-gradient-to-tr.from-indigo-500.via-blue-600.to-indigo-700 {
        background-color: var(--primary-theme-color) !important;
        background-image: none !important;
      }
      .bg-gradient-to-br.from-blue-600.to-indigo-700,
      .bg-gradient-to-r.from-blue-600.to-indigo-600 {
        background: linear-gradient(135deg, var(--primary-theme-start), var(--primary-theme-end)) !important;
      }
      .hover\\:bg-blue-500:hover, .hover\\:bg-indigo-500:hover, .hover\\:bg-blue-600:hover, .hover\\:bg-indigo-600:hover {
        background-color: var(--primary-theme-hover) !important;
      }
      .text-blue-600, .text-indigo-600, .text-blue-700, .text-indigo-700 {
        color: var(--primary-theme-color) !important;
      }
      .hover\\:text-blue-600:hover, .hover\\:text-indigo-600:hover {
        color: var(--primary-theme-color) !important;
      }
      .border-blue-500, .border-indigo-500, .border-blue-600, .border-indigo-600 {
        border-color: var(--primary-theme-color) !important;
      }
      .bg-blue-50, .bg-indigo-50 {
        background-color: var(--primary-theme-light) !important;
        color: var(--primary-theme-hover) !important;
      }
      .bg-blue-500\\/5, .bg-indigo-500\\/5, .bg-blue-600\\/5, .bg-indigo-600\\/5 {
        background-color: rgba(${primaryRgb}, 0.05) !important;
      }
      .bg-blue-500\\/10, .bg-indigo-500\\/10, .bg-blue-600\\/10, .bg-indigo-600\\/10 {
        background-color: rgba(${primaryRgb}, 0.1) !important;
      }
      .shadow-blue-500\\/10, .shadow-indigo-500\\/10 {
        --tw-shadow-color: rgba(${primaryRgb}, 0.1) !important;
      }
      .shadow-blue-900\\/20, .shadow-indigo-900\\/20 {
        --tw-shadow-color: rgba(${hoverRgb}, 0.2) !important;
      }
      .from-blue-600, .from-indigo-600, .from-indigo-500 {
        --tw-gradient-from: var(--primary-theme-start) !important;
        --tw-gradient-stops: var(--primary-theme-start), var(--primary-theme-end) !important;
      }
      .via-blue-600, .via-indigo-600 {
        --tw-gradient-stops: var(--primary-theme-start), var(--primary-theme-color), var(--primary-theme-end) !important;
      }
      .to-blue-700, .to-indigo-700 {
        --tw-gradient-to: var(--primary-theme-end) !important;
      }
      
      /* Overrides for dynamic components */
      .text-indigo-600\\/70 {
        color: rgba(${primaryRgb}, 0.7) !important;
      }
      .border-indigo-100, .border-blue-100 {
        border-color: rgba(${primaryRgb}, 0.2) !important;
      }
      .hover\\:border-indigo-100:hover, .hover\\:border-blue-100:hover {
        border-color: rgba(${primaryRgb}, 0.4) !important;
      }

      /* Premium Landing Page Theme Integrations */
      .landing-main-container,
      .dark .landing-main-container {
        background-color: var(--primary-theme-light) !important;
      }

      .landing-hero-card {
        background: radial-gradient(120% 90% at 50% 0%, #ffffff 0%, rgba(255, 255, 255, 0.98) 40%, rgba(${primaryRgb}, 0.03) 100%) !important;
        backdrop-filter: blur(24px);
        -webkit-backdrop-filter: blur(24px);
        border: 1px solid rgba(203, 213, 225, 0.85) !important;
        box-shadow: 
          0 1px 3px 0 rgba(15, 23, 42, 0.03),
          0 8px 20px -4px rgba(${hoverRgb}, 0.06),
          0 24px 48px -8px rgba(${hoverRgb}, 0.07),
          0 40px 80px -16px rgba(${hoverRgb}, 0.05),
          inset 0 1.5px 0 0 rgba(255, 255, 255, 1),
          inset 0 0 0 1px rgba(255, 255, 255, 0.8),
          inset 0 -1px 0 0 rgba(226, 232, 240, 0.5) !important;
      }

      .landing-tag-intro {
        background: linear-gradient(90deg, rgba(${primaryRgb}, 0.08) 0%, rgba(${primaryRgb}, 0.15) 100%) !important;
        color: var(--primary-theme-color) !important;
        border: 1px solid rgba(${primaryRgb}, 0.2) !important;
      }

      .landing-sector-text {
        color: var(--primary-theme-hover) !important;
        background: linear-gradient(135deg, rgba(${primaryRgb}, 0.06) 0%, rgba(${primaryRgb}, 0.15) 100%) !important;
        border: 1.5px solid rgba(${primaryRgb}, 0.28) !important;
        box-shadow: 
          0 2px 4px rgba(${primaryRgb}, 0.05),
          0 8px 16px -4px rgba(${primaryRgb}, 0.03),
          inset 0 1px 0 rgba(255, 255, 255, 0.8) !important;
      }

      .landing-shield-bg {
        background: linear-gradient(135deg, var(--primary-theme-start), var(--primary-theme-end)) !important;
      }
    `;
  }, [currentTheme]);

  if (isLoading && activeTab !== 'archive') {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <style>{dynamicThemeCSS}</style>
        <div className="relative">
          <div className="w-20 h-20 border-4 border-blue-100 border-t-blue-600 rounded-full animate-spin"></div>
          <div className="absolute inset-0 flex items-center justify-center">
            <Sparkles className="text-blue-600 animate-pulse" size={32} />
          </div>
        </div>
        <h2 className="mt-6 text-2xl font-bold text-slate-800 animate-pulse">সিস্টেম লোড হচ্ছে...</h2>
        <p className="mt-2 text-slate-500">অনুগ্রহ করে অপেক্ষা করুন</p>
      </div>
    );
  }

  // Direct Mode: Show only the VotingSystem without any other UI elements
  if (isDirectMode) {
    return (
      <div className="h-full overflow-y-auto bg-slate-50 p-4 md:p-8 flex items-center justify-center font-bengali">
        <style>{dynamicThemeCSS}</style>
        <div className="w-full max-w-6xl">
          <VotingSystem isAdmin={false} initialTab={viewMode === 'poll' ? 'poll' : 'vote'} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex fixed inset-0 lg:static lg:inset-auto lg:h-full lg:max-h-full bg-slate-50 overflow-hidden font-bengali print:static print:h-auto print:overflow-visible">
      <style>{dynamicThemeCSS}</style>
      {isAdmin && (
        <div className={`no-print h-full relative z-[10000] transition-all duration-300 ease-in-out overflow-hidden hidden lg:block ${isSidebarOpen ? 'w-[126px]' : 'w-0'}`}>
          <Sidebar 
            activeTab={activeTab} setActiveTab={handleTabChange} 
            onToggleVisibility={() => setIsSidebarOpen(false)}
            isLockedMode={isLockedMode} setIsLockedMode={setIsLockedMode}
            isAdmin={isAdmin} setIsAdmin={setIsAdmin}
            onLogout={handleLogout}
            onOpenChangePassword={() => setShowChangePassword(true)}
            pendingCount={totalPendingCount}
            entryModule={entryModule}
            registerSubModule={registerSubModule}
            reportType={reportType}
            highlightSearch={highlightSearch}
            moduleVisibility={moduleVisibility}
            showPendingOnly={showPendingOnly}
            userEmail={userEmail}
            isSidebarOpen={isSidebarOpen}
            showAdminLogin={showAdminLogin}
            setShowAdminLogin={setShowAdminLogin}
          />
        </div>
      )}

      {(() => {
        const isNavbarRendered = isAdmin || moduleVisibility.navbar !== false;
        const isFrostedOverlayMode = isNavbarRendered && activeTab !== 'register' && activeTab !== 'return';
        const isVaultBackfillBarVisible = Boolean(
          vaultBackfillOverlay &&
          !vaultBackfillOverlay.isModalOpen &&
          (vaultBackfillOverlay.isRunning || (Boolean(vaultBackfillOverlay.message) && !dismissedBackfillFloating)) &&
          (isAdmin || vaultBackfillOverlay.isRunning || Boolean(vaultBackfillOverlay.message))
        );
        const isAgentUploadBarVisible = Boolean(agentUploadOverlay && agentUploadOverlay.visible);
        const hasTopDockedBar = isVaultBackfillBarVisible || isAgentUploadBarVisible;

        return (
      <div className="flex-1 min-h-0 h-full flex flex-col min-w-0 relative">
        {isNavbarRendered && (
          <div className={
            isFrostedOverlayMode
              ? "no-print shrink-0 absolute top-0 left-0 right-0 z-[100] w-full"
              : "no-print shrink-0 sticky top-0 z-[100] w-full bg-slate-900 shadow-md"
          }>
            <Navbar 
              activeTab={activeTab} setActiveTab={handleTabChange} onDemoLoad={() => {}}
              isLockedMode={isLockedMode} setIsLockedMode={setIsLockedMode}
              onExportSystem={handleExportDatabase} onImportSystem={handleImportDatabase}
              isAdmin={isAdmin} setIsAdmin={setIsAdmin} cycleLabel={cycleLabelBengali}
              showRegisterFilters={showRegisterFilters} setShowRegisterFilters={setShowRegisterFilters}
              onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)} isSidebarOpen={isSidebarOpen}
              pendingEntries={[...pendingEntries, ...pendingCorrespondence]}
              unassignedEntries={unassignedCorrespondence}
              onApprove={handleApproveEntry}
              onReject={handleRejectEntry}
              setShowPendingOnly={setShowPendingOnly}
              onOpenLogin={() => setShowAdminLogin(true)}
              onLogout={handleLogout}
              isDarkMode={darkMode}
              onToggleDarkMode={() => setDarkMode(!darkMode)}
              entryModule={entryModule}
              registerSubModule={registerSubModule}
              reportType={reportType}
              contactLink={contactLink}
              onGoBack={goBack}
              canGoBack={!isArchiveHomeMode || activeTab !== 'archive' || archiveCanGoBack}
              hasHistory={navHistory.length > 0}
              moduleVisibility={moduleVisibility}
              hasAuditRegisterAccess={hasAuditRegisterAccess}
              userEmail={userEmail}
              onGoogleSignIn={handleNavbarGoogleSignIn}
              onGoogleSignOut={handleNavbarGoogleSignOut}
              isGoogleAuthLoading={isGoogleNavbarLoading}
              activeArchiveCategory={activeArchiveCategory}
              onSelectArchiveCategory={(cat) => {
                setActiveArchiveCategory(cat);
                window.dispatchEvent(new CustomEvent('archive-set-category', { detail: cat }));
              }}
              archiveCategoryCounts={archiveCategoryCounts}
              archiveSearchTerm={archiveSearchTerm}
              onChangeArchiveSearch={(term) => {
                setArchiveSearchTerm(term);
                window.dispatchEvent(new CustomEvent('archive-set-search', { detail: term }));
              }}
              archiveViewMode={archiveViewMode}
              onToggleArchiveViewMode={() => {
                const next = archiveViewMode === 'grid' ? 'list' : 'grid';
                setArchiveViewMode(next);
                window.dispatchEvent(new CustomEvent('archive-set-view-mode', { detail: next }));
              }}
              adminArchiveToolbarState={adminArchiveToolbarState}
              rightScrollbarOffset={mainScrollbarWidth}
              isFrostedGlass={isFrostedOverlayMode}
            />
          </div>
        )}

        <div className={isFrostedOverlayMode && hasTopDockedBar ? 'pt-[45px] shrink-0' : 'contents'}>
        {/* Non-blocking Single-Line Docked Vault Backfill Bar (Below Navbar, never covered by Sidebar or covering page content) */}
        {vaultBackfillOverlay &&
          !vaultBackfillOverlay.isModalOpen &&
          (vaultBackfillOverlay.isRunning || (Boolean(vaultBackfillOverlay.message) && !dismissedBackfillFloating)) &&
          (isAdmin || vaultBackfillOverlay.isRunning || Boolean(vaultBackfillOverlay.message)) && (
            <div
              className={`no-print shrink-0 w-full border-b overflow-y-auto overflow-x-hidden ${
                vaultBackfillOverlay.isRunning
                  ? 'bg-indigo-50 border-indigo-200 text-slate-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-950'
              }`}
              style={{
                scrollbarGutter: activeTab === 'landing' ? 'auto' : 'stable'
              }}
            >
              <div className="px-2 md:px-4 max-w-full mx-auto w-full py-1.5 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {vaultBackfillOverlay.isRunning ? (
                  <Loader2 size={14} className="text-indigo-600 animate-spin shrink-0" />
                ) : (
                  <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                )}
                <span className="text-xs font-black shrink-0 tabular-nums">
                  {vaultBackfillOverlay.isRunning
                    ? `ভল্ট ব্যাকফিল চলছে (${toBengaliDigits(vaultBackfillOverlay.processed)}/${toBengaliDigits(vaultBackfillOverlay.total)} · ${toBengaliDigits(Math.round((vaultBackfillOverlay.processed / Math.max(1, vaultBackfillOverlay.total)) * 100))}%)`
                    : 'ভল্ট ব্যাকফিল সম্পন্ন'}
                </span>
                {vaultBackfillOverlay.isRunning ? (
                  <span
                    className="hidden sm:inline truncate min-w-0 text-[11px] font-medium text-slate-600"
                    title={vaultBackfillOverlay.currentTitle}
                  >
                    — &ldquo;{vaultBackfillOverlay.currentTitle}&rdquo;
                  </span>
                ) : (
                  vaultBackfillOverlay.message && (
                    <span
                      className="hidden sm:inline truncate min-w-0 text-[11px] font-bold text-emerald-800"
                      title={vaultBackfillOverlay.message}
                    >
                      — {vaultBackfillOverlay.message}
                    </span>
                  )
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {vaultBackfillOverlay.isRunning && (
                  <div className="hidden md:block w-28 lg:w-36 h-1.5 rounded-full bg-white overflow-hidden border border-indigo-200 shrink-0">
                    <div
                      className="h-full bg-indigo-600 transition-all duration-300"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (vaultBackfillOverlay.processed / Math.max(1, vaultBackfillOverlay.total)) * 100
                          )
                        )}%`
                      }}
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (activeTab !== 'archive') {
                      handleTabChange('archive');
                    }
                    setTimeout(() => {
                      window.dispatchEvent(new CustomEvent('vault-backfill-open-modal'));
                    }, 40);
                  }}
                  className="px-2.5 py-1 bg-white hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-black cursor-pointer flex items-center gap-1 transition-colors shrink-0"
                  title="মূল স্ক্যানার বড় করে দেখুন"
                >
                  <Maximize2 size={11} />
                  <span>বড় করুন</span>
                </button>

                {vaultBackfillOverlay.isRunning ? (
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('vault-backfill-stop'))}
                    className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10px] font-black cursor-pointer flex items-center gap-1 transition-colors shrink-0"
                    title="ব্যাকফিল বিরতি দিন"
                  >
                    <XCircle size={11} />
                    <span>থামান</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDismissedBackfillFloating(true)}
                    className="p-1 text-emerald-700 hover:text-emerald-950 hover:bg-emerald-100 rounded-lg cursor-pointer transition-colors shrink-0"
                    title="সরান"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
              </div>
            </div>
          )}

        {/* Non-blocking Single-Line Docked Agent Document Upload Bar (Below Navbar, never overlapping forms or cards) */}
        {agentUploadOverlay && agentUploadOverlay.visible && (() => {
          const isAllCompletedClean =
            !agentUploadOverlay.isRunning &&
            agentUploadOverlay.doneCount > 0 &&
            agentUploadOverlay.errorCount === 0 &&
            agentUploadOverlay.queuedCount === 0;
          const pct =
            agentUploadOverlay.totalCount > 0
              ? Math.round((agentUploadOverlay.doneCount / agentUploadOverlay.totalCount) * 100)
              : 0;

          return (
            <div
              className={`no-print shrink-0 w-full border-b overflow-y-auto overflow-x-hidden ${
                agentUploadOverlay.isRunning
                  ? 'bg-indigo-50 border-indigo-200 text-slate-900'
                  : isAllCompletedClean
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-amber-50 border-amber-200 text-amber-950'
              }`}
              style={{
                scrollbarGutter: activeTab === 'landing' ? 'auto' : 'stable'
              }}
              role="status"
              aria-live="polite"
            >
              <div className="px-2 md:px-4 max-w-full mx-auto w-full py-1.5 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {agentUploadOverlay.isRunning ? (
                  <Loader2 size={14} className="text-indigo-600 animate-spin shrink-0" />
                ) : isAllCompletedClean ? (
                  <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                )}
                <span className="text-xs font-black shrink-0 tabular-nums">
                  {agentUploadOverlay.isRunning
                    ? `চলমান আপলোড (${toBengaliDigits(agentUploadOverlay.doneCount)}/${toBengaliDigits(Math.max(1, agentUploadOverlay.totalCount))} সম্পন্ন${agentUploadOverlay.totalCount > 0 ? ` · ${toBengaliDigits(pct)}%` : ''})`
                    : isAllCompletedClean
                    ? `আপলোড সম্পন্ন (${toBengaliDigits(agentUploadOverlay.doneCount)}/${toBengaliDigits(agentUploadOverlay.totalCount)})`
                    : `আপলোড বিরতি (${toBengaliDigits(agentUploadOverlay.doneCount)}/${toBengaliDigits(agentUploadOverlay.totalCount)} সম্পন্ন)`}
                </span>
                {agentUploadOverlay.currentTitle && (
                  <span
                    className={`hidden sm:inline truncate min-w-0 text-[11px] font-medium ${
                      isAllCompletedClean ? 'text-emerald-800 font-bold' : 'text-slate-600'
                    }`}
                    title={`${agentUploadOverlay.currentTitle}${agentUploadOverlay.statusLine ? ` — ${agentUploadOverlay.statusLine}` : ''}`}
                  >
                    — &ldquo;{agentUploadOverlay.currentTitle}&rdquo;
                    {agentUploadOverlay.statusLine ? ` · ${agentUploadOverlay.statusLine}` : ''}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {agentUploadOverlay.isRunning && (
                  <div className="hidden md:block w-28 lg:w-36 h-1.5 rounded-full bg-white overflow-hidden border border-indigo-200 shrink-0">
                    <div
                      className="h-full bg-indigo-600 transition-all duration-300"
                      style={{ width: `${Math.max(8, pct)}%` }}
                    />
                  </div>
                )}

                {isAllCompletedClean && (
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('agent-upload-open-pending'))}
                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black cursor-pointer flex items-center gap-1 transition-colors shrink-0"
                    title="অপেক্ষমাণ সার্কুলার তালিকায় যান"
                  >
                    <span>অপেক্ষমাণ দেখুন</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent('agent-upload-expand'))}
                  className="px-2.5 py-1 bg-white hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-black cursor-pointer flex items-center gap-1 transition-colors shrink-0"
                  title="মূল আপলোড স্ক্রিনে ফিরে যান"
                >
                  <Maximize2 size={11} />
                  <span>বড় করুন</span>
                </button>

                {agentUploadOverlay.isRunning ? (
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('agent-upload-stop'))}
                    className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10px] font-black cursor-pointer flex items-center gap-1 transition-colors shrink-0"
                    title="বাকিগুলো থামান"
                  >
                    <XCircle size={11} />
                    <span>থামান</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('agent-upload-dismiss'))}
                    className="p-1 text-emerald-700 hover:text-emerald-950 hover:bg-emerald-100 rounded-lg cursor-pointer transition-colors shrink-0"
                    title="সরান"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
              </div>
            </div>
          );
        })()}

        </div>

        <main 
          ref={mainScrollRef} 
          className={`flex-1 min-h-0 ${
            activeTab === 'landing' 
              ? 'overflow-y-auto md:overflow-y-auto flex flex-col items-center justify-start p-2 sm:p-3 md:px-6 md:py-3.5 landing-main-container' 
              : activeTab === 'return' 
                ? 'overflow-auto return-main-container' 
                : activeTab === 'register'
                  ? 'overflow-auto register-main-container' 
                  : 'overflow-auto'
          } relative scroll-smooth overscroll-y-contain bg-white`} 
          style={{ 
            scrollbarGutter: activeTab === 'landing' ? 'auto' : 'stable',
            paddingTop: isFrostedOverlayMode && !hasTopDockedBar
              ? (activeTab === 'landing' ? '59px' : '45px')
              : undefined
          }}
        >
          {activeTab === 'landing' && <AnimatedPremiumBg />}
          <div 
            className={
              activeTab === 'landing' 
                ? "relative z-10 w-full max-w-[1880px] xl:max-w-[1880px] mx-auto flex flex-col animate-fade-in my-0 min-h-full h-auto py-0 flex-auto shrink-0 justify-start" 
                : activeTab === 'return'
                  ? "px-0 max-w-full mx-auto w-full flex flex-col pt-0 pb-0" 
                  : activeTab === 'register'
                    ? "px-2 md:px-4 max-w-full mx-auto w-full flex flex-col pt-4 md:pt-8 pb-4 md:pb-8"
                    : `px-2 md:px-4 max-w-full mx-auto w-full flex flex-col pt-4 md:pt-8 pb-4 md:pb-8`
            }
            style={{ minHeight: activeTab === 'landing' ? 'max(100%, max-content)' : undefined }}
          >
            <div 
              className={activeTab === 'landing' ? "flex-auto shrink-0 flex flex-col min-h-full h-auto" : "flex-1 min-h-0 flex flex-col"}
              style={{ minHeight: activeTab === 'landing' ? 'max(100%, max-content)' : undefined }}
            >
              
              {activeTab === 'setup_receivers' && isAdmin && (
                <ReceiverManagement 
                  isAdmin={isAdmin} 
                  onViewEntries={handleViewEntries}
                  onBack={() => handleTabChange('landing')}
                  entries={entries}
                  correspondenceEntries={correspondenceEntries}
                  onUpdateEntries={(newEntries, newCorrEntries) => {
                    setEntries(newEntries);
                    setCorrespondenceEntries(newCorrEntries);
                  }}
                />
              )}

          {activeTab === 'landing' && (isAdmin || (hasAuditRegisterAccess && moduleVisibility.home_button !== false)) && (
                <LandingPage 
                  entries={approvedEntries} 
                  setActiveTab={handleTabChange} 
                  cycleLabel={cycleLabelBengali} 
                  isLockedMode={isLockedMode} 
                  isAdmin={isAdmin}
                  pendingCount={totalPendingCount}
                  onShowPending={() => handleTabChange('moderation')}
                  moduleVisibility={moduleVisibility}
                  wheelSettings={wheelSettings}
                  onOpenSpecialLogin={() => setShowAdminLogin(true)}
                />
              )}
              
              {activeTab === 'entry' && (isAdmin || (hasAuditRegisterAccess && moduleVisibility.entry !== false)) && <SettlementForm key={`entry-reset-${resetKey}`} onAdd={handleAddOrUpdateEntry} onViewRegister={handleViewRegister} nextSl={entries.length + 1} branchSuggestions={branchSuggestions} initialEntry={editingEntry} onCancel={() => { pushHistory(); setEditingEntry(null); setActiveTab('register'); }} isAdmin={isAdmin} userEmail={userEmail} preSelectedModule={entryModule} correspondenceEntries={correspondenceEntries} entries={entries} navigateToEntry={navigateToEntry} moduleVisibility={moduleVisibility} allowPriorPeriodSettlement={allowPriorPeriodSettlement} />}
              
              {activeTab === 'register' && (isAdmin || (hasAuditRegisterAccess && moduleVisibility.register !== false)) && (
                <div className="w-full relative">
                  {!isAdmin && viewSingleEntryId && (
                    <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between text-emerald-900 text-sm font-bold no-print mb-4 gap-3">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 size={18} className="text-emerald-600" />
                        <span>আপনি সম্প্রতি জমাকৃত এন্ট্রিটি দেখছেন।</span>
                      </div>
                      <button 
                        onClick={() => setViewSingleEntryId(null)}
                        className="px-4 py-1.5 bg-emerald-600 text-white rounded-xl text-xs font-black hover:bg-emerald-700 transition-all shadow-sm cursor-pointer"
                      >
                        সকল এন্ট্রি দেখুন
                      </button>
                    </div>
                  )}

                  {showPendingOnly ? (
                    <div className="space-y-8 animate-in fade-in duration-700">
                      <div className="flex items-center justify-between no-print mb-4">
                      </div>

                      {(displayedPendingEntries.length > 0 || displayedPendingCorrespondence.length > 0) ? (
                        <div className="bg-amber-50/50 border-2 border-dashed border-amber-200 p-8 rounded-[2.5rem] text-center space-y-3">
                           <h3 className="text-xl font-black text-amber-900">অপেক্ষমাণ এন্ট্রি মডোরেশন</h3>
                           <p className="text-sm font-bold text-amber-700">নিচের এন্ট্রিগুলো যাচাই করে অনুমোদন দিন। অনুমোদন না পাওয়া পর্যন্ত এগুলো রিপোর্ট বা রেজিস্টারে আসবে না।</p>
                        </div>
                      ) : (
                        <div className="bg-emerald-50/50 border-2 border-dashed border-emerald-200 p-10 rounded-[3rem] text-center space-y-4 shadow-sm animate-in zoom-in-95 duration-1000">
                           <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-lg shadow-emerald-200 animate-in spin-in-1 duration-1000">
                              <CheckCircle2 size={36} strokeWidth={2.5} />
                           </div>
                           <div className="space-y-1">
                              <h3 className="text-2xl font-black text-emerald-900 flex items-center justify-center gap-3">
                                <Sparkles size={20} className="text-amber-400" /> সকল তথ্য সফলভাবে মডোরেশন করা হয়েছে!
                              </h3>
                              <p className="text-sm font-bold text-emerald-700">বর্তমানে আপনার ইনবক্সে কোনো এন্ট্রি অনুমোদনের অপেক্ষায় নেই।</p>
                           </div>
                           <button 
                             onClick={() => setShowPendingOnly(false)}
                             className="px-6 py-2.5 bg-emerald-600 text-white rounded-xl font-black text-xs hover:bg-emerald-700 transition-all shadow-xl active:scale-95 border-b-4 border-emerald-800"
                           >
                             মূল রেজিস্টারে ফিরে যান
                           </button>
                        </div>
                      )}
                      
                      {displayedPendingCorrespondence.length > 0 && (
                        <div className="space-y-4">
                          <div className="flex items-center gap-2 px-4 py-2 bg-emerald-50 text-emerald-700 rounded-xl w-fit font-black text-sm border border-emerald-100">
                            <Mail size={16} /> প্রাপ্ত চিঠিপত্র অপেক্ষমাণ
                          </div>
                          <CorrespondenceTable 
                            entries={displayedPendingCorrespondence} 
                            settlementEntries={entries}
                            onBack={() => {}}
                            isAdmin={isAdmin}
                            onEdit={e => { pushHistory(); setEditingEntry(e); setActiveTab('entry'); }}
                            onInlineUpdate={handleInlineUpdateEntry}
                            onDelete={handleDelete}
                            onApprove={handleApproveEntry}
                            onReject={handleRejectEntry}
                            showFilters={false}
                            setShowFilters={() => {}}
                          />
                        </div>
                      )}

                      {displayedPendingEntries.length > 0 && (
                        <div className="space-y-4">
                          <div className="flex items-center gap-2 px-4 py-2 bg-blue-50 text-blue-700 rounded-xl w-fit font-black text-sm border border-blue-100">
                            <ClipboardList size={16} /> মীমাংসা রেজিস্টার অপেক্ষমাণ
                          </div>
                          <SettlementTable 
                            key={`pending-list`} 
                            entries={displayedPendingEntries} 
                            onDelete={isAdmin ? handleDelete : undefined} 
                            onEdit={isAdmin ? e => { pushHistory(); setEditingEntry(e); setActiveTab('entry'); } : undefined} 
                            showFilters={false} 
                            setShowFilters={setShowRegisterFilters}
                            isAdminView={isAdmin}
                            onApprove={isAdmin ? handleApproveEntry : undefined}
                            onReject={isAdmin ? handleRejectEntry : undefined}
                            isAdmin={isAdmin}
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="animate-in fade-in duration-700 w-full">
                      {(registerSubModule === 'settlement') ? (
                        <div className="w-full">
                          <div className="flex items-center gap-4 no-print mb-2">
                          </div>

                          <SettlementTable 
                            key={`register-reset-${resetKey}`} 
                            entries={displayedApprovedEntries} 
                            onDelete={handleDelete} 
                            onEdit={e => { pushHistory(); setEditingEntry(e); setActiveTab('entry'); }} 
                            showFilters={showRegisterFilters} 
                            setShowFilters={setShowRegisterFilters} 
                            isAdmin={isAdmin}
                            highlightSearch={highlightSearch}
                            onClearHighlight={() => setHighlightSearch(null)}
                          />
                        </div>
                      ) : (
                        <div className="w-full">
                          <div className="flex items-center gap-4 no-print mb-2">
                          </div>

                          <CorrespondenceTable 
                            entries={displayedApprovedCorrespondence} 
                            settlementEntries={entries}
                            onBack={() => { pushHistory(); setActiveTab('landing'); }} 
                            isAdmin={isAdmin}
                            onEdit={e => { pushHistory(); setEditingEntry(e); setActiveTab('entry'); }}
                            onInlineUpdate={handleInlineUpdateEntry}
                            onDelete={handleDelete}
                            showFilters={showRegisterFilters}
                            setShowFilters={setShowRegisterFilters}
                            highlightSearch={highlightSearch}
                            onClearHighlight={() => setHighlightSearch(null)}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              
              {activeTab === 'return' && (isAdmin || (hasAuditRegisterAccess && moduleVisibility.return !== false)) && (
                <ReturnView 
                  key={`return-reset-${resetKey}`} 
                  entries={approvedEntries} 
                  correspondenceEntries={approvedCorrespondence} 
                  cycleLabel={cycleLabelBengali} 
                  prevStats={currentPrevStats} 
                  setPrevStats={handleSetCurrentPrevStats} 
                  isAdmin={isAdmin} 
                  selectedReportType={reportType} 
                  setSelectedReportType={handleSetReportType}
                  showFilters={showRegisterFilters}
                  setShowFilters={setShowRegisterFilters}
                  activeTab={activeTab}
                  periodOpeningBalances={[]}
                  setPeriodOpeningBalances={() => {}}
                  onEdit={e => { pushHistory(); setEditingEntry(e); setActiveTab('entry'); }}
                />
              )}
              
              {(hasMountedArchive || activeTab === 'archive') && (
                <div className={activeTab === 'archive' ? 'contents' : 'hidden'} aria-hidden={activeTab !== 'archive'}>
                  <DocumentArchive
                    isAdmin={isAdmin}
                    userEmail={userEmail}
                    isAuthChecking={isAuthVerifying}
                    restrictBackToArchive={isArchiveHomeMode}
                    onCanGoBackChange={setArchiveCanGoBack}
                    isArchiveVisible={activeTab === 'archive'}
                    isNavbarHidden={!isAdmin && moduleVisibility.navbar === false}
                    onVaultBackfillOverlayChange={setVaultBackfillOverlay}
                    onAgentUploadOverlayChange={setAgentUploadOverlay}
                    onRequestOpenArchive={() => handleTabChange('archive')}
                    initialCircularId={initialDeepLinkDocId}
                    contactLink={contactLink}
                  />
                </div>
              )}

              {activeTab === 'voting' && (isAdmin || (hasAuditRegisterAccess && moduleVisibility.voting !== false)) && <VotingSystem isAdmin={isAdmin} />}

              {activeTab === 'dashboard' && isAdmin && (
                <AdminDashboard 
                  isAdmin={isAdmin}
                  entries={entries}
                  correspondenceEntries={correspondenceEntries}
                  pendingCount={totalPendingCount}
                  setActiveTab={handleTabChange}
                  onOpenChangePassword={() => setShowChangePassword(true)}
                  moduleVisibility={moduleVisibility}
                  setModuleVisibility={setModuleVisibility}
                  contactLink={contactLink}
                  onUpdateContactLink={handleUpdateContactLink}
                  activeThemeId={themeId}
                  onThemeChange={setThemeId}
                  themes={THEMES}
                  allowPriorPeriodSettlement={allowPriorPeriodSettlement}
                  onToggleAllowPriorPeriodSettlement={handleToggleAllowPriorPeriodSettlement}
                  wheelSettings={wheelSettings}
                  onToggleWheelItem={handleToggleWheelItem}
                />
              )}
            </div>
          </div>
        </main>
      </div>
        );
      })()}

      <ChangePasswordModal 
        isOpen={showChangePassword} 
        onClose={() => setShowChangePassword(false)} 
      />

      {/* Admin Proactive Notification */}
      {showAdminAlert && (
        <div className="fixed top-24 right-6 z-[11000] animate-in slide-in-from-right-10 duration-500 no-print">
          <div className="bg-slate-900 border-2 border-amber-500 rounded-[2rem] p-6 shadow-[0_20px_50px_rgba(0,0,0,0.5)] max-w-sm relative overflow-hidden group">
            <div className="absolute -top-12 -right-12 w-24 h-24 bg-amber-500/10 blur-2xl rounded-full"></div>
            <div className="relative z-10 space-y-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-amber-500 text-white rounded-2xl flex items-center justify-center shadow-lg shadow-amber-500/20 animate-bounce">
                  <BellRing size={24} />
                </div>
                <div>
                  <h4 className="text-white font-black text-lg tracking-tight">নতুন এন্ট্রি পাওয়া গেছে!</h4>
                  <p className="text-amber-400/60 text-[9px] font-black uppercase tracking-[0.2em]">Pending Moderation</p>
                </div>
              </div>
              <p className="text-slate-300 text-sm font-bold leading-relaxed">
                সম্মানিত এডমিন, সিস্টেমে <span className="text-amber-400 text-lg">{toBengaliDigits(totalPendingCount.toString())}টি</span> নতুন এন্ট্রি অনুমোদনের অপেক্ষায় আছে। দয়া করে যাচাই করুন।
              </p>
              <div className="flex gap-3 pt-2">
                <button 
                  onClick={() => setShowAdminAlert(false)}
                  className="flex-1 py-3 bg-white/5 text-slate-400 rounded-xl font-black text-xs hover:bg-white/10 transition-all border border-white/5"
                >
                  পরে দেখব
                </button>
                <button 
                  onClick={() => {
                    setShowAdminAlert(false);
                    setActiveTab('register');
                    setShowPendingOnly(true);
                  }}
                  className="flex-1 py-3 bg-amber-500 text-slate-900 rounded-xl font-black text-xs hover:bg-amber-600 transition-all shadow-xl shadow-amber-500/20 active:scale-95"
                >
                  এখনই দেখুন
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Shared Admin Login Modal */}
      <AdminLoginModal
        isOpen={showAdminLogin}
        onClose={() => setShowAdminLogin(false)}
        onSuccess={() => {
          setShowAdminLogin(false);
        }}
      />

      {/* Global Smart Tooltip for Truncated Text */}
      <AutoTruncateTooltip />
    </div>
  );
};

export default App;