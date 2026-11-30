import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Users,
  ShieldCheck,
  BarChart3,
  PieChart,
  FileText,
  Mail,
  PlusCircle,
  ArrowRight,
  KeyRound,
  Fingerprint,
  Library,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Clock,
  Eye,
  EyeOff,
  MessageCircle,
  Menu,
  Link as LinkIcon,
  Lock,
  Unlock,
  Landmark,
  Home,
  Trash2,
  Palette,
  SlidersHorizontal,
  FolderOpen,
  DollarSign,
  UserCheck,
  Activity,
} from 'lucide-react';
import { toBengaliDigits } from '../utils/numberUtils';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { ModuleVisibility } from '../types';
import { MASTER_WHEEL_ITEMS, getWheelSettings, saveWheelSettings } from '../utils/cycleWheelConfig';
import {
  DocumentLockMode,
  getLocalDocumentLockEnabled,
  getLocalDocumentLockMode,
  fetchDocumentLockSettings,
  saveDocumentLockSettings,
  getLocalVaultBulkDeleteEnabled,
  fetchVaultBulkDeleteStatus,
  saveVaultBulkDeleteStatus,
  AdSenseSettings,
  getLocalAdSenseSettings,
  fetchAdSenseSettings,
  saveAdSenseSettings,
  getLocalFreeSubscribers,
  fetchFreeSubscribers,
  getLocalPaymentRequests,
  fetchPaymentRequests,
} from '../document-library/subscriptionManager';

interface AdminDashboardProps {
  isAdmin: boolean;
  entries: any[];
  correspondenceEntries: any[];
  pendingCount: number;
  setActiveTab: (tab: string, subModule?: any, reportType?: string, searchTerm?: string) => void;
  onOpenChangePassword: () => void;
  moduleVisibility: ModuleVisibility;
  setModuleVisibility: (val: ModuleVisibility) => void;
  contactLink?: string;
  onUpdateContactLink?: (newLink: string) => void;
  activeThemeId?: string;
  onThemeChange?: (themeId: string) => void;
  themes?: any[];
  allowPriorPeriodSettlement?: boolean;
  onToggleAllowPriorPeriodSettlement?: () => void;
  wheelSettings?: Record<string, boolean>;
  onToggleWheelItem?: (itemId: string) => void;
}

interface SegmentedSwitchProps {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  title?: string;
  onLabel?: string;
  offLabel?: string;
  dangerWhenOn?: boolean;
}

/**
 * Crisp architectural 2-state segmented switch built specifically for the
 * app's square (border-radius: 0) design language.
 */
const DashboardSwitch: React.FC<SegmentedSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  title,
  onLabel = 'চালু',
  offLabel = 'বন্ধ',
  dangerWhenOn = false,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onChange}
      title={title}
      className={`inline-flex items-stretch shrink-0 border border-slate-300 bg-slate-100 p-0.5 text-[11px] font-black transition-colors cursor-pointer select-none disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap`}
    >
      <span
        className={`px-2.5 py-1 transition-colors leading-none flex items-center justify-center ${
          !checked
            ? 'bg-slate-600 text-white'
            : 'text-slate-500 hover:text-slate-800'
        }`}
      >
        {offLabel}
      </span>
      <span
        className={`px-2.5 py-1 transition-colors leading-none flex items-center justify-center ${
          checked
            ? dangerWhenOn
              ? 'bg-rose-600 text-white'
              : 'bg-emerald-600 text-white'
            : 'text-slate-500 hover:text-slate-800'
        }`}
      >
        {onLabel}
      </span>
    </button>
  );
};

const iconToneClasses: Record<string, { box: string; text: string }> = {
  blue: { box: 'bg-blue-50 border-blue-200', text: 'text-blue-600' },
  indigo: { box: 'bg-indigo-50 border-indigo-200', text: 'text-indigo-600' },
  emerald: { box: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-600' },
  amber: { box: 'bg-amber-50 border-amber-200', text: 'text-amber-600' },
  rose: { box: 'bg-rose-50 border-rose-200', text: 'text-rose-600' },
  sky: { box: 'bg-sky-50 border-sky-200', text: 'text-sky-600' },
  slate: { box: 'bg-slate-100 border-slate-200', text: 'text-slate-600' },
};

const AdminDashboard: React.FC<AdminDashboardProps> = ({
  isAdmin,
  entries,
  correspondenceEntries,
  pendingCount,
  setActiveTab,
  onOpenChangePassword,
  moduleVisibility,
  setModuleVisibility,
  contactLink = 'https://wa.me/8801700000000',
  onUpdateContactLink,
  activeThemeId = 'royal-blue',
  onThemeChange,
  themes = [],
  allowPriorPeriodSettlement = false,
  onToggleAllowPriorPeriodSettlement,
  wheelSettings: propWheelSettings,
  onToggleWheelItem: onToggleWheelItemProp,
}) => {
  const [registerControlTab, setRegisterControlTab] = useState<'modules' | 'wheel'>('modules');
  const [localContactLink, setLocalContactLink] = useState(contactLink);
  const [isSaved, setIsSaved] = useState(false);
  const [localWheelSettings, setLocalWheelSettings] = useState<Record<string, boolean>>(() => getWheelSettings());
  const [isDocumentLockEnabled, setIsDocumentLockEnabled] = useState<boolean>(() => getLocalDocumentLockEnabled());
  const [documentLockMode, setDocumentLockMode] = useState<DocumentLockMode>(() => getLocalDocumentLockMode());
  const [isTogglingDocLock, setIsTogglingDocLock] = useState<boolean>(false);
  const [isUpdatingLockMode, setIsUpdatingLockMode] = useState<boolean>(false);
  const [isVaultBulkDeleteEnabled, setIsVaultBulkDeleteEnabled] = useState<boolean>(() => getLocalVaultBulkDeleteEnabled());
  const [isTogglingVaultBulkDelete, setIsTogglingVaultBulkDelete] = useState<boolean>(false);
  const [freeSubscribersCount, setFreeSubscribersCount] = useState<number>(() => getLocalFreeSubscribers().length);
  const [whitelistedCount, setWhitelistedCount] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('audit_doc_whitelisted_emails');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.length;
      }
    } catch {}
    return 0;
  });
  const [pendingPaymentsCount, setPendingPaymentsCount] = useState<number>(() => {
    return getLocalPaymentRequests().filter((r) => r.status === 'pending').length;
  });
  const [adsenseConfig, setAdsenseConfig] = useState<AdSenseSettings>(() => getLocalAdSenseSettings());
  const [isSavingAdsense, setIsSavingAdsense] = useState<boolean>(false);
  const [adsenseSavedFlash, setAdsenseSavedFlash] = useState<boolean>(false);

  const activeWheelSettings = propWheelSettings || localWheelSettings;

  useEffect(() => {
    const handleSettingsUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<Record<string, boolean>>;
      if (customEvent.detail) {
        setLocalWheelSettings(customEvent.detail);
      } else {
        setLocalWheelSettings(getWheelSettings());
      }
    };

    const handleDocLockUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<boolean>;
      if (typeof customEvent.detail === 'boolean') {
        setIsDocumentLockEnabled(customEvent.detail);
      }
    };

    const handleDocLockModeUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<{ enabled?: boolean; lockMode?: DocumentLockMode }>;
      if (customEvent.detail) {
        if (typeof customEvent.detail.enabled === 'boolean') {
          setIsDocumentLockEnabled(customEvent.detail.enabled);
        }
        if (customEvent.detail.lockMode) {
          setDocumentLockMode(customEvent.detail.lockMode);
        }
      }
    };

    const handleFreeSubsUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<any[]>;
      if (Array.isArray(customEvent.detail)) {
        setFreeSubscribersCount(customEvent.detail.length);
      }
    };

    const handleAdsenseUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<AdSenseSettings>;
      if (customEvent.detail) {
        setAdsenseConfig(customEvent.detail);
      }
    };

    const handleVaultBulkDeleteUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<boolean>;
      if (typeof customEvent.detail === 'boolean') {
        setIsVaultBulkDeleteEnabled(customEvent.detail);
      }
    };

    const handleWhitelistUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<string[]>;
      if (Array.isArray(customEvent.detail)) {
        setWhitelistedCount(customEvent.detail.length);
      }
    };

    const handlePaymentRequestsUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<any[]>;
      if (Array.isArray(customEvent.detail)) {
        setPendingPaymentsCount(customEvent.detail.filter((r) => r && r.status === 'pending').length);
      }
    };

    void fetchDocumentLockSettings()
      .then((settings) => {
        setIsDocumentLockEnabled(settings.enabled);
        setDocumentLockMode(settings.lockMode);
      })
      .catch(() => {});
    void fetchVaultBulkDeleteStatus().then((val) => setIsVaultBulkDeleteEnabled(val)).catch(() => {});
    void fetchFreeSubscribers().then((list) => setFreeSubscribersCount(list.length)).catch(() => {});
    void fetchAdSenseSettings().then((cfg) => setAdsenseConfig(cfg)).catch(() => {});
    void fetchPaymentRequests()
      .then((reqs) => setPendingPaymentsCount(reqs.filter((r) => r.status === 'pending').length))
      .catch(() => {});

    if (isSupabaseConfigured && supabase && typeof supabase.from === 'function') {
      void Promise.resolve(
        supabase.from('settlement_entries').select('content').eq('id', 'doc_whitelisted_emails').maybeSingle()
      )
        .then(({ data }) => {
          if (data && data.content !== undefined && data.content !== null) {
            const parsed = typeof data.content === 'string' ? JSON.parse(data.content) : data.content;
            if (Array.isArray(parsed)) {
              setWhitelistedCount(
                parsed.filter((e: unknown) => Boolean(String(e || '').trim()) && String(e).trim().toLowerCase() !== 'approved.auditor@gmail.com').length
              );
            }
          }
        })
        .catch(() => {});
    }

    window.addEventListener('cycle-wheel-settings-updated', handleSettingsUpdate);
    window.addEventListener('document-lock-settings-updated', handleDocLockUpdate);
    window.addEventListener('document-lock-mode-updated', handleDocLockModeUpdate);
    window.addEventListener('free-subscribers-updated', handleFreeSubsUpdate);
    window.addEventListener('adsense-settings-updated', handleAdsenseUpdate);
    window.addEventListener('vault-bulk-delete-settings-updated', handleVaultBulkDeleteUpdate);
    window.addEventListener('whitelisted-emails-updated', handleWhitelistUpdate);
    window.addEventListener('payment-requests-updated', handlePaymentRequestsUpdate);
    return () => {
      window.removeEventListener('cycle-wheel-settings-updated', handleSettingsUpdate);
      window.removeEventListener('document-lock-settings-updated', handleDocLockUpdate);
      window.removeEventListener('document-lock-mode-updated', handleDocLockModeUpdate);
      window.removeEventListener('free-subscribers-updated', handleFreeSubsUpdate);
      window.removeEventListener('adsense-settings-updated', handleAdsenseUpdate);
      window.removeEventListener('vault-bulk-delete-settings-updated', handleVaultBulkDeleteUpdate);
      window.removeEventListener('whitelisted-emails-updated', handleWhitelistUpdate);
      window.removeEventListener('payment-requests-updated', handlePaymentRequestsUpdate);
    };
  }, []);

  const handleToggleDocumentLock = async () => {
    if (isTogglingDocLock) return;
    const nextEnabled = !isDocumentLockEnabled;
    setIsTogglingDocLock(true);
    setIsDocumentLockEnabled(nextEnabled);
    try {
      await saveDocumentLockSettings({ enabled: nextEnabled });
    } finally {
      setIsTogglingDocLock(false);
    }
  };

  const handleChangeLockMode = async (nextMode: DocumentLockMode) => {
    if (isUpdatingLockMode || documentLockMode === nextMode) return;
    setIsUpdatingLockMode(true);
    setDocumentLockMode(nextMode);
    try {
      await saveDocumentLockSettings({ lockMode: nextMode });
    } finally {
      setIsUpdatingLockMode(false);
    }
  };

  const handleSaveAdsenseSettings = async (overrideEnabled?: boolean) => {
    if (isSavingAdsense) return;
    setIsSavingAdsense(true);
    const nextCfg: AdSenseSettings = {
      ...adsenseConfig,
      enabled: overrideEnabled !== undefined ? overrideEnabled : adsenseConfig.enabled,
      clientId: adsenseConfig.clientId.trim(),
      slotFeedId: (adsenseConfig.slotFeedId || '').trim(),
      slotDetailId: (adsenseConfig.slotDetailId || '').trim(),
    };
    setAdsenseConfig(nextCfg);
    try {
      await saveAdSenseSettings(nextCfg);
      setAdsenseSavedFlash(true);
      setTimeout(() => setAdsenseSavedFlash(false), 2500);
    } finally {
      setIsSavingAdsense(false);
    }
  };

  const handleToggleVaultBulkDelete = async () => {
    if (isTogglingVaultBulkDelete) return;
    const nextEnabled = !isVaultBulkDeleteEnabled;
    setIsTogglingVaultBulkDelete(true);
    setIsVaultBulkDeleteEnabled(nextEnabled);
    try {
      await saveVaultBulkDeleteStatus(nextEnabled);
    } finally {
      setIsTogglingVaultBulkDelete(false);
    }
  };

  const handleToggleWheelItem = async (itemId: string) => {
    if (onToggleWheelItemProp) {
      onToggleWheelItemProp(itemId);
      return;
    }
    const itemDef = MASTER_WHEEL_ITEMS.find((i) => i.id === itemId);
    const defaultVal = itemDef ? itemDef.defaultEnabled : true;
    const currentVal = activeWheelSettings[itemId] !== undefined ? activeWheelSettings[itemId] : defaultVal;
    const nextVal = !currentVal;
    const nextSettings = { ...activeWheelSettings, [itemId]: nextVal };
    setLocalWheelSettings(nextSettings);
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

  useEffect(() => {
    setLocalContactLink(contactLink);
  }, [contactLink]);

  if (!isAdmin) return null;

  const handleSaveContactLink = () => {
    if (onUpdateContactLink) {
      onUpdateContactLink(localContactLink);
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 3000);
    }
  };

  const handleToggleModule = async (moduleKey: keyof ModuleVisibility) => {
    const isCurrentlyVisible = moduleVisibility[moduleKey] !== false;
    const newValue = !isCurrentlyVisible;
    const newVisibility = { ...moduleVisibility, [moduleKey]: newValue };
    setModuleVisibility(newVisibility);

    try {
      localStorage.setItem(`show_${moduleKey}`, String(newValue));
      localStorage.setItem('ledger_module_visibility_v1', JSON.stringify(newVisibility));
    } catch (e) {}

    if (isSupabaseConfigured && supabase && typeof supabase.from === 'function') {
      try {
        const { error } = await supabase
          .from('app_settings')
          .upsert({ key: `show_${moduleKey}`, value: newValue }, { onConflict: 'key' });

        if (error) {
          console.warn(`Supabase update skipped for ${moduleKey} visibility (using local config):`, error.message || error);
        }
      } catch (err) {
        console.warn(`Failed to sync ${moduleKey} visibility to Supabase (using local config):`, err);
      }
    }
  };

  const totalSettlement = entries.length;
  const totalCorrespondence = correspondenceEntries.length;
  const totalEntries = totalSettlement + totalCorrespondence;

  const stats = [
    {
      label: 'মোট এন্ট্রি',
      value: toBengaliDigits(totalEntries.toString()),
      icon: BarChart3,
      tone: 'blue',
      desc: 'সিস্টেমে সংরক্ষিত মোট তথ্য',
      onClick: () => setActiveTab('register'),
    },
    {
      label: 'অপেক্ষমাণ অনুমোদন',
      value: toBengaliDigits(pendingCount.toString()),
      icon: Clock,
      tone: pendingCount > 0 ? 'amber' : 'slate',
      desc: 'মডারেশন ও যাচাইয়ের অপেক্ষায়',
      onClick: () => setActiveTab('moderation'),
    },
    {
      label: 'চিঠিপত্র ও ডায়েরি',
      value: toBengaliDigits(totalCorrespondence.toString()),
      icon: Mail,
      tone: 'emerald',
      desc: 'প্রাপ্ত চিঠিপত্র রেজিস্টার',
      onClick: () => setActiveTab('register', 'correspondence'),
    },
    {
      label: 'নিষ্পত্তি সংক্রান্ত',
      value: toBengaliDigits(totalSettlement.toString()),
      icon: CheckCircle2,
      tone: 'indigo',
      desc: 'মীমাংসিত অডিট এন্ট্রি',
      onClick: () => setActiveTab('register', 'settlement'),
    },
  ];

  // Section 1: Audit Register Quick Actions (exact 9 items = clean 3x3 grid)
  const registerActions = [
    {
      id: 'moderation',
      label: 'মডারেশন কিউ',
      desc: 'অপেক্ষমাণ এন্ট্রি যাচাই ও অনুমোদন',
      icon: ShieldCheck,
      tone: 'amber',
      badge: pendingCount > 0 ? toBengaliDigits(pendingCount.toString()) : undefined,
      onClick: () => setActiveTab('moderation'),
    },
    {
      id: 'unassigned',
      label: 'অনির্ধারিত এন্ট্রি',
      desc: 'প্রাপকহীন চিঠিপত্র তালিকা',
      icon: AlertCircle,
      tone: 'rose',
      onClick: () => setActiveTab('register', 'correspondence', undefined, '__UNASSIGNED__'),
    },
    {
      id: 'entry',
      label: 'নতুন এন্ট্রি',
      desc: 'নতুন চিঠিপত্র বা নিষ্পত্তি যুক্ত করুন',
      icon: PlusCircle,
      tone: 'blue',
      onClick: () => setActiveTab('entry'),
    },
    {
      id: 'register',
      label: 'রেজিস্টার দেখুন',
      desc: 'সম্পূর্ণ অডিট ও চিঠিপত্র লেজার',
      icon: FileText,
      tone: 'emerald',
      onClick: () => setActiveTab('register'),
    },
    {
      id: 'return',
      label: 'রিপোর্ট ও সারাংশ',
      desc: 'মাসিক ও বার্ষিক বিশ্লেষণী রিটার্ন',
      icon: PieChart,
      tone: 'indigo',
      onClick: () => setActiveTab('return'),
    },
    {
      id: 'setup_receivers',
      label: 'প্রাপক ব্যবস্থাপনা',
      desc: 'দায়িত্বপ্রাপ্ত প্রাপক তালিকা হালনাগাদ',
      icon: Users,
      tone: 'amber',
      onClick: () => setActiveTab('setup_receivers'),
    },
    {
      id: 'initial_balance',
      label: 'পূর্ব জের সেটআপ',
      desc: 'প্রারম্ভিক জের ও ব্যালেন্স নির্ধারণ',
      icon: SlidersHorizontal,
      tone: 'blue',
      onClick: () => setActiveTab('return', null, 'প্রারম্ভিক জের সেটআপ: মাসিক'),
    },
    {
      id: 'voting',
      label: 'গোপন ব্যালট',
      desc: 'ভোট প্রদান ও মতামত ফলাফল',
      icon: Fingerprint,
      tone: 'indigo',
      onClick: () => setActiveTab('voting'),
    },
    {
      id: 'change_pass',
      label: 'পাসওয়ার্ড পরিবর্তন',
      desc: 'এডমিন সিকিউরিটি পাসওয়ার্ড আপডেট',
      icon: KeyRound,
      tone: 'emerald',
      onClick: () => onOpenChangePassword(),
    },
  ];

  // Register & Core Navigation Visibility Toggles (Document Vault `archive` lives in Section 2)
  const registerModules: { key: keyof ModuleVisibility; label: string; sub: string; icon: React.ComponentType<any>; tone: string }[] = [
    { key: 'navbar', label: 'মেনু বার', sub: 'উপরের নেভিগেশন মেনু', icon: Menu, tone: 'amber' },
    { key: 'home_button', label: 'হোম বাটন', sub: 'দ্রুত হোমপেজ নেভিগেশন', icon: Home, tone: 'blue' },
    { key: 'audit_register', label: 'অডিট রেজিস্টার মডিউল', sub: 'মূল রেজিস্টার এক্সেস', icon: Landmark, tone: 'indigo' },
    { key: 'entry', label: 'নতুন এন্ট্রি', sub: 'তথ্য এন্ট্রি ফর্ম মেনু', icon: PlusCircle, tone: 'blue' },
    { key: 'register', label: 'রেজিস্টার দেখুন', sub: 'ডাটা টেবিল প্রদর্শন', icon: FileText, tone: 'emerald' },
    { key: 'return', label: 'রিপোর্ট ও সারাংশ', sub: 'রিটার্ন ও চার্ট মডিউল', icon: PieChart, tone: 'indigo' },
    { key: 'links', label: 'গুরুত্বপূর্ণ লিংকসমূহ', sub: 'বহিঃস্থ পোর্টাল লিংক', icon: LinkIcon, tone: 'sky' },
  ];

  const isVaultModuleVisible = moduleVisibility.archive !== false;
  const isWheelVisible = moduleVisibility.cycle_wheel !== false;

  return (
    <div className="space-y-6 pb-8">
      {/* Executive Command Header */}
      <div className="bg-white border border-slate-200">
        <div className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 bg-slate-900 text-white flex items-center justify-center shrink-0">
              <LayoutDashboard size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-black text-slate-900 tracking-tight">এডমিন ড্যাশবোর্ড</h1>
                <span className="text-[11px] font-bold text-slate-400">·</span>
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Command Console</span>
              </div>
              <p className="text-xs font-medium text-slate-500 truncate">
                অডিট রেজিস্টার পরিচালনা এবং অডিট ডকুমেন্ট ভল্ট ও মনিটাইজেশন নিয়ন্ত্রণ
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('register')}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-black transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Landmark size={14} />
              <span>অডিট রেজিস্টার</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('archive')}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white border border-blue-600 text-xs font-black transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Library size={14} />
              <span>অডিট ডকুমেন্ট ভল্ট</span>
            </button>
          </div>
        </div>

        {/* Unified 4-Column Flat KPI Bar */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          {stats.map((stat, idx) => {
            const tone = iconToneClasses[stat.tone] || iconToneClasses.blue;
            return (
              <button
                key={idx}
                type="button"
                onClick={stat.onClick}
                className="p-4 text-left hover:bg-slate-50 transition-colors cursor-pointer flex items-center justify-between gap-3 group"
              >
                <div className="min-w-0 space-y-1">
                  <span className="text-[11px] font-bold text-slate-500 block truncate">{stat.label}</span>
                  <span className="text-2xl font-black text-slate-900 tabular-nums font-mono block leading-none">
                    {stat.value}
                  </span>
                  <span className="text-[11px] font-medium text-slate-400 block truncate">{stat.desc}</span>
                </div>
                <div className={`w-10 h-10 border flex items-center justify-center shrink-0 ${tone.box} ${tone.text}`}>
                  <stat.icon size={18} />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* SECTION 01: অডিট রেজিস্টার (AUDIT REGISTER)                           */}
      {/* ===================================================================== */}
      <section className="bg-white border border-slate-200">
        {/* Section 1 Header */}
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="px-2 py-1 bg-blue-600 text-white text-[11px] font-black font-mono tabular-nums shrink-0">
              ০১
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-black text-slate-900 tracking-tight flex items-center gap-2">
                <span>অডিট রেজিস্টার</span>
                <span className="text-xs font-bold text-slate-400">·</span>
                <span className="text-xs font-bold text-blue-600">অপারেশন ও সিস্টেম কন্ট্রোল</span>
              </h2>
              <p className="text-[11px] font-medium text-slate-500">
                এন্ট্রি মডারেশন, প্রাপক ব্যবস্থাপনা, রেজিস্টার মডিউল ভিজিবিলিটি এবং সময়কাল ও থিম সেটিংস
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('register')}
            className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold transition-colors flex items-center gap-1.5 self-start sm:self-auto shrink-0 cursor-pointer whitespace-nowrap"
          >
            <span>বিস্তারিত রেজিস্টার</span>
            <ArrowRight size={13} />
          </button>
        </div>

        <div className="p-5 space-y-6">
          {/* 1A: Register Quick Actions Matrix (3x3) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black text-slate-700 uppercase tracking-wider">
                রেজিস্টার দ্রুত অ্যাকশন
              </h3>
              <span className="text-[11px] font-semibold text-slate-400">
                সর্বমোট {toBengaliDigits(registerActions.length.toString())}টি অপশন
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 border-t border-l border-slate-200">
              {registerActions.map((action) => {
                const tone = iconToneClasses[action.tone] || iconToneClasses.blue;
                return (
                  <button
                    key={action.id}
                    type="button"
                    onClick={action.onClick}
                    className="group p-3.5 bg-white hover:bg-slate-50 border-r border-b border-slate-200 text-left transition-colors flex items-center gap-3 cursor-pointer"
                  >
                    <div className={`w-9 h-9 border flex items-center justify-center shrink-0 ${tone.box} ${tone.text}`}>
                      <action.icon size={17} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-black text-slate-800 group-hover:text-blue-600 transition-colors truncate">
                          {action.label}
                        </span>
                        {action.badge && (
                          <span className="px-1.5 py-0.5 bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-black font-mono tabular-nums shrink-0">
                            {action.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-medium text-slate-500 truncate mt-0.5">{action.desc}</p>
                    </div>
                    <ArrowRight
                      size={14}
                      className="text-slate-300 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all shrink-0"
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* 1B: Register Visibility Controls + System Preferences (2 Columns) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Module & Cycle Wheel Visibility */}
            <div className="lg:col-span-7 border border-slate-200 bg-white flex flex-col">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Eye size={15} className="text-blue-600 shrink-0" />
                  <h3 className="text-xs font-black text-slate-800">রেজিস্টার ও হোমপেজ ভিজিবিলিটি</h3>
                </div>

                {/* Inner Sub-Tabs to keep list compact */}
                <div className="inline-flex border border-slate-300 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setRegisterControlTab('modules')}
                    className={`px-2.5 py-1 text-[11px] font-black transition-colors cursor-pointer whitespace-nowrap ${
                      registerControlTab === 'modules'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    মেনু ও মডিউল ({toBengaliDigits(registerModules.length.toString())})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRegisterControlTab('wheel')}
                    className={`px-2.5 py-1 text-[11px] font-black transition-colors cursor-pointer whitespace-nowrap ${
                      registerControlTab === 'wheel'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    সাইকেল হুইল ({toBengaliDigits(MASTER_WHEEL_ITEMS.length.toString())})
                  </button>
                </div>
              </div>

              {registerControlTab === 'modules' ? (
                <div className="divide-y divide-slate-200">
                  {registerModules.map((mod) => {
                    const isVisible = moduleVisibility[mod.key] !== false;
                    const tone = iconToneClasses[mod.tone] || iconToneClasses.blue;
                    return (
                      <div
                        key={mod.key}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-8 h-8 border flex items-center justify-center shrink-0 ${
                              isVisible ? `${tone.box} ${tone.text}` : 'bg-slate-100 border-slate-200 text-slate-400'
                            }`}
                          >
                            {isVisible ? <mod.icon size={15} /> : <EyeOff size={15} />}
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs font-black text-slate-800 block truncate">{mod.label}</span>
                            <span className="text-[11px] font-medium text-slate-500 block truncate">{mod.sub}</span>
                          </div>
                        </div>
                        <DashboardSwitch
                          checked={isVisible}
                          onChange={() => void handleToggleModule(mod.key)}
                          title={`${mod.label} চালু/বন্ধ করুন`}
                        />
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {/* Master Switch for Cycle Wheel */}
                  <div className="px-4 py-3 bg-slate-50/80 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 bg-emerald-600 text-white flex items-center justify-center shrink-0">
                        <Sparkles size={15} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-black text-slate-900 block truncate">
                          হোমপেজ গোল চক্র (মাস্টার সুইচ)
                        </span>
                        <span className="text-[11px] font-medium text-slate-500 block truncate">
                          সকল ব্যবহারকারীর জন্য অ্যানিমেটেড হুইল প্রদর্শন
                        </span>
                      </div>
                    </div>
                    <DashboardSwitch
                      checked={isWheelVisible}
                      onChange={() => void handleToggleModule('cycle_wheel')}
                      title="হোমপেজ গোল চক্র চালু/বন্ধ করুন"
                    />
                  </div>

                  {MASTER_WHEEL_ITEMS.map((item) => {
                    const isEnabled = activeWheelSettings[item.id] ?? item.defaultEnabled;
                    return (
                      <div
                        key={item.id}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className="w-7 h-7 flex items-center justify-center text-white text-xs font-black shrink-0"
                            style={{ backgroundColor: item.color }}
                          >
                            {item.numberBn}
                          </span>
                          <div className="min-w-0">
                            <span className="text-xs font-black text-slate-800 block truncate">{item.title}</span>
                            <span className="text-[10px] font-semibold text-slate-400 block truncate">
                              {item.englishLabel || item.shortTitle}
                            </span>
                          </div>
                        </div>
                        <DashboardSwitch
                          checked={isEnabled}
                          onChange={() => void handleToggleWheelItem(item.id)}
                          title={`${item.title} চক্রে চালু/বন্ধ করুন`}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right: Prior Period Settlement + Contact Link + Theme Selector */}
            <div className="lg:col-span-5 flex flex-col gap-4">
              {/* Prior Period Control */}
              <div className="border border-slate-200 bg-white p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 flex items-center justify-center text-white shrink-0 ${
                        allowPriorPeriodSettlement ? 'bg-emerald-600' : 'bg-slate-700'
                      }`}
                    >
                      {allowPriorPeriodSettlement ? <Unlock size={15} /> : <Lock size={15} />}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-black text-slate-800">১৬/০৬/২০২৫ পূর্বের ডাটা এন্ট্রি</h4>
                      <p className="text-[11px] font-semibold text-slate-500 mt-0.5">
                        {allowPriorPeriodSettlement
                          ? 'পূর্বের সময়কালের মীমাংসা এন্ট্রি বর্তমানে সক্রিয়'
                          : 'স্বাভাবিক অবস্থায় পূর্বের ডাটা এন্ট্রি লক রয়েছে'}
                      </p>
                    </div>
                  </div>
                  <DashboardSwitch
                    checked={allowPriorPeriodSettlement}
                    onChange={() => onToggleAllowPriorPeriodSettlement && onToggleAllowPriorPeriodSettlement()}
                    title="১৬/০৬/২০২৫ পূর্বের ডাটা এন্ট্রি অনুমতি"
                  />
                </div>
                <p className="text-[11px] font-medium text-slate-500 leading-relaxed pt-2 border-t border-slate-100">
                  ১৬/০৬/২০২৫ হতে ১৫/০৭/২০২৫ সময়কালের পূর্বের তথ্যের মীমাংসা এন্ট্রি করতে চাইলে এটি চালু রাখুন।
                </p>
              </div>

              {/* Contact Link Settings */}
              <div className="border border-slate-200 bg-white p-4 space-y-2.5">
                <div className="flex items-center gap-2">
                  <MessageCircle size={15} className="text-blue-600 shrink-0" />
                  <h4 className="text-xs font-black text-slate-800">যোগাযোগ লিংক (WhatsApp / Support)</h4>
                </div>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={localContactLink}
                    onChange={(e) => setLocalContactLink(e.target.value)}
                    placeholder="https://wa.me/8801700000000"
                    className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono text-slate-800 bg-slate-50 border border-slate-300 focus:outline-none focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={handleSaveContactLink}
                    className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black transition-colors flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    {isSaved && <CheckCircle2 size={13} />}
                    <span>{isSaved ? 'সংরক্ষিত' : 'সংরক্ষণ'}</span>
                  </button>
                </div>
              </div>

              {/* Theme Selector */}
              <div className="border border-slate-200 bg-white p-4 space-y-3 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Palette size={15} className="text-indigo-600 shrink-0" />
                    <h4 className="text-xs font-black text-slate-800">অ্যাপ্লিকেশন কালার থিম</h4>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-400">
                    {toBengaliDigits(themes.length.toString())}টি থিম
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {themes.map((theme: any) => {
                    const isActive = theme.id === activeThemeId;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => onThemeChange && onThemeChange(theme.id)}
                        className={`flex items-center gap-2 px-2.5 py-2 border text-left transition-colors cursor-pointer ${
                          isActive
                            ? 'border-blue-600 bg-blue-50 text-blue-700'
                            : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        <span
                          className="w-3 h-3 shrink-0 border border-black/20"
                          style={{ backgroundColor: theme.primary }}
                        />
                        <span className="text-[11px] font-bold truncate">{theme.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 02: অডিট ডকুমেন্ট (AUDIT DOCUMENT VAULT & MONETIZATION)        */}
      {/* ===================================================================== */}
      <section className="bg-white border border-slate-200">
        {/* Section 2 Header */}
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="px-2 py-1 bg-emerald-600 text-white text-[11px] font-black font-mono tabular-nums shrink-0">
              ০২
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-black text-slate-900 tracking-tight flex flex-wrap items-center gap-2">
                <span>অডিট ডকুমেন্ট (ভল্ট)</span>
                <span className="text-xs font-bold text-slate-400">·</span>
                <span className="text-xs font-bold text-emerald-700">লক নীতি, সাবস্ক্রিপশন ও AdSense</span>
              </h2>
              <p className="text-[11px] font-medium text-slate-500">
                সার্কুলার/অফিস আদেশ ভল্ট, অনুমোদিত জিমেইল হোয়াইটলিস্ট, লক মোড ও বিজ্ঞাপন কনফিগারেশন
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs font-bold text-slate-600 whitespace-nowrap">ভল্ট মডিউল:</span>
            <DashboardSwitch
              checked={isVaultModuleVisible}
              onChange={() => void handleToggleModule('archive')}
              title="অডিট ক্রাইটেরিয়া (ডকুমেন্ট ভল্ট) মডিউল চালু/বন্ধ করুন"
            />
          </div>
        </div>

        <div className="p-5 space-y-5">
          {/* 2A: Document Vault Primary Actions */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('archive')}
              className="group p-4 bg-white hover:bg-slate-50 border border-slate-200 hover:border-emerald-500 text-left transition-colors flex items-center gap-3.5 cursor-pointer"
            >
              <div className="w-10 h-10 bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center shrink-0">
                <FolderOpen size={19} />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-black text-slate-900 group-hover:text-emerald-700 transition-colors">
                  অডিট ক্রাইটেরিয়া ভল্ট ওপেন করুন
                </h3>
                <p className="text-[11px] font-medium text-slate-500 truncate">
                  সংরক্ষিত সার্কুলার, অফিস আদেশ, গেজেট আপলোড ও ব্যবস্থাপনা
                </p>
              </div>
              <ArrowRight size={16} className="text-slate-400 group-hover:text-emerald-600 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('archive-open-pending-modal'))}
              className="group p-4 bg-white hover:bg-slate-50 border border-slate-200 hover:border-indigo-500 text-left transition-colors flex items-center gap-3.5 cursor-pointer"
            >
              <div className="w-10 h-10 bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
                <UserCheck size={19} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-black text-slate-900 group-hover:text-indigo-700 transition-colors truncate">
                    পেমেন্ট, জিমেইল অনুমোদন ও এক্সেস কন্ট্রোল ({toBengaliDigits(String(whitelistedCount))})
                  </h3>
                  {pendingPaymentsCount > 0 && (
                    <span className="px-1.5 py-0.5 bg-rose-600 text-white text-[10px] font-black font-mono tabular-nums shrink-0">
                      {toBengaliDigits(String(pendingPaymentsCount))} নতুন
                    </span>
                  )}
                </div>
                <p className="text-[11px] font-medium text-slate-500 truncate">
                  বিকাশ পেমেন্ট যাচাই, হোয়াইটলিস্ট, আপলোডার/রেজিস্টার ও সাইন-ইন লগ
                </p>
              </div>
              <ArrowRight size={16} className="text-slate-400 group-hover:text-indigo-600 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('archive');
                window.dispatchEvent(new CustomEvent('archive-open-traffic'));
              }}
              className="group p-4 bg-white hover:bg-slate-50 border border-slate-200 hover:border-blue-500 text-left transition-colors flex items-center gap-3.5 cursor-pointer"
            >
              <div className="w-10 h-10 bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0">
                <Activity size={19} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-black text-slate-900 group-hover:text-blue-700 transition-colors truncate">
                    ট্রাফিক ও ফ্রি সাবস্ক্রাইবার বিশ্লেষণ
                  </h3>
                  <span className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-black font-mono tabular-nums shrink-0">
                    ফ্রি সাব: {toBengaliDigits(String(freeSubscribersCount))}
                  </span>
                </div>
                <p className="text-[11px] font-medium text-slate-500 truncate">
                  পাঠক ও ডাউনলোড রিপোর্ট, ফ্রি সাবস্ক্রাইবার এবং গেস্ট ভিজিটর তালিকা
                </p>
              </div>
              <ArrowRight size={16} className="text-slate-400 group-hover:text-blue-600 shrink-0" />
            </button>
          </div>

          {/* 2B: Vault Lock Policy & AdSense Configuration (2 Balanced Panels) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Left Panel: Vault Access, Lock Mode & Bulk Delete Safety */}
            <div className="border border-slate-200 bg-white flex flex-col divide-y divide-slate-200">
              <div className="px-4 py-3 bg-slate-50 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Lock size={15} className="text-amber-600 shrink-0" />
                  <h3 className="text-xs font-black text-slate-800">ভল্ট এক্সেস ও নিরাপত্তা নীতি</h3>
                </div>
                <span className="text-[11px] font-bold text-slate-500 font-mono tabular-nums">
                  সাবস্ক্রাইবার: {toBengaliDigits(String(freeSubscribersCount))} জন
                </span>
              </div>

              {/* Document Lock Master Switch */}
              <div className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-8 h-8 border flex items-center justify-center shrink-0 ${
                      isDocumentLockEnabled
                        ? 'bg-amber-50 border-amber-200 text-amber-600'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-600'
                    }`}
                  >
                    {isDocumentLockEnabled ? <Lock size={15} /> : <Unlock size={15} />}
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-black text-slate-800 block">ডকুমেন্ট লক মাস্টার সুইচ</span>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      {isDocumentLockEnabled
                        ? 'সক্রিয় — নির্বাচিত লক নীতি অনুযায়ী ভল্ট প্রদর্শিত হবে'
                        : 'নিষ্ক্রিয় — সকল ভিজিটর বিনামূল্যে ডকুমেন্ট দেখতে পারবেন'}
                    </span>
                  </div>
                </div>
                <DashboardSwitch
                  checked={isDocumentLockEnabled}
                  disabled={isTogglingDocLock}
                  onChange={() => void handleToggleDocumentLock()}
                  title="ডকুমেন্ট লক চালু/বন্ধ করুন"
                />
              </div>

              {/* 3-Mode Vault Lock Policy */}
              <div className="p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-800">ভল্ট লক নীতি (Lock Mode)</span>
                  <span className="text-[11px] font-semibold text-slate-400">একটি মোড নির্বাচন করুন</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: 'hybrid' as DocumentLockMode,
                        label: 'হাইব্রিড (রেকমেন্ডেড)',
                        sub: 'ফ্রি সাবস্ক্রাইবে পড়া + বিকাশে ডাউনলোড/অ্যাড-ফ্রি',
                      },
                      {
                        id: 'free_subscribe' as DocumentLockMode,
                        label: 'ফ্রি সাবস্ক্রাইব',
                        sub: '১-ক্লিক গুগল সাবস্ক্রাইবে দেখা ও ডাউনলোড ফ্রি',
                      },
                      {
                        id: 'paid_bkash' as DocumentLockMode,
                        label: 'পেইড বিকাশ',
                        sub: 'প্রথম ৫টি ফ্রি, বাকি সব বিকাশ পেমেন্ট লকড',
                      },
                    ] as const
                  ).map((opt) => {
                    const active = documentLockMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isUpdatingLockMode}
                        onClick={() => void handleChangeLockMode(opt.id)}
                        className={`p-2.5 border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-200'
                        }`}
                      >
                        <div className="text-[11px] font-black leading-tight">{opt.label}</div>
                        <div
                          className={`text-[10px] mt-1 leading-snug ${
                            active ? 'text-blue-100' : 'text-slate-500'
                          }`}
                        >
                          {opt.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Bulk Delete Safety Toggle */}
              <div className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-8 h-8 border flex items-center justify-center shrink-0 ${
                      isVaultBulkDeleteEnabled
                        ? 'bg-rose-50 border-rose-200 text-rose-600'
                        : 'bg-slate-100 border-slate-200 text-slate-500'
                    }`}
                  >
                    <Trash2 size={15} />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-black text-slate-800 block">সব ভল্ট ডকুমেন্ট ডিলিট বাটন</span>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      {isVaultBulkDeleteEnabled
                        ? 'সতর্কতা: ভল্টে বাল্ক ডিলিট বাটন বর্তমানে সক্রিয়'
                        : 'নিরাপদ অবস্থা: বাল্ক ডিলিট বাটন লুকানো আছে'}
                    </span>
                  </div>
                </div>
                <DashboardSwitch
                  checked={isVaultBulkDeleteEnabled}
                  disabled={isTogglingVaultBulkDelete}
                  dangerWhenOn
                  onChange={() => void handleToggleVaultBulkDelete()}
                  title="ভল্ট বাল্ক ডিলিট বাটন চালু/বন্ধ করুন"
                />
              </div>
            </div>

            {/* Right Panel: Google AdSense & Monetization */}
            <div className="border border-slate-200 bg-white flex flex-col divide-y divide-slate-200">
              <div className="px-4 py-3 bg-slate-50 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <DollarSign size={15} className="text-emerald-600 shrink-0" />
                  <h3 className="text-xs font-black text-slate-800">Google AdSense ও মনিটাইজেশন</h3>
                </div>
                <DashboardSwitch
                  checked={adsenseConfig.enabled}
                  disabled={isSavingAdsense}
                  onChange={() => void handleSaveAdsenseSettings(!adsenseConfig.enabled)}
                  title="Google AdSense চালু/বন্ধ করুন"
                />
              </div>

              <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-black text-slate-600 mb-1">
                      AdSense Publisher ID
                    </label>
                    <input
                      type="text"
                      value={adsenseConfig.clientId}
                      onChange={(e) => setAdsenseConfig((prev) => ({ ...prev, clientId: e.target.value }))}
                      placeholder="ca-pub-xxxxxxxxxxxxxxxx"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 text-xs font-mono font-bold text-slate-800 outline-none focus:border-emerald-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-black text-slate-600 mb-1">
                        Feed Slot ID (ঐচ্ছিক)
                      </label>
                      <input
                        type="text"
                        value={adsenseConfig.slotFeedId || ''}
                        onChange={(e) => setAdsenseConfig((prev) => ({ ...prev, slotFeedId: e.target.value }))}
                        placeholder="ফিড অ্যাড স্লট আইডি"
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 text-xs font-mono font-bold text-slate-800 outline-none focus:border-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-black text-slate-600 mb-1">
                        Detail Slot ID (ঐচ্ছিক)
                      </label>
                      <input
                        type="text"
                        value={adsenseConfig.slotDetailId || ''}
                        onChange={(e) => setAdsenseConfig((prev) => ({ ...prev, slotDetailId: e.target.value }))}
                        placeholder="ডিটেইল পেজ অ্যাড স্লট"
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 text-xs font-mono font-bold text-slate-800 outline-none focus:border-emerald-600"
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-[11px] font-medium text-slate-500 leading-snug">
                    শুধুমাত্র পাবলিক সার্কুলার ভল্টে বিজ্ঞাপন দেখানো হবে; অডিট রেজিস্টার ও প্রো ইউজার সম্পূর্ণ অ্যাড-ফ্রি।
                  </p>
                  <button
                    type="button"
                    disabled={isSavingAdsense}
                    onClick={() => void handleSaveAdsenseSettings()}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-black shrink-0 cursor-pointer transition-colors whitespace-nowrap self-end sm:self-auto"
                  >
                    {adsenseSavedFlash ? 'সংরক্ষিত ✓' : 'সেটিংস সংরক্ষণ'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default AdminDashboard;