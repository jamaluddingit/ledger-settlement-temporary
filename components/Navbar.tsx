import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  LayoutDashboard, FilePlus2, ListFilter, PieChart, Home, Camera,
  ChevronDown, Sparkles, Lock, Unlock, CheckCircle2, Download, 
  Upload, ShieldCheck, LogOut, X, KeyRound, Settings, 
  Calendar, ShieldAlert, Filter, Printer, Menu, Fingerprint, 
  Bell, Check, XCircle, UserCheck, BellRing, ArrowRight, Library, Plus,
  Mail, ClipboardList, AlertTriangle, Sun, Moon, Link2, Send,
  ChevronLeft, ExternalLink, Users, Scale, BarChart3, Database, FileText, Landmark, Globe, LogIn,
  Search, LayoutGrid, List, ArrowUpDown, Eye, EyeOff, Clock, Activity, Loader2, Trash2, Wrench
} from 'lucide-react';
import { SettlementEntry } from '../types';
import { toBengaliDigits } from '../utils/numberUtils';
import { SavedLinksModal, SavedLink, getSavedLinksFromStorage } from './SavedLinksModal';

interface NavbarProps {
  activeTab: string;
  setActiveTab: (tab: string, subModule?: 'settlement' | 'correspondence', rType?: string, searchTerm?: string) => void;
  onDemoLoad: () => void;
  isLockedMode: boolean;
  setIsLockedMode: (val: boolean) => void;
  onExportSystem: () => void;
  onImportSystem: (file: File) => void;
  isAdmin: boolean;
  setIsAdmin: (status: boolean) => void;
  cycleLabel: string;
  showRegisterFilters: boolean;
  setShowRegisterFilters: (val: boolean) => void;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
  pendingEntries?: SettlementEntry[];
  unassignedEntries?: any[];
  onApprove?: (id: string) => void;
  onReject?: (id: string) => void;
  setShowPendingOnly?: (val: boolean) => void;
  onOpenLogin?: () => void;
  onLogout?: () => void;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  entryModule?: 'settlement' | 'correspondence' | null;
  registerSubModule?: 'settlement' | 'correspondence' | null;
  reportType?: string | null;
  contactLink?: string;
  onGoBack?: () => void;
  canGoBack?: boolean;
  hasHistory?: boolean;
  onOpenChangePassword?: () => void;
  moduleVisibility?: any;
  hasAuditRegisterAccess?: boolean;
  userEmail?: string | null;
  onGoogleSignIn?: () => void;
  onGoogleSignOut?: () => void;
  isGoogleAuthLoading?: boolean;
  activeArchiveCategory?: string;
  onSelectArchiveCategory?: (category: string) => void;
  archiveCategoryCounts?: Record<string, number>;
  archiveSearchTerm?: string;
  onChangeArchiveSearch?: (term: string) => void;
  archiveViewMode?: 'grid' | 'list';
  onToggleArchiveViewMode?: () => void;
  adminArchiveToolbarState?: {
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
  };
  rightScrollbarOffset?: number;
  isFrostedGlass?: boolean;
}

const ARCHIVE_NAV_CATEGORIES = ['সকল', 'সার্কুলার', 'অফিস আদেশ', 'গেজেট', 'অন্যান্য'];

const Navbar: React.FC<NavbarProps> = ({ 
  activeTab, 
  setActiveTab, 
  onDemoLoad,
  isLockedMode,
  setIsLockedMode,
  onExportSystem,
  onImportSystem,
  isAdmin,
  setIsAdmin,
  cycleLabel,
  showRegisterFilters,
  setShowRegisterFilters,
  onToggleSidebar,
  isSidebarOpen,
  pendingEntries = [],
  unassignedEntries = [],
  onApprove,
  onReject,
  setShowPendingOnly,
  onOpenLogin,
  onLogout,
  isDarkMode = false,
  onToggleDarkMode,
  entryModule = null,
  registerSubModule = null,
  reportType = null,
  contactLink = 'https://wa.me/8801700000000',
  onGoBack,
  canGoBack = true,
  hasHistory = false,
  onOpenChangePassword,
  moduleVisibility,
  hasAuditRegisterAccess = false,
  userEmail = null,
  onGoogleSignIn,
  onGoogleSignOut,
  isGoogleAuthLoading = false,
  activeArchiveCategory = 'সকল',
  onSelectArchiveCategory,
  archiveCategoryCounts,
  archiveSearchTerm = '',
  onChangeArchiveSearch,
  archiveViewMode = 'grid',
  onToggleArchiveViewMode,
  adminArchiveToolbarState,
  rightScrollbarOffset = 6,
  isFrostedGlass = false
}) => {
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showVaultToolsDropdown, setShowVaultToolsDropdown] = useState(false);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);
  const [showEntryDropdown, setShowEntryDropdown] = useState(false);
  const [isEntryHovered, setIsEntryHovered] = useState(false);
  const [showAuditRegisterDropdown, setShowAuditRegisterDropdown] = useState(false);
  const [auditRegExpandedGroup, setAuditRegExpandedGroup] = useState<'return' | 'links' | null>(null);
  const [mobileAuditRegExpanded, setMobileAuditRegExpanded] = useState(true);
  const [showLinksModal, setShowLinksModal] = useState(false);
  const [isLinksHovered, setIsLinksHovered] = useState(false);
  const [savedLinksList, setSavedLinksList] = useState<SavedLink[]>([]);

  const totalAdminNotifs = pendingEntries.length + unassignedEntries.length;
  
  const adminClickCount = useRef(0);
  const lastAdminClickTime = useRef(0);

  const handleAdminLoginClick = () => {
    const now = Date.now();
    if (now - lastAdminClickTime.current < 2500) {
      adminClickCount.current += 1;
    } else {
      adminClickCount.current = 1;
    }
    lastAdminClickTime.current = now;

    if (adminClickCount.current >= 20) {
      adminClickCount.current = 0;
      // Navigate directly to dashboard on 20 clicks as requested
      setActiveTab('dashboard');
      if (onOpenLogin) onOpenLogin();
      setIsMobileMenuOpen(false);
    }
  };
  
  const vaultToolsRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const entryDropdownRef = useRef<HTMLDivElement>(null);
  const auditRegisterDropdownRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const handleLinksMouseEnter = () => {
    setSavedLinksList(getSavedLinksFromStorage());
    setIsLinksHovered(true);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (vaultToolsRef.current && !vaultToolsRef.current.contains(e.target as Node)) {
        setShowVaultToolsDropdown(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setShowNotifDropdown(false);
      }
      if (entryDropdownRef.current && !entryDropdownRef.current.contains(e.target as Node)) {
        setShowEntryDropdown(false);
      }
      if (auditRegisterDropdownRef.current && !auditRegisterDropdownRef.current.contains(e.target as Node)) {
        setShowAuditRegisterDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const isEntryActive = activeTab === 'entry';
  const isArchiveActive = activeTab === 'archive';
  const isAuditRegisterTabActive =
    activeTab === 'landing' || activeTab === 'entry' || activeTab === 'register' || activeTab === 'return';

  return (
    <nav
      id="main-top-navbar"
      className="sticky top-0 z-[9991] h-[45px] no-print w-full shrink-0 transition-colors duration-300 bg-slate-900 border-b border-slate-800"
      style={!isAdmin && rightScrollbarOffset > 0 ? { paddingRight: `${rightScrollbarOffset}px` } : undefined}
    >
      <div className="max-w-full mx-auto h-full px-2 md:px-4 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          {isAdmin && (
            <button onClick={onToggleSidebar} className={`p-1 hover:bg-slate-800 rounded-lg transition-all text-slate-400 hover:text-white ${isSidebarOpen ? 'hidden lg:hidden' : 'flex'}`}><Menu size={16} /></button>
          )}
          
          {onGoBack && canGoBack && (isAdmin ? (activeTab !== 'landing' && activeTab !== 'dashboard') : canGoBack) && (
            <button 
              id="navbar-back-btn"
              onClick={onGoBack} 
              className="flex items-center justify-center w-7 h-7 bg-amber-500 hover:bg-amber-600 active:scale-95 text-slate-900 rounded-full shadow-[0_0_12px_rgba(245,158,11,0.4)] transition-all duration-300 animate-in zoom-in-95 shrink-0"
              title="পূর্ববর্তী পেজে ফিরে যান"
            >
              <ChevronLeft size={14} strokeWidth={3} />
            </button>
          )}
          
          {/* Custom Capsule/Pill Navigation Bar */}
          {isAdmin ? (
            <div className="hidden lg:flex items-center h-9 px-0.5 select-none gap-1">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('archive');
                  onSelectArchiveCategory?.('সকল');
                  window.dispatchEvent(new CustomEvent('reset-archive-view'));
                }}
                className={`px-2.5 xl:px-3 py-1 text-[11px] font-bold rounded-full transition-all duration-200 cursor-pointer flex items-center gap-1.5 border border-transparent shrink-0 ${
                  isArchiveActive && activeArchiveCategory === 'সকল'
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30 shadow-[0_0_12px_rgba(16,185,129,0.15)] font-black'
                    : 'text-slate-200 hover:text-white hover:bg-slate-800/80'
                }`}
              >
                <Library size={12} className="stroke-[2.5] text-emerald-400" />
                <span>অডিট ক্রাইটেরিয়া</span>
              </button>

              <div className="h-4 w-[1px] bg-slate-800 mx-0.5 shrink-0" />

              <div className="flex items-center gap-0.5">
                {ARCHIVE_NAV_CATEGORIES.map((cat) => {
                  const isCatActive = isArchiveActive && activeArchiveCategory === cat;
                  const count = archiveCategoryCounts?.[cat] ?? 0;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setActiveTab('archive');
                        onSelectArchiveCategory?.(cat);
                      }}
                      className={`px-2 xl:px-2.5 py-1 text-[11px] font-bold rounded-full transition-all duration-200 cursor-pointer whitespace-nowrap border border-transparent tabular-nums ${
                        isCatActive
                          ? 'bg-blue-600/30 text-blue-200 border-blue-500/50 font-black shadow-xs'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                      }`}
                    >
                      {cat} ({toBengaliDigits(String(count))}<span className="hidden 2xl:inline">টি</span>)
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="hidden lg:flex items-center h-9 px-0.5 select-none gap-1">
              {moduleVisibility?.archive !== false && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('archive');
                      onSelectArchiveCategory?.('সকল');
                      window.dispatchEvent(new CustomEvent('reset-archive-view'));
                      handleAdminLoginClick();
                    }}
                    className={`px-3 py-1 text-[11px] font-bold rounded-full transition-all duration-200 cursor-pointer flex items-center gap-1.5 border border-transparent shrink-0
                      ${isArchiveActive && activeArchiveCategory === 'সকল'
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30 shadow-[0_0_12px_rgba(16,185,129,0.15)] font-black'
                        : 'text-slate-200 hover:text-white hover:bg-slate-800/80'}`}
                  >
                    <Library size={12} className={`stroke-[2.5] ${isArchiveActive ? 'text-emerald-400' : 'text-slate-400'}`} />
                    <span>অডিট ক্রাইটেরিয়া</span>
                  </button>

                  <div className="h-4 w-[1px] bg-slate-800 mx-0.5 shrink-0" />

                  <div className="flex items-center gap-0.5">
                    {ARCHIVE_NAV_CATEGORIES.map((cat) => {
                      const isCatActive = isArchiveActive && activeArchiveCategory === cat;
                      const count = archiveCategoryCounts?.[cat] ?? 0;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setActiveTab('archive');
                            onSelectArchiveCategory?.(cat);
                          }}
                          className={`px-2 xl:px-2.5 py-1 text-[11px] font-bold rounded-full transition-all duration-200 cursor-pointer whitespace-nowrap border border-transparent tabular-nums ${
                            isCatActive
                              ? 'bg-blue-600/30 text-blue-200 border-blue-500/50 font-black shadow-xs'
                              : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                          }`}
                        >
                          {cat} ({toBengaliDigits(String(count))}<span className="hidden xl:inline">টি</span>)
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {/* অডিট রেজিস্টার (শুধুমাত্র অনুমোদিত জিমেইল ইউজার যাদের সুইচ অন আছে) */}
              {hasAuditRegisterAccess && (
                <>
                  {moduleVisibility?.archive !== false && (
                    <div className="h-4 w-[1px] bg-slate-800 mx-1 shrink-0" />
                  )}
                  <div className="relative" ref={auditRegisterDropdownRef}>
                    <button
                      type="button"
                      onClick={() => {
                        setSavedLinksList(getSavedLinksFromStorage());
                        setShowAuditRegisterDropdown(prev => !prev);
                      }}
                      className={`px-3 py-1 text-[11px] font-black rounded-full transition-all duration-200 cursor-pointer flex items-center gap-1.5 border shrink-0 whitespace-nowrap ${
                        isAuditRegisterTabActive || showAuditRegisterDropdown
                          ? 'bg-indigo-600 text-white border-indigo-400 shadow-[0_0_12px_rgba(79,70,229,0.35)]'
                          : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30 hover:bg-indigo-500/25 hover:text-white'
                      }`}
                    >
                      <Landmark size={12} className="stroke-[2.5]" />
                      <span>অডিট রেজিস্টার</span>
                      <ChevronDown size={11} className={`transition-transform duration-200 ${showAuditRegisterDropdown ? 'rotate-180' : ''}`} />
                    </button>

                    {showAuditRegisterDropdown && (
                      <div className="absolute top-full left-0 pt-[10px] z-[10000]">
                        <div className="w-72 max-h-[75vh] overflow-y-auto bg-slate-900 border border-slate-700/90 rounded-xl shadow-2xl p-2 space-y-1.5 backdrop-blur-xl animate-in fade-in slide-in-from-top-1 duration-150">
                          <div className="px-2.5 py-1.5 border-b border-slate-800 flex items-center justify-between">
                            <span className="text-[10px] font-black text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
                              <Landmark size={11} /> অডিট রেজিস্টার মডিউলসমূহ
                            </span>
                          </div>

                          {moduleVisibility?.home_button !== false && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveTab('landing');
                                setShowAuditRegisterDropdown(false);
                              }}
                              className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-bold rounded-lg transition-all text-left cursor-pointer ${
                                activeTab === 'landing'
                                  ? 'bg-blue-600 text-white'
                                  : 'text-slate-200 hover:text-white hover:bg-slate-800'
                              }`}
                            >
                              <Home size={13} className={activeTab === 'landing' ? 'text-white' : 'text-blue-400'} />
                              <span>হোম (ওভারভিউ)</span>
                            </button>
                          )}

                          {moduleVisibility?.entry !== false && (
                            <div className="bg-slate-950/50 rounded-lg p-1.5 border border-slate-800/80 space-y-1">
                              <span className="px-2 text-[9.5px] font-black text-emerald-400 uppercase tracking-wider flex items-center gap-1">
                                <FilePlus2 size={10} /> নতুন এন্ট্রি
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTab('entry', 'correspondence');
                                  setShowAuditRegisterDropdown(false);
                                }}
                                className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-[11px] font-bold rounded-md transition-all text-left cursor-pointer ${
                                  activeTab === 'entry' && entryModule === 'correspondence'
                                    ? 'bg-emerald-600/25 text-emerald-300 border border-emerald-500/40'
                                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                                }`}
                              >
                                <Mail size={12} className="text-emerald-400 shrink-0" />
                                <span>চিঠিপত্র এন্ট্রি</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTab('entry', 'settlement');
                                  setShowAuditRegisterDropdown(false);
                                }}
                                className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-[11px] font-bold rounded-md transition-all text-left cursor-pointer ${
                                  activeTab === 'entry' && entryModule === 'settlement'
                                    ? 'bg-blue-600/25 text-blue-300 border border-blue-500/40'
                                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                                }`}
                              >
                                <Plus size={12} className="text-blue-400 shrink-0" />
                                <span>মীমাংসা এন্ট্রি</span>
                              </button>
                            </div>
                          )}

                          {moduleVisibility?.register !== false && (
                            <div className="bg-slate-950/50 rounded-lg p-1.5 border border-slate-800/80 space-y-1">
                              <span className="px-2 text-[9.5px] font-black text-blue-400 uppercase tracking-wider flex items-center gap-1">
                                <ListFilter size={10} /> রেজিস্টার
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTab('register', 'correspondence');
                                  setShowAuditRegisterDropdown(false);
                                }}
                                className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-[11px] font-bold rounded-md transition-all text-left cursor-pointer ${
                                  activeTab === 'register' && registerSubModule === 'correspondence'
                                    ? 'bg-blue-600/25 text-blue-300 border border-blue-500/40'
                                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                                }`}
                              >
                                <ClipboardList size={12} className="text-blue-400 shrink-0" />
                                <span>চিঠিপত্র রেজি:</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTab('register', 'settlement');
                                  setShowAuditRegisterDropdown(false);
                                }}
                                className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-[11px] font-bold rounded-md transition-all text-left cursor-pointer ${
                                  activeTab === 'register' && registerSubModule === 'settlement'
                                    ? 'bg-indigo-600/25 text-indigo-300 border border-indigo-500/40'
                                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                                }`}
                              >
                                <FileText size={12} className="text-indigo-400 shrink-0" />
                                <span>মীমাংসিত রেজি:</span>
                              </button>
                            </div>
                          )}

                          {moduleVisibility?.return !== false && (
                            <div className="bg-slate-950/50 rounded-lg p-1.5 border border-slate-800/80 space-y-1">
                              <button
                                type="button"
                                onClick={() => setAuditRegExpandedGroup(prev => (prev === 'return' ? null : 'return'))}
                                className="w-full flex items-center justify-between px-2 py-1 text-[11px] font-black text-amber-400 hover:bg-slate-800/80 rounded-md cursor-pointer"
                              >
                                <span className="flex items-center gap-1.5">
                                  <PieChart size={12} /> রিটার্ণ ও সারাংশ
                                </span>
                                <ChevronDown size={11} className={`transition-transform ${auditRegExpandedGroup === 'return' ? 'rotate-180' : ''}`} />
                              </button>

                              {auditRegExpandedGroup === 'return' && (
                                <div className="pl-1.5 space-y-1 pt-1 max-h-56 overflow-y-auto">
                                  {[
                                    { label: 'মাসিক: ঢাকা রিটার্ণ', rType: 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ঢাকায় প্রেরণ।' },
                                    { label: 'মাসিক: ঢাকা রিটার্ণ - ২', rType: 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ঢাকায় প্রেরণ-২' },
                                    { label: 'মাসিক: ডিডি স্যার রিটার্ণ', rType: 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ডিডি স্যারের জন্য।' },
                                    { label: 'মাসিক: প্রাপ্ত বিএসআর', rType: 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: প্রাপ্ত বিএসআর' },
                                    { label: 'মাসিক: নিষ্পত্তি (বিএসআর)', rType: 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: নিষ্পত্তি - বিএসআর' },
                                    { label: 'মাসিক: নিষ্পত্তি (দ্বিপক্ষীয়)', rType: 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: নিষ্পত্তি - দ্বিপক্ষীয়' },
                                    { label: 'মাসিক: অনলাইন (বিএসআর)', rType: 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: অনলাইন প্রাপ্তি - বিএসআর' },
                                    { label: 'মাসিক: অনলাইন (দ্বিপক্ষীয়)', rType: 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: অনলাইন প্রাপ্তি - দ্বিপক্ষীয়' },
                                    { label: 'মাসিক: অনুচ্ছেদ নিষ্পত্তি', rType: 'মাসিক রিটার্ন: অনুচ্ছেদ নিষ্পত্তি সংক্রান্ত।' },
                                    { label: 'ত্রৈমাসিক: বিএসআর', rType: 'ত্রৈমাসিক রিটার্ন - ২' },
                                    { label: 'ত্রৈমাসিক: দ্বিপক্ষীয়', rType: 'ত্রৈমাসিক রিটার্ন - ১' },
                                    { label: 'ত্রৈমাসিক: বিস্তারিত - ১', rType: 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ১' },
                                    { label: 'ত্রৈমাসিক: বিস্তারিত - ২', rType: 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ২' },
                                    { label: 'ত্রৈমাসিক: বিস্তারিত - ৩', rType: 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ৩' },
                                    { label: 'ত্রৈমাসিক: বিস্তারিত - ৪', rType: 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ৪' },
                                    { label: 'ষাণ্মাসিক - ১', rType: 'ষাণ্মাসিক - ১' },
                                    { label: 'বাৎসরিক - ১', rType: 'বাৎসরিক রিটার্ন - ১' },
                                    { label: 'বাৎসরিক - ২', rType: 'বাৎসরিক রিটার্ন - ২' },
                                    { label: 'বাৎসরিক - ৩', rType: 'বাৎসরিক রিটার্ন - ৩' },
                                    { label: 'চাহিদা মোতাবেক রিপোর্ট', rType: 'চাহিদা মোতাবেক প্রাপ্তি রিপোর্ট' },
                                  ].map((rep) => (
                                    <button
                                      key={rep.rType}
                                      type="button"
                                      onClick={() => {
                                        setActiveTab('return', undefined, rep.rType);
                                        setShowAuditRegisterDropdown(false);
                                      }}
                                      className={`w-full text-left px-2.5 py-1.5 rounded-md text-[10.5px] font-bold transition-all cursor-pointer ${
                                        activeTab === 'return' && reportType === rep.rType
                                          ? 'bg-amber-600 text-white'
                                          : 'text-slate-300 hover:text-white hover:bg-slate-800'
                                      }`}
                                    >
                                      {rep.label}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {moduleVisibility?.links !== false && (
                            <div className="bg-slate-950/50 rounded-lg p-1.5 border border-slate-800/80 space-y-1">
                              <button
                                type="button"
                                onClick={() => setAuditRegExpandedGroup(prev => (prev === 'links' ? null : 'links'))}
                                className="w-full flex items-center justify-between px-2 py-1 text-[11px] font-black text-sky-400 hover:bg-slate-800/80 rounded-md cursor-pointer"
                              >
                                <span className="flex items-center gap-1.5">
                                  <Link2 size={12} /> লিংকসমূহ
                                </span>
                                <ChevronDown size={11} className={`transition-transform ${auditRegExpandedGroup === 'links' ? 'rotate-180' : ''}`} />
                              </button>
                              {auditRegExpandedGroup === 'links' && (
                                <div className="pl-1.5 space-y-1 pt-1">
                                  {savedLinksList.map((link) => (
                                    <a
                                      key={link.id}
                                      href={link.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[10.5px] font-bold text-slate-300 hover:text-white hover:bg-slate-800"
                                    >
                                      <span className="truncate">{link.title}</span>
                                      <ExternalLink size={10} className="shrink-0 ml-1" />
                                    </a>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setShowAuditRegisterDropdown(false);
                                      setShowLinksModal(true);
                                    }}
                                    className="w-full flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-[10.5px] font-black text-sky-400 hover:bg-sky-500/15 border border-sky-500/20 cursor-pointer"
                                  >
                                    <Plus size={11} />
                                    <span>লিংক দেখুন / যুক্ত করুন</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

                          {moduleVisibility?.home_button === false &&
                           moduleVisibility?.entry === false &&
                           moduleVisibility?.register === false &&
                           moduleVisibility?.return === false &&
                           moduleVisibility?.links === false && (
                            <p className="text-[11px] text-slate-400 text-center py-3 font-bold">
                              বর্তমানে কোনো অডিট রেজিস্টার অপশন চালু নেই।
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0 flex items-center justify-end gap-2">
          {isAdmin && (
            <div className="hidden lg:flex items-center justify-end gap-1.5 flex-1 min-w-0">
              <div className="relative flex-1 min-w-[140px] max-w-[300px] xl:max-w-[340px]">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  placeholder="শিরোনাম, স্মারক নং বা কিওয়ার্ড খুঁজুন..."
                  value={archiveSearchTerm}
                  onChange={(e) => {
                    if (!isArchiveActive) {
                      setActiveTab('archive');
                    }
                    onChangeArchiveSearch?.(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isArchiveActive) {
                      setActiveTab('archive');
                    }
                  }}
                  className="w-full h-8 pl-8 pr-7 bg-slate-800/90 hover:bg-slate-800 focus:bg-slate-950 text-white placeholder:text-slate-400 border border-slate-700/90 focus:border-blue-500 rounded-full text-[11px] font-bold outline-none transition-colors"
                />
                {archiveSearchTerm && (
                  <button
                    type="button"
                    onClick={() => onChangeArchiveSearch?.('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    title="সার্চ মুছুন"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  if (!isArchiveActive) setActiveTab('archive');
                  window.dispatchEvent(new CustomEvent('archive-toggle-sort'));
                }}
                className="h-8 w-8 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/90 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title={
                  (adminArchiveToolbarState?.sortOrder ?? 'newest') === 'newest'
                    ? 'বর্তমানে: রিসেন্ট আপলোড আগে (ক্লিক করলে পুরাতন আগে দেখাবে)'
                    : 'বর্তমানে: পুরাতন আপলোড আগে (ক্লিক করলে রিসেন্ট আগে দেখাবে)'
                }
                aria-label="ক্রম পরিবর্তন করুন"
              >
                <ArrowUpDown
                  size={14}
                  className={
                    (adminArchiveToolbarState?.sortOrder ?? 'newest') === 'newest'
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                  }
                />
              </button>

              {archiveViewMode === 'list' && (
                <button
                  type="button"
                  onClick={() => {
                    if (!isArchiveActive) setActiveTab('archive');
                    window.dispatchEvent(new CustomEvent('archive-toggle-list-header'));
                  }}
                  className={`h-8 w-8 border rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                    adminArchiveToolbarState?.hideListHeader
                      ? 'bg-blue-600/30 text-blue-300 border-blue-500/60 hover:bg-blue-600/40'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700/90'
                  }`}
                  title={adminArchiveToolbarState?.hideListHeader ? 'টেবিল হেডার দেখান' : 'টেবিল হেডার লুকান'}
                  aria-label={adminArchiveToolbarState?.hideListHeader ? 'টেবিল হেডার দেখান' : 'টেবিল হেডার লুকান'}
                >
                  {adminArchiveToolbarState?.hideListHeader ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (!isArchiveActive) setActiveTab('archive');
                  onToggleArchiveViewMode?.();
                }}
                className="h-8 w-8 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700/90 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title={archiveViewMode === 'grid' ? 'বর্তমানে: গ্রিড ভিউ (ক্লিক করলে লিস্ট ভিউ দেখাবে)' : 'বর্তমানে: লিস্ট ভিউ (ক্লিক করলে গ্রিড ভিউ দেখাবে)'}
                aria-label={archiveViewMode === 'grid' ? 'লিস্ট ভিউতে যান' : 'গ্রিড ভিউতে যান'}
              >
                {archiveViewMode === 'grid' ? <List size={14} /> : <LayoutGrid size={14} />}
              </button>
            </div>
          )}

          {isAdmin && (
            <div className="relative shrink-0" ref={notifRef}>
              <button 
                onClick={() => setShowNotifDropdown(!showNotifDropdown)}
                className={`p-1 rounded-lg border transition-all relative flex items-center justify-center ${showNotifDropdown || totalAdminNotifs > 0 ? 'bg-amber-500 text-white border-amber-400 shadow-[0_0_15px_rgba(245,158,11,0.3)]' : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'}`}
              >
                {totalAdminNotifs > 0 ? <BellRing size={16} className="animate-pulse" /> : <Bell size={16} />}
                {totalAdminNotifs > 0 && (
                  <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-red-600 text-white text-[8px] font-black rounded-full flex items-center justify-center border border-slate-900 shadow-sm animate-notif-scale">
                    {toBengaliDigits(totalAdminNotifs)}
                  </span>
                )}
              </button>

              {showNotifDropdown && (
                <div className="absolute top-[calc(100%+12px)] right-0 w-80 sm:w-96 bg-slate-900 border-2 border-amber-500/50 rounded-none shadow-2xl overflow-hidden z-[5010] animate-in fade-in slide-in-from-top-4 duration-300">
                  {/* Moderation Pending (Admin Only) */}
                  {pendingEntries.length > 0 && (
                    <div className="flex flex-col">
                      <div className="p-4 bg-gradient-to-r from-slate-800 to-slate-900 border-b border-slate-700 flex items-center justify-between">
                        <h4 className="text-[10px] font-black text-white uppercase tracking-widest flex items-center gap-2">
                          <ShieldAlert size={14} className="text-amber-500" /> মডোরেশন পেন্ডিং
                        </h4>
                        <span className="bg-amber-500 text-slate-900 text-[9px] font-black px-2 py-0.5 rounded-full shadow-lg">
                          {toBengaliDigits(pendingEntries.length)} টি এন্ট্রি
                        </span>
                      </div>
                      <div className="max-h-[180px] overflow-y-auto no-scrollbar py-1 bg-slate-900/50 backdrop-blur-xl border-b border-slate-800">
                        {pendingEntries.map((entry) => {
                          const isCorrespondence = 'diaryNo' in entry || 'letterNo' in entry;
                          const title = isCorrespondence 
                            ? (entry.description || entry.subject || "নতুন চিঠিপত্র এন্ট্রি")
                            : (entry.entityName || "নতুন মীমাংসা এন্ট্রি");
                          const subtitle = isCorrespondence
                            ? `ডায়েরি নং- ${toBengaliDigits(entry.diaryNo || "")} ${entry.diaryDate ? `(${entry.diaryDate})` : ''}`
                            : `${entry.branchName || ''} ${entry.auditYear ? `(${toBengaliDigits(entry.auditYear)})` : ''}`;

                          return (
                            <div 
                              key={entry.id} 
                              onClick={() => {
                                setActiveTab('register', isCorrespondence ? 'correspondence' : 'settlement');
                                setShowPendingOnly(true);
                                setShowNotifDropdown(false);
                              }}
                              className="px-5 py-3 hover:bg-slate-800/80 border-b border-slate-850 last:border-0 group transition-all cursor-pointer"
                            >
                              <div className="flex items-start justify-between gap-4">
                                <div className="flex-1 min-w-0">
                                  <p className="text-[12px] font-black text-slate-100 truncate group-hover:text-amber-400 transition-colors">{title}</p>
                                  <p className="text-[10px] font-bold text-slate-500 truncate mt-0.5">{subtitle}</p>
                                  <div className="mt-2 flex items-center gap-2">
                                    <span className="text-[8px] bg-slate-700 text-slate-300 px-2 py-0.5 rounded-full uppercase font-black tracking-tighter">
                                      {entry.paraType || (isCorrespondence ? "চিঠিপত্র" : "মীমাংসা")}
                                    </span>
                                    <span className="text-[9px] text-amber-400 font-bold bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-md">
                                      অপেক্ষমাণ এন্ট্রি
                                    </span>
                                  </div>
                                </div>
                                <div className="flex flex-col gap-2" onClick={(e) => e.stopPropagation()}>
                                  <button 
                                    onClick={() => onApprove?.(entry.id)}
                                    className="p-2 bg-emerald-500/10 text-emerald-500 rounded-xl hover:bg-emerald-500 hover:text-white transition-all shadow-sm border border-emerald-500/20 cursor-pointer"
                                    title="অনুমোদন দিন"
                                  >
                                    <Check size={14} strokeWidth={3} />
                                  </button>
                                  <button 
                                    onClick={() => onReject?.(entry.id)}
                                    className="p-2 bg-red-500/10 text-red-500 rounded-xl hover:bg-red-500 hover:text-white transition-all shadow-sm border border-red-500/20 cursor-pointer"
                                    title="বাতিল করুন"
                                  >
                                    <XCircle size={14} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Unassigned Entries notifications */}
                  {unassignedEntries.length > 0 && (
                    <div className="flex flex-col">
                      <div className="p-4 bg-gradient-to-r from-slate-800 to-slate-900 border-b border-slate-700 flex items-center justify-between">
                        <h4 className="text-[10px] font-black text-white uppercase tracking-widest flex items-center gap-2">
                          <AlertTriangle size={14} className="text-rose-400 animate-pulse" /> অনির্ধারিত চিঠিপত্র
                        </h4>
                        <span className="bg-rose-500 text-white text-[9px] font-black px-2 py-0.5 rounded-full shadow-lg">
                          {toBengaliDigits(unassignedEntries.length)} টি চিঠি
                        </span>
                      </div>
                      <div className="max-h-[220px] overflow-y-auto no-scrollbar py-2 bg-slate-900/50 backdrop-blur-xl">
                        {unassignedEntries.map((entry) => (
                          <div 
                            key={entry.id} 
                            onClick={() => {
                              setActiveTab('register', 'correspondence', undefined, entry.diaryNo);
                              setShowNotifDropdown(false);
                            }}
                            className="px-5 py-3 hover:bg-slate-800/80 border-b border-slate-800/30 last:border-0 group cursor-pointer transition-all flex flex-col gap-1 text-left"
                          >
                            <p className="text-[12px] font-black text-slate-100 truncate group-hover:text-rose-400 transition-colors">
                              {entry.description || "কোনো বিবরণ নেই"}
                            </p>
                            <div className="flex items-center justify-between text-[10px] text-slate-500 font-bold">
                              <span>ডায়েরি নং- {toBengaliDigits(entry.diaryNo || "")}</span>
                              <span className="text-blue-400">{entry.diaryDate}</span>
                            </div>
                            <span className="text-[9px] text-rose-400 font-bold bg-rose-500/10 border border-rose-500/20 px-2 py-0.5 rounded-md w-fit mt-1">প্রাপক নির্ধারণ করুন</span>
                          </div>
                        ))}
                      </div>
                      <div className="p-3 bg-slate-950 border-t border-slate-800">
                        <button
                          onClick={() => {
                            setActiveTab('register', 'correspondence', undefined, '__UNASSIGNED__');
                            setShowNotifDropdown(false);
                          }}
                          className="w-full py-2 bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 border border-rose-500/30 rounded-xl font-black text-[10.5px] transition-all flex items-center justify-center gap-1.5"
                        >
                          সব অনির্ধারিত চিঠিপত্র দেখুন <ArrowRight size={12} />
                        </button>
                      </div>
                    </div>
                  )}

                  {totalAdminNotifs === 0 && (
                    <div className="p-12 text-center space-y-4 opacity-40">
                      <UserCheck size={36} className="mx-auto text-slate-600" />
                      <p className="text-[11px] font-black text-slate-500 uppercase tracking-widest leading-relaxed">বর্তমানে কোনো অপেক্ষমান বা<br/>অনির্ধারিত এন্ট্রি নেই</p>
                    </div>
                  )}

                  {pendingEntries.length > 0 && (
                    <button 
                      onClick={() => { 
                        const firstPending = pendingEntries[0];
                        const isCorr = firstPending && ('diaryNo' in firstPending || 'letterNo' in firstPending);
                        setActiveTab('register', isCorr ? 'correspondence' : 'settlement');
                        setShowPendingOnly(true);
                        setShowNotifDropdown(false); 
                      }}
                      className="w-full py-4 bg-slate-800 hover:bg-slate-700 text-amber-500 text-[10px] font-black uppercase tracking-widest transition-all border-t border-slate-700 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      বিস্তারিত তালিকা দেখুন <ArrowRight size={14} />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}


          
          <div className={!isAdmin ? 'flex-1 min-w-0 flex items-center justify-end gap-2' : 'flex items-center gap-2 shrink-0'}>
            {!isAdmin && isArchiveActive && moduleVisibility?.archive !== false && (
              <div className="hidden lg:flex items-center justify-end gap-1.5 flex-1 min-w-0">
                <div className="relative flex-1 min-w-[220px] max-w-[420px] xl:max-w-[440px]">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="শিরোনাম, স্মারক নং বা কিওয়ার্ড খুঁজুন..."
                    value={archiveSearchTerm}
                    onChange={(e) => onChangeArchiveSearch?.(e.target.value)}
                    className="w-full h-8 pl-8 pr-7 bg-slate-800/90 hover:bg-slate-800 focus:bg-slate-950 text-white placeholder:text-slate-400 border border-slate-700/90 focus:border-blue-500 rounded-full text-[11px] font-bold outline-none transition-colors"
                  />
                  {archiveSearchTerm && (
                    <button
                      type="button"
                      onClick={() => onChangeArchiveSearch?.('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                      title="সার্চ মুছুন"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onToggleArchiveViewMode?.()}
                  className="h-8 w-8 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700/90 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  title={archiveViewMode === 'grid' ? 'বর্তমানে: গ্রিড ভিউ (ক্লিক করলে লিস্ট ভিউ দেখাবে)' : 'বর্তমানে: লিস্ট ভিউ (ক্লিক করলে গ্রিড ভিউ দেখাবে)'}
                  aria-label={archiveViewMode === 'grid' ? 'লিস্ট ভিউতে যান' : 'গ্রিড ভিউতে যান'}
                >
                  {archiveViewMode === 'grid' ? <List size={15} /> : <LayoutGrid size={15} />}
                </button>
              </div>
            )}

            {!isAdmin && (
              userEmail ? (
                <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700/80 rounded-full pl-2.5 pr-1 py-0.5">
                  <span className="text-[10.5px] font-mono font-bold text-emerald-300 max-w-[120px] xl:max-w-[180px] truncate" title={userEmail}>
                    {userEmail}
                  </span>
                  <button
                    type="button"
                    onClick={() => onGoogleSignOut?.()}
                    className="px-2 py-0.5 bg-rose-500/15 hover:bg-rose-600 text-rose-300 hover:text-white rounded-full text-[10px] font-black transition-all cursor-pointer flex items-center gap-1"
                    title="লগআউট করুন"
                  >
                    <LogOut size={11} />
                    <span className="hidden sm:inline">সাইন আউট</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isGoogleAuthLoading}
                  onClick={() => onGoogleSignIn?.()}
                  className="h-8 px-3 bg-white hover:bg-slate-100 disabled:opacity-90 text-slate-900 rounded-full text-[11px] font-black inline-flex items-center justify-center gap-1.5 shadow-md transition-all active:scale-95 cursor-pointer whitespace-nowrap"
                >
                  {isGoogleAuthLoading ? (
                    <Loader2 size={12} className="animate-spin text-blue-600 shrink-0" />
                  ) : (
                    <LogIn size={12} className="text-blue-600 shrink-0" />
                  )}
                  <span>লগিন</span>
                </button>
              )
            )}
            
            {isAdmin && (
              <div className="relative shrink-0" ref={vaultToolsRef}>
                {(() => {
                  const newTraffic = adminArchiveToolbarState?.newFreeTrafficCount ?? 0;
                  const isBusy = Boolean(
                    adminArchiveToolbarState?.isBulkDownloading ||
                      adminArchiveToolbarState?.isVaultBackfillRunning ||
                      adminArchiveToolbarState?.isDeletingAllVault
                  );
                  const weeklyOn = Boolean(adminArchiveToolbarState?.weeklyAutoEnabled);
                  const activeCatCount = archiveCategoryCounts?.[activeArchiveCategory] ?? 0;
                  const realCount = adminArchiveToolbarState?.realDocCount ?? 0;
                  const bulkDeleteActive = Boolean(
                    adminArchiveToolbarState?.isVaultBulkDeleteEnabled &&
                      realCount > 0 &&
                      !adminArchiveToolbarState?.isDeletingAllVault
                  );

                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowVaultToolsDropdown(prev => !prev)}
                        className={`h-8 px-2.5 rounded-full border text-[11px] font-black inline-flex items-center gap-1.5 transition-all cursor-pointer relative shrink-0 ${
                          showVaultToolsDropdown
                            ? 'bg-blue-600 text-white border-blue-500 shadow-md'
                            : newTraffic > 0
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/40 hover:bg-rose-500/25'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700/90'
                        }`}
                        title="টুলস ও সেটিংস (ভল্ট টুলস, মোড, ডাটাবেস ও লগআউট)"
                      >
                        {isBusy ? (
                          <Loader2 size={13} className="animate-spin text-blue-300 shrink-0" />
                        ) : (
                          <Wrench size={13} className="shrink-0" />
                        )}
                        <span className="hidden sm:inline">টুলস</span>
                        <ChevronDown
                          size={11}
                          className={`transition-transform duration-150 ${showVaultToolsDropdown ? 'rotate-180' : ''}`}
                        />
                        {newTraffic > 0 ? (
                          <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white text-[9px] font-black flex items-center justify-center shadow-sm">
                            {toBengaliDigits(newTraffic)}
                          </span>
                        ) : weeklyOn && !isBusy ? (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                        ) : null}
                      </button>

                      {showVaultToolsDropdown && (
                        <div className="absolute top-[calc(100%+10px)] right-0 w-72 max-h-[82vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-2 space-y-1.5 z-[5010] animate-in fade-in slide-in-from-top-2 duration-150">
                          <div className="px-2.5 py-1 border-b border-slate-800 flex items-center justify-between">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                              অ্যাডমিন ভল্ট টুলস
                            </span>
                            <span className="text-[10px] font-bold text-slate-400">
                              {activeArchiveCategory} ({toBengaliDigits(String(activeCatCount))}টি)
                            </span>
                          </div>

                          <button
                            type="button"
                            disabled={Boolean(adminArchiveToolbarState?.isBulkDownloading) || activeCatCount === 0}
                            onClick={() => {
                              setShowVaultToolsDropdown(false);
                              if (!isArchiveActive) setActiveTab('archive');
                              window.dispatchEvent(new CustomEvent('archive-trigger-zip-download'));
                            }}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-blue-600/25 disabled:opacity-50 text-slate-200 hover:text-white border border-slate-700/60 text-xs font-bold transition-colors cursor-pointer text-left"
                          >
                            <span className="flex items-center gap-2">
                              {adminArchiveToolbarState?.isBulkDownloading ? (
                                <Loader2 size={14} className="animate-spin text-blue-400 shrink-0" />
                              ) : (
                                <Download size={14} className="text-blue-400 shrink-0" />
                              )}
                              <span>
                                {activeArchiveCategory === 'সকল'
                                  ? 'সকল ডকুমেন্ট ZIP ডাউনলোড'
                                  : `${activeArchiveCategory} ZIP ডাউনলোড`}
                              </span>
                            </span>
                            <span className="text-[10px] font-black text-slate-400">
                              {toBengaliDigits(String(activeCatCount))}টি
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => window.dispatchEvent(new CustomEvent('archive-toggle-weekly-auto'))}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-200 hover:text-white border border-slate-700/60 text-xs font-bold transition-colors cursor-pointer text-left"
                          >
                            <span className="flex items-center gap-2">
                              <Clock size={14} className={weeklyOn ? 'text-emerald-400 shrink-0' : 'text-slate-400 shrink-0'} />
                              <span>সাপ্তাহিক অটো-ডাউনলোড</span>
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                weeklyOn
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                  : 'bg-slate-700 text-slate-300'
                              }`}
                            >
                              {weeklyOn
                                ? `চালু (${adminArchiveToolbarState?.weeklyNextDaysLeft === 0 ? 'আজ' : `${toBengaliDigits(String(adminArchiveToolbarState?.weeklyNextDaysLeft ?? 7))} দিন`})`
                                : 'বন্ধ'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setShowVaultToolsDropdown(false);
                              if (!isArchiveActive) setActiveTab('archive');
                              window.dispatchEvent(new CustomEvent('archive-open-traffic'));
                            }}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-indigo-600/25 text-slate-200 hover:text-white border border-slate-700/60 text-xs font-bold transition-colors cursor-pointer text-left"
                          >
                            <span className="flex items-center gap-2">
                              <Activity size={14} className={newTraffic > 0 ? 'text-rose-400 shrink-0' : 'text-indigo-400 shrink-0'} />
                              <span>ট্রাফিক ও ব্যবহারকারী বিশ্লেষণ</span>
                            </span>
                            {newTraffic > 0 && (
                              <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black">
                                {toBengaliDigits(newTraffic)} নতুন
                              </span>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setShowVaultToolsDropdown(false);
                              if (!isArchiveActive) setActiveTab('archive');
                              window.dispatchEvent(new CustomEvent('archive-open-backfill'));
                            }}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-200 hover:text-white border border-slate-700/60 text-xs font-bold transition-colors cursor-pointer text-left"
                          >
                            <span className="flex items-center gap-2">
                              {adminArchiveToolbarState?.isVaultBackfillRunning ? (
                                <Loader2 size={14} className="animate-spin text-indigo-400 shrink-0" />
                              ) : (
                                <ShieldAlert size={14} className="text-amber-400 shrink-0" />
                              )}
                              <span>ভল্ট ফিঙ্গারপ্রিন্ট ব্যাকফিল স্ক্যানার</span>
                            </span>
                            {adminArchiveToolbarState?.isVaultBackfillRunning && (
                              <span className="text-[10px] font-black text-indigo-300">চলছে</span>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={!bulkDeleteActive}
                            onClick={() => {
                              if (!bulkDeleteActive) return;
                              setShowVaultToolsDropdown(false);
                              if (!isArchiveActive) setActiveTab('archive');
                              window.dispatchEvent(new CustomEvent('archive-open-delete-all'));
                            }}
                            title={
                              !adminArchiveToolbarState?.isVaultBulkDeleteEnabled
                                ? 'সব ডকুমেন্ট ডিলিট বাটন বর্তমানে নিষ্ক্রিয় (অ্যাডমিন প্যানেল থেকে সুইচ ON করুন)'
                                : realCount > 0
                                ? `ভল্টের সকল ডকুমেন্ট (${toBengaliDigits(realCount)}টি) এক-ক্লিকে মুছুন`
                                : 'ভল্টে মুছার মতো কোনো ডকুমেন্ট নেই'
                            }
                            className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs font-bold transition-colors text-left ${
                              bulkDeleteActive
                                ? 'bg-rose-500/15 hover:bg-rose-600 text-rose-300 hover:text-white border-rose-500/35 cursor-pointer'
                                : 'bg-slate-800/50 text-slate-500 border-slate-800 opacity-60 cursor-not-allowed'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              {adminArchiveToolbarState?.isDeletingAllVault ? (
                                <Loader2 size={14} className="animate-spin shrink-0" />
                              ) : (
                                <Trash2 size={14} className="shrink-0" />
                              )}
                              <span>ভল্টের সব ডকুমেন্ট মুছুন</span>
                            </span>
                            {!adminArchiveToolbarState?.isVaultBulkDeleteEnabled && (
                              <Lock size={12} className="shrink-0 opacity-70" />
                            )}
                          </button>

                          <div className="pt-1.5 mt-1 border-t border-slate-800 space-y-1.5">
                            <span className="px-2.5 text-[10px] font-black text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                              <Settings size={11} className="text-slate-400" /> সিস্টেম ও সেটিংস
                            </span>

                            <button
                              type="button"
                              onClick={() => setIsLockedMode(!isLockedMode)}
                              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-200 hover:text-white border border-slate-700/60 text-xs font-bold transition-colors cursor-pointer text-left"
                            >
                              <span className="flex items-center gap-2">
                                {isLockedMode ? (
                                  <Lock size={14} className="text-emerald-400 shrink-0" />
                                ) : (
                                  <Unlock size={14} className="text-rose-400 shrink-0" />
                                )}
                                <span>সিস্টেম মোড</span>
                              </span>
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-slate-900 border border-slate-700 rounded-md text-[10px] font-black uppercase tracking-wider">
                                <span className={`w-1.5 h-1.5 rounded-full ${isLockedMode ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]' : 'bg-red-500 animate-pulse'}`} />
                                <span className={isLockedMode ? 'text-emerald-300' : 'text-rose-300'}>
                                  {isLockedMode ? 'Locked' : 'Edit'}
                                </span>
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setShowVaultToolsDropdown(false);
                                onExportSystem();
                              }}
                              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-200 hover:text-white border border-slate-700/60 text-xs font-bold transition-colors cursor-pointer text-left"
                            >
                              <Download size={14} className="text-slate-400 shrink-0" />
                              <span>এক্সপোর্ট ডাটাবেস</span>
                            </button>

                            <label className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-200 hover:text-white border border-slate-700/60 text-xs font-bold transition-colors cursor-pointer text-left">
                              <Upload size={14} className="text-slate-400 shrink-0" />
                              <span>ইম্পোর্ট ডাটাবেস</span>
                              <input
                                type="file"
                                accept=".json"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) {
                                    onImportSystem?.(file);
                                    e.target.value = '';
                                    setShowVaultToolsDropdown(false);
                                  }
                                }}
                              />
                            </label>

                            <button
                              type="button"
                              onClick={() => {
                                setShowVaultToolsDropdown(false);
                                onLogout?.();
                              }}
                              className="w-full flex items-center justify-center gap-2 py-2 bg-rose-500/15 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 rounded-lg font-black text-xs transition-all cursor-pointer"
                            >
                              <LogOut size={14} />
                              <span>লগআউট করুন</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}
            
            <button 
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)} 
              className={`lg:hidden p-1.5 rounded-lg border transition-all flex items-center justify-center ${
                isMobileMenuOpen 
                  ? 'bg-blue-600 text-white border-blue-500' 
                  : 'bg-slate-800 text-white border-slate-700 hover:bg-slate-700'
              }`}
              title="মেনু খুলুন"
            >
              {isMobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </div>

      {/* Comprehensive Mobile Menu Overlay */}
      {isMobileMenuOpen && (
        <div className="lg:hidden fixed inset-x-0 top-[45px] max-h-[calc(100vh-45px)] overflow-y-auto bg-slate-900/98 backdrop-blur-2xl border-b border-slate-800 p-4 shadow-2xl z-[9990] flex flex-col gap-4 animate-in slide-in-from-top-2 duration-200">
          
          {!isAdmin && (
            <div className="space-y-3">
              {moduleVisibility?.archive !== false && (
                <div className="space-y-2">
                  <span className="text-[10px] font-black text-emerald-400 uppercase tracking-wider flex items-center gap-1.5 px-1">
                    <Library size={12} /> অডিট ক্রাইটেরিয়া
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {ARCHIVE_NAV_CATEGORIES.map((cat) => {
                      const isCatActive = isArchiveActive && activeArchiveCategory === cat;
                      const count = archiveCategoryCounts?.[cat] ?? 0;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setActiveTab('archive');
                            onSelectArchiveCategory?.(cat);
                            setIsMobileMenuOpen(false);
                          }}
                          className={`p-2.5 rounded-xl text-[11px] font-bold flex items-center justify-center border transition-all tabular-nums ${
                            isCatActive
                              ? 'bg-blue-600 text-white border-blue-500 shadow-md'
                              : 'bg-slate-800/90 text-slate-300 border-slate-700/80 hover:bg-slate-700'
                          }`}
                        >
                          {cat} ({toBengaliDigits(String(count))}টি)
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {!userEmail ? (
                <button
                  type="button"
                  disabled={isGoogleAuthLoading}
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    onGoogleSignIn?.();
                  }}
                  className="w-full py-2.5 bg-white hover:bg-slate-100 disabled:opacity-90 text-slate-900 rounded-xl text-xs font-black flex items-center justify-center gap-2 shadow-md transition-all"
                >
                  {isGoogleAuthLoading ? (
                    <Loader2 size={14} className="animate-spin text-blue-600 shrink-0" />
                  ) : (
                    <LogIn size={14} className="text-blue-600 shrink-0" />
                  )}
                  <span>লগিন (Gmail)</span>
                </button>
              ) : (
                <div className="flex items-center justify-between gap-2 p-2.5 bg-slate-800/70 rounded-xl border border-slate-700/80">
                  <span className="text-[11px] font-mono font-bold text-emerald-300 truncate">{userEmail}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      onGoogleSignOut?.();
                    }}
                    className="px-2.5 py-1 bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded-lg text-[10px] font-black shrink-0"
                  >
                    সাইন আউট
                  </button>
                </div>
              )}

              {hasAuditRegisterAccess && (
                <div className="pt-2 border-t border-slate-800/80 space-y-2">
                  <button
                    type="button"
                    onClick={() => setMobileAuditRegExpanded(prev => !prev)}
                    className="w-full flex items-center justify-between px-3 py-2 bg-indigo-600/20 border border-indigo-500/40 rounded-xl text-xs font-black text-indigo-300"
                  >
                    <span className="flex items-center gap-2">
                      <Landmark size={14} /> অডিট রেজিস্টার
                    </span>
                    <ChevronDown size={14} className={`transition-transform ${mobileAuditRegExpanded ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 1. মূল ন্যাভিগেশন */}
          {(isAdmin || (hasAuditRegisterAccess && mobileAuditRegExpanded)) && (
          <div className="space-y-1.5">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block px-1">মূল মেনু</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(isAdmin || moduleVisibility?.home_button !== false) && (
                <button
                  onClick={() => {
                    setActiveTab('landing');
                    setIsMobileMenuOpen(false);
                  }}
                  className={`p-2.5 rounded-xl text-[11px] font-bold flex flex-col items-center justify-center gap-1.5 border transition-all ${
                    activeTab === 'landing'
                      ? 'bg-blue-600 text-white border-blue-500 shadow-md'
                      : 'bg-slate-800/90 text-slate-300 border-slate-700/80 hover:bg-slate-700'
                  }`}
                >
                  <Home size={16} />
                  <span>হোম</span>
                </button>
              )}

              {isAdmin && (
                <button
                  onClick={() => {
                    setActiveTab('dashboard');
                    setIsMobileMenuOpen(false);
                  }}
                  className={`p-2.5 rounded-xl text-[11px] font-bold flex flex-col items-center justify-center gap-1.5 border transition-all ${
                    activeTab === 'dashboard'
                      ? 'bg-indigo-600 text-white border-indigo-500 shadow-md'
                      : 'bg-slate-800/90 text-slate-300 border-slate-700/80 hover:bg-slate-700'
                  }`}
                >
                  <LayoutDashboard size={16} />
                  <span>ড্যাশবোর্ড</span>
                </button>
              )}

              {isAdmin && (
                <button
                  onClick={() => {
                    setActiveTab('archive');
                    window.dispatchEvent(new CustomEvent('reset-archive-view'));
                    setIsMobileMenuOpen(false);
                  }}
                  className={`p-2.5 rounded-xl text-[11px] font-bold flex flex-col items-center justify-center gap-1.5 border transition-all ${
                    isArchiveActive
                      ? 'bg-rose-500/20 text-rose-400 border-rose-500/40 font-black'
                      : 'bg-slate-800/90 text-slate-300 border-slate-700/80 hover:bg-slate-700'
                  }`}
                >
                  <Library size={16} />
                  <span className="truncate">ক্রাইটেরিয়া</span>
                </button>
              )}

              {(isAdmin || moduleVisibility?.links !== false) && (
                <button
                  onClick={() => {
                    setShowLinksModal(true);
                    setIsMobileMenuOpen(false);
                  }}
                  className="p-2.5 rounded-xl text-[11px] font-bold flex flex-col items-center justify-center gap-1.5 border transition-all bg-slate-800/90 text-slate-300 border-slate-700/80 hover:bg-slate-700"
                >
                  <Link2 size={16} />
                  <span>লিংকসমূহ</span>
                </button>
              )}
            </div>
          </div>
          )}

          {/* 2. নতুন এন্ট্রি ও রেজিস্টার */}
          {(isAdmin || (hasAuditRegisterAccess && mobileAuditRegExpanded)) && ((isAdmin || moduleVisibility?.entry !== false) || (isAdmin || moduleVisibility?.register !== false)) && (
            <div className={`grid ${
              ((isAdmin || moduleVisibility?.entry !== false) && (isAdmin || moduleVisibility?.register !== false))
                ? 'grid-cols-2'
                : 'grid-cols-1'
            } gap-3`}>
              {/* নতুন এন্ট্রি */}
              {(isAdmin || moduleVisibility?.entry !== false) && (
                <div className="space-y-1.5">
                  <span className="text-[10px] font-black text-emerald-400 uppercase tracking-wider block px-1 flex items-center gap-1">
                    <FilePlus2 size={11} /> নতুন এন্ট্রি
                  </span>
                  <div className="flex flex-col gap-1.5">
                    <button
                      onClick={() => {
                        setActiveTab('entry', 'correspondence');
                        setIsMobileMenuOpen(false);
                      }}
                      className={`w-full p-2 rounded-lg text-[11px] font-bold flex items-center gap-2 border transition-all text-left ${
                        activeTab === 'entry' && entryModule === 'correspondence'
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 font-black'
                          : 'bg-slate-800/80 text-slate-300 border-slate-700/70 hover:bg-slate-700'
                      }`}
                    >
                      <Mail size={13} className="text-emerald-400 shrink-0" />
                      <span>চিঠিপত্র এন্ট্রি</span>
                    </button>

                    <button
                      onClick={() => {
                        setActiveTab('entry', 'settlement');
                        setIsMobileMenuOpen(false);
                      }}
                      className={`w-full p-2 rounded-lg text-[11px] font-bold flex items-center gap-2 border transition-all text-left ${
                        activeTab === 'entry' && entryModule === 'settlement'
                          ? 'bg-blue-500/20 text-blue-300 border-blue-500/40 font-black'
                          : 'bg-slate-800/80 text-slate-300 border-slate-700/70 hover:bg-slate-700'
                      }`}
                    >
                      <Plus size={13} className="text-blue-400 shrink-0" />
                      <span>মীমাংসা এন্ট্রি</span>
                    </button>
                  </div>
                </div>
              )}

              {/* রেজিস্টারসমূহ */}
              {(isAdmin || moduleVisibility?.register !== false) && (
                <div className="space-y-1.5">
                  <span className="text-[10px] font-black text-blue-400 uppercase tracking-wider block px-1 flex items-center gap-1">
                    <ListFilter size={11} /> রেজিস্টারসমূহ
                  </span>
                  <div className="flex flex-col gap-1.5">
                    <button
                      onClick={() => {
                        setActiveTab('register', 'correspondence');
                        setIsMobileMenuOpen(false);
                      }}
                      className={`w-full p-2 rounded-lg text-[11px] font-bold flex items-center gap-2 border transition-all text-left ${
                        activeTab === 'register' && registerSubModule === 'correspondence'
                          ? 'bg-blue-500/20 text-blue-300 border-blue-500/40 font-black'
                          : 'bg-slate-800/80 text-slate-300 border-slate-700/70 hover:bg-slate-700'
                      }`}
                    >
                      <ClipboardList size={13} className="text-blue-400 shrink-0" />
                      <span>চিঠিপত্র রেজি:</span>
                    </button>

                    <button
                      onClick={() => {
                        setActiveTab('register', 'settlement');
                        setIsMobileMenuOpen(false);
                      }}
                      className={`w-full p-2 rounded-lg text-[11px] font-bold flex items-center gap-2 border transition-all text-left ${
                        activeTab === 'register' && registerSubModule === 'settlement'
                          ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40 font-black'
                          : 'bg-slate-800/80 text-slate-300 border-slate-700/70 hover:bg-slate-700'
                      }`}
                    >
                      <FileText size={13} className="text-indigo-400 shrink-0" />
                      <span>মীমাংসিত রেজি:</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. রিটার্ণ ও সারাংশ */}
          {(isAdmin || (hasAuditRegisterAccess && mobileAuditRegExpanded)) && (isAdmin || moduleVisibility?.return !== false) && (
            <div className="space-y-3 pt-1 border-t border-slate-800/80">
              <span className="text-[10px] font-black text-amber-400 uppercase tracking-wider flex items-center gap-1.5 px-1">
                <PieChart size={12} /> রিটার্ণ ও সারাংশ রিপোর্ট
              </span>

              {/* ৩.১ মাসিক রিটার্নসমূহ */}
              <div className="space-y-1.5 bg-slate-950/40 p-2.5 rounded-xl border border-slate-800/60">
                <span className="text-[9.5px] font-black text-slate-400 uppercase tracking-wider block px-1">
                  📅 মাসিক রিটার্নসমূহ
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ঢাকায় প্রেরণ।');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ঢাকায় প্রেরণ।'
                        ? 'bg-blue-600 text-white border-blue-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>১. ঢাকা প্রেরণ রিটার্ণ</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ঢাকায় প্রেরণ-২');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ঢাকায় প্রেরণ-২'
                        ? 'bg-blue-600 text-white border-blue-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>২. ঢাকা রিটার্ন-২</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ডিডি স্যারের জন্য।');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ডিডি স্যারের জন্য।'
                        ? 'bg-amber-600 text-white border-amber-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>৩. ডিডি স্যার চিঠিপত্র রিটার্ণ</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: প্রাপ্ত বিএসআর');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: প্রাপ্ত বিএসআর'
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>৪. প্রাপ্ত বিএসআর</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: নিষ্পত্তি - বিএসআর');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: নিষ্পত্তি - বিএসআর'
                        ? 'bg-blue-600 text-white border-blue-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>৫. নিষ্পত্তি - বিএসআর</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: নিষ্পত্তি - দ্বিপক্ষীয়');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: নিষ্পত্তি - দ্বিপক্ষীয়'
                        ? 'bg-blue-600 text-white border-blue-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>৬. নিষ্পত্তি - দ্বিপক্ষীয়</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: অনলাইন প্রাপ্তি - বিএসআর');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: অনলাইন প্রাপ্তি - বিএসআর'
                        ? 'bg-blue-600 text-white border-blue-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>৭. অনলাইন প্রাপ্তি (বিএসআর)</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: অনলাইন প্রাপ্তি - দ্বিপক্ষীয়');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: অনলাইন প্রাপ্তি - দ্বিপক্ষীয়'
                        ? 'bg-blue-600 text-white border-blue-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>৮. অনলাইন প্রাপ্তি (দ্বিপক্ষীয়)</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'মাসিক রিটার্ন: অনুচ্ছেদ নিষ্পত্তি সংক্রান্ত।');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'মাসিক রিটার্ন: অনুচ্ছেদ নিষ্পত্তি সংক্রান্ত।'
                        ? 'bg-indigo-600 text-white border-indigo-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>৯. অনুচ্ছেদ নিষ্পত্তি রিটার্ণ</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>
                </div>
              </div>

              {/* ৩.২ ত্রৈমাসিক রিটার্নসমূহ (বিএসআর, দ্বিপক্ষীয়, বিস্তারিত ১ ও ২) */}
              <div className="space-y-1.5 bg-slate-950/40 p-2.5 rounded-xl border border-amber-500/20">
                <span className="text-[9.5px] font-black text-amber-400 uppercase tracking-wider block px-1">
                  📊 ত্রৈমাসিক রিটার্নসমূহ
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'ত্রৈমাসিক রিটার্ন - ২');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'ত্রৈমাসিক রিটার্ন - ২'
                        ? 'bg-amber-600 text-white border-amber-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>ত্রৈমাসিক: বিএসআর</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'ত্রৈমাসিক রিটার্ন - ১');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'ত্রৈমাসিক রিটার্ন - ১'
                        ? 'bg-amber-600 text-white border-amber-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>ত্রৈমাসিক: দ্বিপক্ষীয়</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ১');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ১'
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>বিস্তারিত - ১</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ২');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ২'
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>বিস্তারিত - ২</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ৩');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ৩'
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>বিস্তারিত - ৩</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ৪');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ৪'
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>বিস্তারিত - ৪</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>
                </div>
              </div>

              {/* ৩.৩ ষাণ্মাসিক, বাৎসরিক ও চাহিদা মোতাবেক */}
              <div className="space-y-1.5 bg-slate-950/40 p-2.5 rounded-xl border border-slate-800/60">
                <span className="text-[9.5px] font-black text-cyan-400 uppercase tracking-wider block px-1">
                  📈 ষাণ্মাসিক, বাৎসরিক ও অন্যান্য রিপোর্ট
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'ষাণ্মাসিক - ১');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'ষাণ্মাসিক - ১'
                        ? 'bg-cyan-600 text-white border-cyan-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>ষাণ্মাসিক - ১</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'বাৎসরিক রিটার্ন - ১');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'বাৎসরিক রিটার্ন - ১' || reportType === 'বাৎসরিক রিটার্ণ: অনুচ্ছেদ নিষ্পত্তি সংক্রান্ত।'
                        ? 'bg-purple-600 text-white border-purple-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>বাৎসরিক - ১</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'বাৎসরিক রিটার্ন - ২');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'বাৎসরিক রিটার্ন - ২'
                        ? 'bg-purple-600 text-white border-purple-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>বাৎসরিক - ২</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'বাৎসরিক রিটার্ন - ৩');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'বাৎসরিক রিটার্ন - ৩'
                        ? 'bg-purple-600 text-white border-purple-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>বাৎসরিক - ৩</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('return', null, 'চাহিদা মোতাবেক প্রাপ্তি রিপোর্ট');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-between border transition-all ${
                      reportType === 'চাহিদা মোতাবেক প্রাপ্তি রিপোর্ট'
                        ? 'bg-teal-600 text-white border-teal-500'
                        : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700'
                    }`}
                  >
                    <span>চাহিদা মোতাবেক</span>
                    <ArrowRight size={11} className="opacity-50" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 4. এডমিন ও সেটিংস অপশন */}
          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            {isAdmin ? (
              <>
                <span className="text-[10px] font-black text-rose-400 uppercase tracking-wider block px-1 flex items-center gap-1">
                  <ShieldCheck size={12} /> এডমিন নিয়ন্ত্রণ ও সেটিংস
                </span>
                
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => {
                      setActiveTab('setup_receivers');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`p-2 rounded-lg text-[10.5px] font-bold flex items-center gap-2 border transition-all text-left ${
                      activeTab === 'setup_receivers'
                        ? 'bg-indigo-600 text-white border-indigo-500'
                        : 'bg-slate-800/80 text-slate-300 border-slate-700/80 hover:bg-slate-700'
                    }`}
                  >
                    <Users size={13} className="text-indigo-400 shrink-0" />
                    <span>রিসিভার ব্যবস্থাপনা</span>
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('initial_balance');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`p-2 rounded-lg text-[10.5px] font-bold flex items-center gap-2 border transition-all text-left ${
                      activeTab === 'initial_balance'
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-slate-800/80 text-slate-300 border-slate-700/80 hover:bg-slate-700'
                    }`}
                  >
                    <Scale size={13} className="text-emerald-400 shrink-0" />
                    <span>প্রারম্ভিক জের</span>
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('admin_analytics');
                      setIsMobileMenuOpen(false);
                    }}
                    className={`p-2 rounded-lg text-[10.5px] font-bold flex items-center gap-2 border transition-all text-left ${
                      activeTab === 'admin_analytics'
                        ? 'bg-blue-600 text-white border-blue-500'
                        : 'bg-slate-800/80 text-slate-300 border-slate-700/80 hover:bg-slate-700'
                    }`}
                  >
                    <BarChart3 size={13} className="text-blue-400 shrink-0" />
                    <span>এনালাইটিক্স</span>
                  </button>

                  <button
                    onClick={() => {
                      if (onOpenChangePassword) onOpenChangePassword();
                      setIsMobileMenuOpen(false);
                    }}
                    className="p-2 rounded-lg text-[10.5px] font-bold flex items-center gap-2 border transition-all bg-slate-800/80 text-slate-300 border-slate-700/80 hover:bg-slate-700 text-left"
                  >
                    <KeyRound size={13} className="text-amber-400 shrink-0" />
                    <span>পাসওয়ার্ড পরিবর্তন</span>
                  </button>

                  <button
                    onClick={onExportSystem}
                    className="p-2 rounded-lg text-[10.5px] font-bold flex items-center gap-2 border transition-all bg-slate-800/80 text-slate-300 border-slate-700/80 hover:bg-slate-700 text-left"
                  >
                    <Download size={13} className="text-teal-400 shrink-0" />
                    <span>ডাটা এক্সপোর্ট</span>
                  </button>

                  <label className="p-2 rounded-lg text-[10.5px] font-bold flex items-center gap-2 border transition-all bg-slate-800/80 text-slate-300 border-slate-700/80 hover:bg-slate-700 text-left cursor-pointer">
                    <Upload size={13} className="text-teal-400 shrink-0" />
                    <span>ডাটা ইম্পোর্ট</span>
                    <input 
                      type="file" 
                      accept=".json" 
                      className="hidden" 
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          onImportSystem?.(file);
                          e.target.value = '';
                          setIsMobileMenuOpen(false);
                        }
                      }}
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={() => setIsLockedMode(!isLockedMode)}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-black border flex items-center justify-center gap-1.5 transition-all ${
                      isLockedMode 
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' 
                        : 'bg-red-500/20 text-red-300 border-red-500/40'
                    }`}
                  >
                    {isLockedMode ? <Lock size={12} /> : <Unlock size={12} />}
                    <span>{isLockedMode ? 'মোড: Locked' : 'মোড: Editing'}</span>
                  </button>

                  <button
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      onLogout?.();
                    }}
                    className="flex-1 py-2 px-3 rounded-lg text-xs font-black bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white border border-red-500/40 flex items-center justify-center gap-1.5 transition-all"
                  >
                    <LogOut size={12} />
                    <span>লগআউট</span>
                  </button>
                </div>
              </>
            ) : (
              <button
                onClick={handleAdminLoginClick}
                className="w-full py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-black rounded-xl shadow-md flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer select-none"
              >
                <ShieldCheck size={14} />
                <span>এডমিন লগইন</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Saved Links Modal */}
      <SavedLinksModal 
        isOpen={showLinksModal} 
        onClose={() => setShowLinksModal(false)} 
      />
    </nav>
  );
};

export default Navbar;