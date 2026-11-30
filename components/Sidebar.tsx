import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { LayoutDashboard, FilePlus2, ListFilter, PieChart, Home, ChevronLeft, Sparkles, Lock, Unlock, CheckCircle2, Download, Upload, ShieldCheck, LogOut, X, KeyRound, Fingerprint, AlertCircle, Library, Link as LinkIcon, Plus, ChevronDown, Trash2, Globe, Mail, ClipboardList, BarChart3, Settings, ArrowRight, Chrome, Landmark, Eye, EyeOff } from 'lucide-react';
import { toBengaliDigits } from '../utils/numberUtils';
import { signInWithGoogle } from '../lib/supabase';
import { ModuleVisibility } from '../types';
import { SavedLinksModal, getSavedLinksFromStorage, SavedLink } from './SavedLinksModal';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string, subModule?: any, reportType?: string, searchTerm?: string) => void;
  onToggleVisibility?: () => void;
  onDemoLoad?: () => void;
  isLockedMode: boolean;
  setIsLockedMode: (val: boolean) => void;
  isLayoutEditable?: boolean;
  onExportSystem?: () => void;
  onImportSystem?: (file: File) => void;
  isAdmin: boolean;
  setIsAdmin: (status: boolean) => void;
  onLogout?: () => void;
  pendingCount?: number;
  entryModule?: 'settlement' | 'correspondence' | null;
  registerSubModule?: 'settlement' | 'correspondence' | null;
  reportType?: string | null;
  highlightSearch?: string | null;
  onOpenChangePassword?: () => void;
  moduleVisibility?: ModuleVisibility;
  showPendingOnly?: boolean;
  userEmail?: string | null;
  isSidebarOpen?: boolean;
  showAdminLogin?: boolean;
  setShowAdminLogin?: (val: boolean) => void;
}

const Sidebar: React.FC<SidebarProps> = ({ 
  activeTab, 
  setActiveTab, 
  onToggleVisibility, 
  onDemoLoad,
  isLockedMode,
  setIsLockedMode,
  isLayoutEditable = false,
  onExportSystem,
  onImportSystem,
  isAdmin,
  setIsAdmin,
  onLogout,
  onOpenChangePassword,
  pendingCount = 0,
  entryModule,
  registerSubModule,
  reportType,
  highlightSearch,
  showPendingOnly = false,
  moduleVisibility = {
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
    links: true,
    audit_register: false,
  },
  userEmail = null,
  isSidebarOpen = true,
  showAdminLogin = false,
  setShowAdminLogin
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const showAdminModal = showAdminLogin;
  const setShowAdminModal = setShowAdminLogin || (() => {});
  
  const clickCount = useRef(0);
  const lastClickTime = useRef(0);

  // Check if current user is unauthorized using email or local storage flags
  const isUserUnauthorized = false;

  const [showAdminLoginButton, setShowAdminLoginButton] = useState(false);

  // --- Sub-menu States ---
  const [isEntryExpanded, setIsEntryExpanded] = useState(false);
  const [isRegisterExpanded, setIsRegisterExpanded] = useState(false);
  const [isReturnExpanded, setIsReturnExpanded] = useState(false);
  const [isMonthlyExpanded, setIsMonthlyExpanded] = useState(false);
  const [isMonthlyCorrExpanded, setIsMonthlyCorrExpanded] = useState(false);
  const [isDhakaExpanded, setIsDhakaExpanded] = useState(false);
  const [isSettlementExpanded, setIsSettlementExpanded] = useState(false);
  const [isOnlineExpanded, setIsOnlineExpanded] = useState(false);
  const [isQuarterlyExpanded, setIsQuarterlyExpanded] = useState(false);
  const [isHalfYearlyExpanded, setIsHalfYearlyExpanded] = useState(false);
  const [isYearlyExpanded, setIsYearlyExpanded] = useState(false);
  const [isDetailedExpanded, setIsDetailedExpanded] = useState(false);
  const [isSetupExpanded, setIsSetupExpanded] = useState(false);
  const [isLinksExpanded, setIsLinksExpanded] = useState(false);
  const [savedLinks, setSavedLinks] = useState<SavedLink[]>([]);
  const [showLinksModal, setShowLinksModal] = useState(false);

  useEffect(() => {
    if (isLinksExpanded || showLinksModal) {
      setSavedLinks(getSavedLinksFromStorage());
    }
  }, [isLinksExpanded, showLinksModal]);
  
  // Auto-expand based on activeTab
  useEffect(() => {
    if (activeTab === 'entry') setIsEntryExpanded(true);
    if (activeTab === 'register') setIsRegisterExpanded(true);
    if (activeTab === 'return') {
      setIsReturnExpanded(true);
      if (!reportType || reportType.startsWith('মাসিক রিটার্ন:')) {
        setIsMonthlyExpanded(true);
      }
    }
    if (reportType?.startsWith('ত্রৈমাসিক রিটার্ন - বিস্তারিত -')) {
      setIsDetailedExpanded(true);
      setIsQuarterlyExpanded(true);
    }
    if (reportType?.includes('ষাণ্মাসিক')) {
      setIsHalfYearlyExpanded(true);
    }
    if (reportType?.includes('বাৎসরিক') || reportType?.includes('বার্ষিক')) {
      setIsYearlyExpanded(true);
    }
    if (reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ঢাকায় প্রেরণ।' || reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ঢাকায় প্রেরণ-২') {
      setIsMonthlyExpanded(true);
      setIsMonthlyCorrExpanded(true);
      setIsDhakaExpanded(true);
    }
    if (reportType?.includes('প্রাপ্ত বিএসআর') || reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: প্রাপ্ত পত্র' || reportType?.startsWith('চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: প্রাপ্ত')) {
      setIsMonthlyExpanded(true);
      setIsMonthlyCorrExpanded(true);
    }
  }, [activeTab, reportType]);

  // Disable admin portal access completely if user is logged in with another account or is unauthorized
  useEffect(() => {
    if (isUserUnauthorized) {
      setShowAdminLoginButton(false);
      localStorage.removeItem('show_admin_login_portal');
    }
  }, [userEmail, isUserUnauthorized]);

  const handleLogoClick = () => {
    setActiveTab('landing');

    const now = Date.now();
    if (now - lastClickTime.current < 1500) {
      clickCount.current += 1;
    } else {
      clickCount.current = 1;
    }
    lastClickTime.current = now;

    console.log("Consecutive sidebar logo clicks:", clickCount.current);

    if (clickCount.current >= 20) {
      clickCount.current = 0;
      setShowAdminModal(true);
    }
  };

  const handleLogout = () => {
    setShowAdminLoginButton(false);
    localStorage.removeItem('show_admin_login_portal');
    localStorage.removeItem('ledger_login_timestamp');
    if (onLogout) {
      onLogout();
    } else {
      if (window.confirm("আপনি কি এডমিন একাউন্ট থেকে লগআউট করতে চান?")) {
        setIsAdmin(false);
        localStorage.removeItem('ledger_admin_access_v1');
      }
    }
  };

  const menuItems = [
    { id: 'entry', label: 'নতুন এন্ট্রি', icon: FilePlus2, badgeId: 'side-nav-entry', isDropdown: true },
    { id: 'register', label: 'রেজিস্টার', icon: ListFilter, badgeId: 'side-nav-register', isDropdown: true },
    { id: 'return', label: 'রিটার্ণ ও সারাংশ', icon: PieChart, badgeId: 'side-nav-return', isDropdown: true },
    { id: 'links', label: 'লিংকসমূহ', icon: LinkIcon, badgeId: 'side-nav-links', isDropdown: true },
  ];

  const IDBadge = ({ id }: { id: string }) => {
    const [copied, setCopied] = useState(false);
    if (!isLayoutEditable) return null;
    const handleCopy = (e: React.MouseEvent) => {
      e.preventDefault(); e.stopPropagation();
      navigator.clipboard.writeText(id);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    };
    return (
      <div onClick={handleCopy} className="absolute top-0 left-0 -translate-y-full z-[9995] pointer-events-auto no-print">
        <span className={`flex items-center gap-1.5 px-2 py-1 rounded-md font-black text-[9px] bg-black text-white border border-white/30 shadow-2xl transition-all duration-300 hover:scale-150 hover:bg-blue-600 hover:z-[99999] active:scale-95 cursor-copy origin-bottom-left ${copied ? 'bg-emerald-600 border-emerald-400 ring-4 ring-emerald-500/30 !scale-125' : ''}`}>
          {copied ? <><CheckCircle2 size={10} /> COPIED</> : `#${id}`}
        </span>
      </div>
    );
  };

  // Helper for active styling
  const getSubItemCls = (isActive: boolean) => 
    `w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-[9px] font-black transition-all group cursor-pointer ${isActive ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'}`;

  const getSubIconCls = (isActive: boolean, hoverColor: string = 'emerald') => 
    `${isActive ? 'text-white' : `text-slate-400 group-hover:text-${hoverColor}-400`} transition-transform group-hover:scale-110`;

  return (
    <>
      <div id="sidebar-container" data-sidebar="true" className="w-[126px] bg-slate-900 h-full text-slate-300 flex flex-col border-r border-slate-800 shadow-2xl overflow-hidden relative z-[5000]">
          <IDBadge id="sidebar-container" />
          <div id="sidebar-header" className="px-1.5 flex items-center justify-between relative bg-slate-900/45 h-[45px] shrink-0">
            <IDBadge id="sidebar-header" />
            {(isAdmin || moduleVisibility?.audit_register === true) ? (
              <div id="sidebar-logo" onClick={handleLogoClick} className="flex items-center gap-1 min-w-0 relative cursor-pointer select-none active:scale-95 transition-all duration-300 group">
                <IDBadge id="sidebar-logo" />
                <div className="relative flex items-center justify-center w-5 h-5 bg-gradient-to-br from-indigo-700 via-blue-800 to-emerald-800 text-white rounded-md shadow-xs shrink-0 group-hover:scale-105 group-hover:shadow-[0_0_12px_rgba(245,158,11,0.6)] transition-all duration-300">
                  <Landmark size={11} className="stroke-[2.5] text-white" />
                </div>
                <span className="font-black text-slate-200 tracking-tight text-[9.5px] whitespace-nowrap leading-none group-hover:text-white transition-colors">অডিট রেজিস্টার</span>
              </div>
            ) : moduleVisibility?.archive !== false ? (
              <button
                id="side-nav-archive"
                onClick={() => {
                  setActiveTab('archive');
                  window.dispatchEvent(new CustomEvent('reset-archive-view'));
                  const now = Date.now();
                  if (now - lastClickTime.current < 1500) {
                    clickCount.current += 1;
                  } else {
                    clickCount.current = 1;
                  }
                  lastClickTime.current = now;
                  if (clickCount.current >= 20) {
                    clickCount.current = 0;
                    setShowAdminModal(true);
                  }
                }}
                className={`flex items-center min-w-0 flex-1 mr-1 px-1 py-1 rounded-lg font-black transition-all relative cursor-pointer select-none active:scale-95 ${
                  activeTab === 'archive'
                    ? 'text-emerald-400 hover:text-emerald-300'
                    : 'text-emerald-400 hover:text-emerald-300 hover:bg-slate-800/80'
                }`}
              >
                <IDBadge id="side-nav-archive" />
                <span className="font-black tracking-tight text-[9.5px] whitespace-nowrap leading-none">অডিট ক্রাইটেরিয়া</span>
              </button>
            ) : (
              <div className="min-w-0 flex-1" />
            )}
            <button onClick={onToggleVisibility} className="group/toggle w-5.5 h-5.5 flex items-center justify-center bg-slate-800/30 hover:bg-slate-700/50 border border-slate-800 hover:border-slate-700/60 rounded-md transition-all duration-300 text-slate-400 hover:text-amber-400 relative cursor-pointer active:scale-90 hover:shadow-[0_0_8px_rgba(245,158,11,0.25)]">
              <IDBadge id="btn-sidebar-toggle" />
              <div className="flex items-center gap-[1px] transition-transform duration-300 group-hover/toggle:-translate-x-0.5">
                <div className="w-[1px] h-[7px] bg-current opacity-70 shrink-0" />
                <div className="w-[1px] h-[7px] bg-current opacity-70 shrink-0" />
                <ChevronLeft size={8} className="stroke-[2.5] -ml-[1px] shrink-0" />
              </div>
            </button>
          </div>
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
          <nav id="sidebar-nav" className="py-1 px-1.5 space-y-0.5 relative">
            <IDBadge id="sidebar-nav" />
            {menuItems.map((item) => {
              const isVisible = isAdmin || ((moduleVisibility as any)[item.id] !== false && !(item as any).adminOnly);
              if (!isVisible) return null;
              if ((item as any).adminOnly && !isAdmin) return null;

              return (
                <div 
                  key={item.id}
                  className="relative"
                >
                  <button 
                    id={item.badgeId} 
                    onClick={() => {
                      if (item.id === 'entry') {
                        setIsEntryExpanded(!isEntryExpanded);
                      } else if (item.id === 'register') {
                        setIsRegisterExpanded(!isRegisterExpanded);
                      } else if (item.id === 'return') {
                        setIsReturnExpanded(!isReturnExpanded);
                      } else if (item.id === 'links') {
                        setIsLinksExpanded(!isLinksExpanded);
                        setSavedLinks(getSavedLinksFromStorage());
                      } else if (item.id === 'change_pass') {
                        if (onOpenChangePassword) onOpenChangePassword();
                      } else {
                        setActiveTab(item.id);
                        if (item.id === 'archive') {
                          window.dispatchEvent(new CustomEvent('reset-archive-view'));
                        }
                      }
                    }} 
                    className={`w-full flex items-center justify-between px-1.5 py-1 rounded-lg font-bold transition-all relative group cursor-pointer ${activeTab === item.id ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/20' : 'hover:bg-slate-800 text-slate-400 hover:text-slate-100'}`}
                  >
                    <IDBadge id={item.badgeId} />
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px]">{item.label}</span>
                      {/* Notification badge removed for archive as requested */}
                    </div>
                    {item.isDropdown && (
                      <ChevronDown size={10} className={`transition-transform duration-300 ${
                        (item.id === 'entry' && isEntryExpanded) || 
                        (item.id === 'register' && isRegisterExpanded) || 
                        (item.id === 'return' && isReturnExpanded) ||
                        (item.id === 'links' && isLinksExpanded) ? 'rotate-180' : ''
                      }`} />
                    )}
                  </button>

                  {/* Nested Sub-menu for Entry */}
                  <AnimatePresence>
                    {item.id === 'entry' && isEntryExpanded && (
                      <motion.div 
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.3, ease: "easeInOut" }}
                        className="pl-1.5 py-1 space-y-1 overflow-hidden"
                      >
                        <button 
                          onClick={() => setActiveTab('entry', 'correspondence')}
                          className={getSubItemCls(activeTab === 'entry' && entryModule === 'correspondence')}
                        >
                          <span>চিঠিপত্র এন্ট্রি</span>
                        </button>
                        <button 
                          onClick={() => setActiveTab('entry', 'settlement')}
                          className={getSubItemCls(activeTab === 'entry' && entryModule === 'settlement')}
                        >
                          <span>মীমাংসা এন্ট্রি</span>
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Nested Sub-menu for Register */}
                  <AnimatePresence>
                    {item.id === 'register' && isRegisterExpanded && (
                      <motion.div 
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.3, ease: "easeInOut" }}
                        className="pl-1.5 py-1 space-y-1 overflow-hidden"
                      >
                        <button 
                          onClick={() => setActiveTab('register', 'correspondence')}
                          className={getSubItemCls(activeTab === 'register' && registerSubModule === 'correspondence')}
                        >
                          <span>চিঠিপত্র রেজি:</span>
                        </button>
                        <button 
                          onClick={() => setActiveTab('register', 'settlement')}
                          className={getSubItemCls(activeTab === 'register' && registerSubModule === 'settlement')}
                        >
                          <span>মীমাংসিত রেজি:</span>
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Nested Sub-menu for Return & Summary */}
                  <AnimatePresence>
                    {item.id === 'return' && isReturnExpanded && (
                      <motion.div 
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.3, ease: "easeInOut" }}
                        className="pl-1.5 py-1 space-y-1 overflow-hidden"
                      >
                        {/* ১. মাসিক (Toggle) */}
                        <button 
                          onClick={() => setIsMonthlyExpanded(!isMonthlyExpanded)}
                          className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[9px] font-black transition-all cursor-pointer ${isMonthlyExpanded ? 'bg-slate-800 text-blue-400' : 'text-slate-400 hover:bg-slate-800 hover:text-white'}`}
                        >
                          <div className="flex items-center gap-2">
                            <span>মাসিক</span>
                          </div>
                          <ChevronDown size={6} className={`transition-transform duration-300 ${isMonthlyExpanded ? 'rotate-180' : ''}`} />
                        </button>

                        {/* Monthly Sub-items */}
                        <AnimatePresence>
                          {isMonthlyExpanded && (
                            <motion.div 
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2, ease: "easeInOut" }}
                              className="pl-1.5 py-1 space-y-1 overflow-hidden"
                            >
                              {/* ১. চিঠিপত্র (Toggle) */}
                              <button 
                                onClick={() => setIsMonthlyCorrExpanded(!isMonthlyCorrExpanded)}
                                className={`w-full flex items-center justify-between px-2 py-1.5 rounded-md text-[9px] font-black transition-all cursor-pointer ${isMonthlyCorrExpanded ? 'text-emerald-400' : 'text-slate-500 hover:text-emerald-300'}`}
                              >
                                <div className="flex items-center gap-1.5">
                                  <span>চিঠিপত্র</span>
                                </div>
                                <ChevronDown size={6} className={`transition-transform duration-300 ${isMonthlyCorrExpanded ? 'rotate-180' : ''}`} />
                              </button>

                              {/* Corr Sub-items */}
                              <AnimatePresence>
                                {isMonthlyCorrExpanded && (
                                  <motion.div 
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: 'auto', opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    transition={{ duration: 0.2, ease: "easeInOut" }}
                                    className="pl-1 py-1 space-y-1 overflow-hidden"
                                  >
                                    {/* ১. ঢাকা (Toggle) */}
                                    <button 
                                      onClick={() => setIsDhakaExpanded(!isDhakaExpanded)}
                                      className={`w-full flex items-center justify-between px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${isDhakaExpanded ? 'text-emerald-400' : 'text-slate-500 hover:text-emerald-300'}`}
                                    >
                                      <div className="flex items-center gap-1">
                                        <span>ঢাকা</span>
                                      </div>
                                      <ChevronDown size={6} className={`transition-transform duration-300 shrink-0 ${isDhakaExpanded ? 'rotate-180' : ''}`} />
                                    </button>

                                    <AnimatePresence>
                                      {isDhakaExpanded && (
                                        <motion.div 
                                          initial={{ height: 0, opacity: 0 }}
                                          animate={{ height: 'auto', opacity: 1 }}
                                          exit={{ height: 0, opacity: 0 }}
                                          transition={{ duration: 0.2, ease: "easeInOut" }}
                                          className="pl-1.5 py-1 space-y-1 overflow-hidden"
                                        >
                                          <button 
                                            onClick={() => setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ঢাকায় প্রেরণ।')}
                                            className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ঢাকায় প্রেরণ।' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                                          >
                                            ঢাকা রিটার্ণ
                                          </button>
                                          <button 
                                            onClick={() => setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ঢাকায় প্রেরণ-২')}
                                            className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ঢাকায় প্রেরণ-২' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                                          >
                                            ঢাকা রিটার্ণ - ২
                                          </button>
                                        </motion.div>
                                      )}
                                    </AnimatePresence>

                                    {/* ২. ডিডি স্যার ফরমেট */}
                                    <button 
                                      onClick={() => setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ডিডি স্যারের জন্য।')}
                                      className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: ডিডি স্যারের জন্য।' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                                    >
                                      ডিডি স্যার রিটার্ণ
                                    </button>

                                    {/* ৩. নিষ্পত্তি (Toggle) */}
                                    <button 
                                      onClick={() => setIsSettlementExpanded(!isSettlementExpanded)}
                                      className={`w-full flex items-center justify-between px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${isSettlementExpanded ? 'text-emerald-400' : 'text-slate-500 hover:text-emerald-300'}`}
                                    >
                                      <div className="flex items-center gap-1">
                                        <span>নিষ্পত্তি</span>
                                      </div>
                                      <ChevronDown size={6} className={`transition-transform duration-300 shrink-0 ${isSettlementExpanded ? 'rotate-180' : ''}`} />
                                    </button>

                                    <AnimatePresence>
                                      {isSettlementExpanded && (
                                        <motion.div 
                                          initial={{ height: 0, opacity: 0 }}
                                          animate={{ height: 'auto', opacity: 1 }}
                                          exit={{ height: 0, opacity: 0 }}
                                          transition={{ duration: 0.2, ease: "easeInOut" }}
                                          className="pl-1.5 py-1 space-y-1 overflow-hidden"
                                        >
                                          <button 
                                            onClick={() => setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: নিষ্পত্তি - বিএসআর')}
                                            className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: নিষ্পত্তি - বিএসআর' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                                          >
                                            বিএসআর
                                          </button>
                                          <button 
                                            onClick={() => setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: নিষ্পত্তি - দ্বিপক্ষীয়')}
                                            className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: নিষ্পত্তি - দ্বিপক্ষীয়' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                                          >
                                            দ্বিপক্ষীয়
                                          </button>
                                        </motion.div>
                                      )}
                                    </AnimatePresence>

                                    {/* ৪. অনলাইন প্রাপ্তি (Toggle) */}
                                    <button 
                                      onClick={() => setIsOnlineExpanded(!isOnlineExpanded)}
                                      className={`w-full flex items-center justify-between px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${isOnlineExpanded ? 'text-emerald-400' : 'text-slate-500 hover:text-emerald-300'}`}
                                    >
                                      <div className="flex items-center gap-1">
                                        <span>অনলাইন প্রাপ্তি</span>
                                      </div>
                                      <ChevronDown size={6} className={`transition-transform duration-300 shrink-0 ${isOnlineExpanded ? 'rotate-180' : ''}`} />
                                    </button>

                                    <AnimatePresence>
                                      {isOnlineExpanded && (
                                        <motion.div 
                                          initial={{ height: 0, opacity: 0 }}
                                          animate={{ height: 'auto', opacity: 1 }}
                                          exit={{ height: 0, opacity: 0 }}
                                          transition={{ duration: 0.2, ease: "easeInOut" }}
                                          className="pl-1.5 py-1 space-y-1 overflow-hidden"
                                        >
                                          <button 
                                            onClick={() => setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: অনলাইন প্রাপ্তি - বিএসআর')}
                                            className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: অনলাইন প্রাপ্তি - বিএসআর' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                                          >
                                            বিএসআর
                                          </button>
                                          <button 
                                            onClick={() => setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: অনলাইন প্রাপ্তি - দ্বিপক্ষীয়')}
                                            className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: অনলাইন প্রাপ্তি - দ্বিপক্ষীয়' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                                          >
                                            দ্বিপক্ষীয়
                                          </button>
                                        </motion.div>
                                      )}
                                    </AnimatePresence>

                                    {/* ৫. প্রাপ্ত পত্র */}
                                    <button 
                                      onClick={() => setActiveTab('return', null, 'চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: প্রাপ্ত পত্র')}
                                      className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType?.startsWith('চিঠিপত্র সংক্রান্ত মাসিক রিটার্ন: প্রাপ্ত') ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                                    >
                                      প্রাপ্ত পত্র
                                    </button>
                                  </motion.div>
                                )}
                              </AnimatePresence>

                              {/* ২. অনুচ্ছেদ */}
                              <button 
                                onClick={() => setActiveTab('return', null, 'মাসিক রিটার্ন: অনুচ্ছেদ নিষ্পত্তি সংক্রান্ত।')}
                                className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-md text-[9px] font-black transition-all cursor-pointer ${
                                  reportType === 'মাসিক রিটার্ন: অনুচ্ছেদ নিষ্পত্তি সংক্রান্ত।' || 
                                  reportType === 'মাসিক রিটার্ন: অনুচ্ছেদ নিষ্পত্তি সংক্রান্ত - মাসিক প্রতিবেদন' ||
                                  (activeTab === 'return' && !reportType)
                                    ? 'bg-blue-600 text-white' 
                                    : 'text-slate-500 hover:text-blue-400'
                                }`}
                              >
                                <span>অনুচ্ছেদ</span>
                              </button>
                            </motion.div>
                          )}
                        </AnimatePresence>

                        {/* ২. ত্রৈমাসিক (Toggle) */}
                        <button 
                          onClick={() => setIsQuarterlyExpanded(!isQuarterlyExpanded)}
                          className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[9px] font-black transition-all cursor-pointer ${isQuarterlyExpanded ? 'bg-slate-800 text-amber-400' : 'text-slate-400 hover:bg-slate-800 hover:text-white'}`}
                        >
                          <div className="flex items-center gap-2">
                            <span>ত্রৈমাসিক</span>
                          </div>
                          <ChevronDown size={6} className={`transition-transform duration-300 ${isQuarterlyExpanded ? 'rotate-180' : ''}`} />
                        </button>

                        {/* Quarterly Sub-items */}
                        <AnimatePresence>
                          {isQuarterlyExpanded && (
                            <motion.div 
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2, ease: "easeInOut" }}
                              className="pl-1.5 py-1 space-y-1 overflow-hidden"
                            >
                              {/* ত্রৈমাসিক - ১ */}
                              <button 
                                onClick={() => setActiveTab('return', null, 'ত্রৈমাসিক রিটার্ন - ২')}
                                className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'ত্রৈমাসিক রিটার্ন - ২' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                              >
                                ত্রৈমাসিক - ১
                              </button>

                              {/* ত্রৈমাসিক - ২ */}
                              <button 
                                onClick={() => setActiveTab('return', null, 'ত্রৈমাসিক রিটার্ন - ১')}
                                className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'ত্রৈমাসিক রিটার্ন - ১' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                              >
                                ত্রৈমাসিক - ২
                              </button>

                              {/* ত্রৈমাসিক - ৩ */}
                              <button 
                                onClick={() => setActiveTab('return', null, 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ১')}
                                className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ১' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                              >
                                ত্রৈমাসিক - ৩
                              </button>

                              {/* ত্রৈমাসিক - ৪ */}
                              <button 
                                onClick={() => setActiveTab('return', null, 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ২')}
                                className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ২' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                              >
                                ত্রৈমাসিক - ৪
                              </button>

                              {/* ত্রৈমাসিক - ৫ */}
                              <button 
                                onClick={() => setActiveTab('return', null, 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ৩')}
                                className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ৩' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                              >
                                ত্রৈমাসিক - ৫
                              </button>

                              {/* ত্রৈমাসিক - ৬ */}
                              <button 
                                onClick={() => setActiveTab('return', null, 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ৪')}
                                className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'ত্রৈমাসিক রিটার্ন - বিস্তারিত - ৪' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                              >
                                ত্রৈমাসিক - ৬
                              </button>
                            </motion.div>
                          )}
                        </AnimatePresence>

                        {/* ৩. ষাণ্মাসিক (Toggle) */}
                        <button 
                          onClick={() => setIsHalfYearlyExpanded(!isHalfYearlyExpanded)}
                          className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[9px] font-black transition-all cursor-pointer ${isHalfYearlyExpanded ? 'bg-slate-800 text-cyan-400' : 'text-slate-400 hover:bg-slate-800 hover:text-white'}`}
                        >
                          <div className="flex items-center gap-2">
                            <span>ষাণ্মাসিক</span>
                          </div>
                          <ChevronDown size={6} className={`transition-transform duration-300 ${isHalfYearlyExpanded ? 'rotate-180' : ''}`} />
                        </button>

                        {/* Half-Yearly Sub-items */}
                        <AnimatePresence>
                          {isHalfYearlyExpanded && (
                            <motion.div 
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2, ease: "easeInOut" }}
                              className="pl-1.5 py-1 space-y-1 overflow-hidden"
                            >
                              {/* ষাণ্মাসিক - ১ */}
                              <button 
                                onClick={() => setActiveTab('return', null, 'ষাণ্মাসিক - ১')}
                                className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'ষাণ্মাসিক - ১' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                              >
                                ষাণ্মাসিক - ১
                              </button>
                            </motion.div>
                          )}
                        </AnimatePresence>

                        {/* ৪. বাৎসরিক (Toggle) */}
                        <button 
                          onClick={() => setIsYearlyExpanded(!isYearlyExpanded)}
                          className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[9px] font-black transition-all cursor-pointer ${isYearlyExpanded ? 'bg-slate-800 text-purple-400' : 'text-slate-400 hover:bg-slate-800 hover:text-white'}`}
                        >
                          <div className="flex items-center gap-2">
                            <span>বাৎসরিক</span>
                          </div>
                          <ChevronDown size={6} className={`transition-transform duration-300 ${isYearlyExpanded ? 'rotate-180' : ''}`} />
                        </button>

                        {/* Yearly Sub-items (৩টি টেবিল) */}
                        <AnimatePresence>
                          {isYearlyExpanded && (
                            <motion.div 
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2, ease: "easeInOut" }}
                              className="pl-1.5 py-1 space-y-1 overflow-hidden"
                            >
                              {/* বাৎসরিক - ১ */}
                              <button 
                                onClick={() => setActiveTab('return', null, 'বাৎসরিক রিটার্ন - ১')}
                                className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'বাৎসরিক রিটার্ন - ১' || reportType === 'বাৎসরিক রিটার্ণ: অনুচ্ছেদ নিষ্পত্তি সংক্রান্ত।' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                              >
                                বাৎসরিক - ১
                              </button>

                              {/* বাৎসরিক - ২ */}
                              <button 
                                onClick={() => setActiveTab('return', null, 'বাৎসরিক রিটার্ন - ২')}
                                className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'বাৎসরিক রিটার্ন - ২' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                              >
                                বাৎসরিক - ২
                              </button>

                              {/* বাৎসরিক - ৩ */}
                              <button 
                                onClick={() => setActiveTab('return', null, 'বাৎসরিক রিটার্ন - ৩')}
                                className={`w-full text-left px-1.5 py-1 text-[9px] font-black transition-all border-l ml-0.5 rounded-r-md cursor-pointer whitespace-nowrap ${reportType === 'বাৎসরিক রিটার্ন - ৩' ? 'bg-blue-600 text-white border-blue-400' : 'text-slate-500 hover:text-white border-slate-700'}`}
                              >
                                বাৎসরিক - ৩
                              </button>
                            </motion.div>
                          )}
                        </AnimatePresence>

                        {/* ৫. চাহিদা মোতাবেক */}
                        <button 
                          onClick={() => setActiveTab('return', null, 'চাহিদা মোতাবেক প্রাপ্তি রিপোর্ট')}
                          className={getSubItemCls(reportType === 'চাহিদা মোতাবেক প্রাপ্তি রিপোর্ট')}
                        >
                          <span>চাহিদা মোতাবেক</span>
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Nested Sub-menu for Saved Links */}
                  <AnimatePresence>
                    {item.id === 'links' && isLinksExpanded && (
                      <motion.div 
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.3, ease: "easeInOut" }}
                        className="pl-2 py-1 space-y-1 overflow-hidden"
                      >
                        {savedLinks.length === 0 ? (
                          <div className="text-[9px] text-slate-500 px-2 py-1 italic">
                            কোনো সেভ করা লিংক নেই
                          </div>
                        ) : (
                          savedLinks.map((link) => (
                            <a
                              key={link.id}
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[9px] font-bold text-slate-300 hover:text-white hover:bg-slate-800 transition-all truncate group cursor-pointer"
                              title={link.url}
                            >
                              <span className="truncate">{link.title}</span>
                              <Globe size={10} className="text-slate-500 group-hover:text-blue-400 shrink-0 ml-1" />
                            </a>
                          ))
                        )}
                        <button
                          onClick={() => setShowLinksModal(true)}
                          className="w-full flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[9px] font-black text-sky-400 hover:bg-sky-500/10 transition-all cursor-pointer mt-0.5 border border-sky-500/20"
                        >
                          <Plus size={10} />
                          <span>যুক্ত / সেট করুন</span>
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </nav>
        </div>

        {/* Dashboard Section - Positioned at the bottom of the sidebar */}
        {isAdmin && (
          <div id="sidebar-footer-dashboard" className="p-1.5 mt-auto shrink-0 relative border-t border-slate-800/80 bg-slate-900/90">
            <IDBadge id="side-nav-dashboard" />
            <button 
              id="side-nav-dashboard" 
              onClick={() => setActiveTab('dashboard')} 
              className={`w-full flex items-center justify-center gap-1.5 px-1.5 py-1.5 rounded-lg font-bold transition-all relative group cursor-pointer ${activeTab === 'dashboard' ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/20' : 'hover:bg-slate-800 text-slate-400 hover:text-slate-100'}`}
            >
              <LayoutDashboard size={12} className="stroke-[2.5]" />
              <span className="text-[10px]">ড্যাশবোর্ড</span>
            </button>
          </div>
        )}

      </div>

      {/* Saved Links Modal */}
      <SavedLinksModal 
        isOpen={showLinksModal} 
        onClose={() => setShowLinksModal(false)} 
      />

    </>
  );
};

export default Sidebar;