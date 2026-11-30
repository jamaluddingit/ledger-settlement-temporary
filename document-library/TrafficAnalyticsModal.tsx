import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowLeft, Calendar, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronUp,
  Clock, Copy, Crown, Download, Eye, FileSpreadsheet, FileText, Lock, Monitor, RefreshCw,
  Search, ShieldAlert, Smartphone, Sparkles, Trash2, UserCheck, UserPlus, Users, X
} from 'lucide-react';
import { toBengaliDigits } from '../utils/numberUtils';
import { UserSubscriptionRecord } from './subscriptionManager';
import {
  classifyTrafficUser,
  deleteTrafficRecordsByIds,
  fetchAllTrafficRecords,
  markAdminTrafficSeenNow,
  TrafficUserRecord,
  TrafficUserStatus
} from './trafficTracker';

interface TrafficAnalyticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  whitelistedEmails: string[];
  userSubscriptions: UserSubscriptionRecord[];
  adminEmail?: string;
  onQuickWhitelistEmail?: (email: string) => void;
  onNewFreeTrafficCountChange?: (count: number) => void;
}

type TrafficTab = 'all' | 'new_free' | 'paid_vip' | 'guests' | 'top_docs';
type TimeRange = 'today' | '7d' | '30d' | 'all';
type SortMode = 'last_seen' | 'visits' | 'downloads' | 'views';

const MONTHS_BN = [
  'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'
];

const formatBnDateTime = (ts?: number): string => {
  if (!ts || Number.isNaN(ts)) return 'অজানা';
  const d = new Date(ts);
  const day = toBengaliDigits(d.getDate().toString().padStart(2, '0'));
  const month = MONTHS_BN[d.getMonth()] || '';
  const year = toBengaliDigits(d.getFullYear().toString());
  let hours = d.getHours();
  const mins = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const timeStr = `${toBengaliDigits(hours.toString().padStart(2, '0'))}:${toBengaliDigits(mins)} ${ampm}`;
  return `${day} ${month}, ${year} • ${timeStr}`;
};

const formatRelativeBn = (ts: number): string => {
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'এইমাত্র';
  if (mins < 60) return `${toBengaliDigits(mins)} মি. আগে`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${toBengaliDigits(hrs)} ঘ. আগে`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'গতকাল';
  return `${toBengaliDigits(days)} দিন আগে`;
};

const isWithinRange = (ts: number, range: TimeRange): boolean => {
  if (range === 'all') return true;
  const now = new Date();
  if (range === 'today') {
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return ts >= startOfToday;
  }
  const days = range === '7d' ? 7 : 30;
  return ts >= Date.now() - days * 24 * 60 * 60 * 1000;
};

export const TrafficAnalyticsModal: React.FC<TrafficAnalyticsModalProps> = ({
  isOpen,
  onClose,
  whitelistedEmails,
  userSubscriptions,
  adminEmail,
  onQuickWhitelistEmail,
  onNewFreeTrafficCountChange
}) => {
  const [records, setRecords] = useState<TrafficUserRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<TrafficTab>('all');
  const [timeRange, setTimeRange] = useState<TimeRange>('all');
  const [sortMode, setSortMode] = useState<SortMode>('last_seen');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClearGuests, setConfirmClearGuests] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<number>(Date.now());
  const containerRef = useRef<HTMLDivElement>(null);
  const [previousSeenAt] = useState<number>(() => {
    const prev = (() => {
      try {
        return Number(localStorage.getItem('audit_admin_traffic_last_seen_at') || '0') || 0;
      } catch {
        return 0;
      }
    })();
    return prev;
  });

  const loadTraffic = async () => {
    setIsLoading(true);
    try {
      const data = await fetchAllTrafficRecords();
      setRecords(data);
      setLastRefreshedAt(Date.now());
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    void loadTraffic();
    markAdminTrafficSeenNow();
    onNewFreeTrafficCountChange?.(0);
    requestAnimationFrame(() => {
      const mainEl = containerRef.current?.closest('main');
      if (mainEl) mainEl.scrollTop = 0;
      window.scrollTo(0, 0);
    });
  }, [isOpen]);

  const enrichedRecords = useMemo(() => {
    return records.map(rec => {
      const status = classifyTrafficUser(rec, {
        whitelistedEmails,
        userSubscriptions,
        adminEmail
      });
      const isFreshUnseenFree =
        status === 'free' && previousSeenAt > 0 && rec.lastSeenAt > previousSeenAt;
      return {
        ...rec,
        status,
        isFreshUnseenFree
      };
    });
  }, [records, whitelistedEmails, userSubscriptions, adminEmail, previousSeenAt]);

  const rangeFilteredRecords = useMemo(() => {
    return enrichedRecords.filter(r => isWithinRange(r.lastSeenAt, timeRange));
  }, [enrichedRecords, timeRange]);

  const summary = useMemo(() => {
    const gmailUsers = rangeFilteredRecords.filter(r => r.kind === 'gmail');
    const guests = rangeFilteredRecords.filter(r => r.kind === 'guest');
    const newFreeUsers = gmailUsers.filter(r => r.status === 'free' || r.status === 'expired');
    const paidUsers = gmailUsers.filter(r => r.status === 'paid');
    const vipUsers = gmailUsers.filter(r => r.status === 'whitelisted');
    const paidOrVipUsers = [...paidUsers, ...vipUsers];
    const totalVisits = rangeFilteredRecords.reduce((sum, r) => sum + (r.visitCount || 0), 0);
    const totalViews = rangeFilteredRecords.reduce((sum, r) => sum + (r.viewCount || 0), 0);
    const totalDownloads = rangeFilteredRecords.reduce((sum, r) => sum + (r.downloadCount || 0), 0);
    const totalLockedAttempts = rangeFilteredRecords.reduce(
      (sum, r) => sum + (r.lockedAttemptCount || 0),
      0
    );
    const guestVisits = guests.reduce((sum, r) => sum + (r.visitCount || 0), 0);
    const activeTodayCount = enrichedRecords.filter(r => isWithinRange(r.lastSeenAt, 'today')).length;

    return {
      gmailCount: gmailUsers.length,
      guestCount: guests.length,
      guestVisits,
      newFreeCount: newFreeUsers.length,
      paidCount: paidUsers.length,
      vipCount: vipUsers.length,
      paidVipCount: paidOrVipUsers.length,
      totalVisits,
      totalViews,
      totalDownloads,
      totalLockedAttempts,
      activeTodayCount
    };
  }, [rangeFilteredRecords, enrichedRecords]);

  const tabFilteredRecords = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = rangeFilteredRecords.filter(r => {
      if (activeTab === 'new_free' && r.status !== 'free' && r.status !== 'expired') return false;
      if (activeTab === 'paid_vip' && r.status !== 'paid' && r.status !== 'whitelisted') {
        return false;
      }
      if (activeTab === 'guests' && r.kind !== 'guest') return false;

      if (!q) return true;
      const inIdentifier = r.identifier.toLowerCase().includes(q);
      const inDevice = `${r.deviceInfo} ${r.browserInfo}`.toLowerCase().includes(q);
      const inDownloaded = r.downloadedDocs.some(d => d.title.toLowerCase().includes(q));
      const inViewed = r.viewedDocs.some(d => d.title.toLowerCase().includes(q));
      const inLocked = r.lockedDocs.some(d => d.title.toLowerCase().includes(q));
      return inIdentifier || inDevice || inDownloaded || inViewed || inLocked;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortMode === 'visits') return b.visitCount - a.visitCount || b.lastSeenAt - a.lastSeenAt;
      if (sortMode === 'downloads') return b.downloadCount - a.downloadCount || b.lastSeenAt - a.lastSeenAt;
      if (sortMode === 'views') return b.viewCount - a.viewCount || b.lastSeenAt - a.lastSeenAt;
      return b.lastSeenAt - a.lastSeenAt;
    });
    return sorted;
  }, [rangeFilteredRecords, activeTab, searchTerm, sortMode]);

  const documentLeaderboard = useMemo(() => {
    interface DocAgg {
      docId: string;
      title: string;
      category: string;
      downloads: number;
      views: number;
      lockedAttempts: number;
      lastAt: number;
      downloaders: Array<{ identifier: string; status: TrafficUserStatus; count: number; lastAt: number }>;
    }
    const map = new Map<string, DocAgg>();
    const q = searchTerm.trim().toLowerCase();

    const ensureEntry = (docId: string, title: string, category: string): DocAgg => {
      let existing = map.get(docId);
      if (!existing) {
        existing = {
          docId,
          title,
          category,
          downloads: 0,
          views: 0,
          lockedAttempts: 0,
          lastAt: 0,
          downloaders: []
        };
        map.set(docId, existing);
      }
      return existing;
    };

    for (const rec of rangeFilteredRecords) {
      for (const d of rec.downloadedDocs) {
        const entry = ensureEntry(d.docId, d.title, d.category);
        entry.downloads += d.count || 1;
        entry.lastAt = Math.max(entry.lastAt, d.lastAt || 0);
        entry.downloaders.push({
          identifier: rec.identifier,
          status: rec.status,
          count: d.count || 1,
          lastAt: d.lastAt || 0
        });
      }
      for (const d of rec.viewedDocs) {
        const entry = ensureEntry(d.docId, d.title, d.category);
        entry.views += d.count || 1;
        entry.lastAt = Math.max(entry.lastAt, d.lastAt || 0);
      }
      for (const d of rec.lockedDocs) {
        const entry = ensureEntry(d.docId, d.title, d.category);
        entry.lockedAttempts += d.count || 1;
        entry.lastAt = Math.max(entry.lastAt, d.lastAt || 0);
      }
    }

    return Array.from(map.values())
      .filter(d => !q || d.title.toLowerCase().includes(q) || d.category.toLowerCase().includes(q) || d.downloaders.some(u => u.identifier.toLowerCase().includes(q)))
      .sort((a, b) => b.downloads - a.downloads || b.views - a.views || b.lockedAttempts - a.lockedAttempts);
  }, [rangeFilteredRecords, searchTerm]);

  if (!isOpen) return null;

  const getStatusBadge = (status: TrafficUserStatus, isFresh?: boolean) => {
    switch (status) {
      case 'admin':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 text-indigo-800 border border-indigo-200">
            <Crown size={10} /> অ্যাডমিন
          </span>
        );
      case 'whitelisted':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
            <UserCheck size={10} /> অনুমোদিত VIP
          </span>
        );
      case 'paid':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-800 border border-blue-200">
            <CheckCircle2 size={10} /> পেইড সাবস্ক্রাইবার
          </span>
        );
      case 'expired':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
            <Clock size={10} /> মেয়াদোত্তীর্ণ
          </span>
        );
      case 'guest':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-700 border border-slate-200">
            <Users size={10} /> অতিথি (লগইন ছাড়া)
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-200">
            <ShieldAlert size={10} /> নতুন / ফ্রি ট্রাফিক
            {isFresh && (
              <span className="ml-0.5 px-1.5 py-0.2 bg-rose-600 text-white rounded-full text-[8.5px]">
                নতুন
              </span>
            )}
          </span>
        );
    }
  };

  const handleCopyEmail = (text: string) => {
    try {
      navigator.clipboard.writeText(text);
      setCopiedId(text);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {}
  };

  const handleDeleteSingleRecord = async (id: string) => {
    setIsDeleting(true);
    try {
      const ok = await deleteTrafficRecordsByIds([id]);
      if (ok) {
        setRecords(prev => prev.filter(r => r.id !== id));
      }
      setConfirmDeleteId(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleClearGuestRecords = async () => {
    const guestIds = records.filter(r => r.kind === 'guest').map(r => r.id);
    if (guestIds.length === 0) {
      setConfirmClearGuests(false);
      return;
    }
    setIsDeleting(true);
    try {
      const ok = await deleteTrafficRecordsByIds(guestIds);
      if (ok) {
        setRecords(prev => prev.filter(r => r.kind !== 'guest'));
      }
      setConfirmClearGuests(false);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Identifier',
      'Type',
      'Status',
      'Visits',
      'Views',
      'Downloads',
      'LockedAttempts',
      'Device',
      'Browser',
      'FirstSeen',
      'LastSeen',
      'DownloadedDocuments'
    ];
    const rows = tabFilteredRecords.map(r => [
      `"${r.identifier.replace(/"/g, '""')}"`,
      r.kind,
      r.status,
      r.visitCount,
      r.viewCount,
      r.downloadCount,
      r.lockedAttemptCount,
      `"${r.deviceInfo}"`,
      `"${r.browserInfo}"`,
      `"${new Date(r.firstSeenAt).toISOString()}"`,
      `"${new Date(r.lastSeenAt).toISOString()}"`,
      `"${r.downloadedDocs.map(d => `${d.title} (${d.count})`).join(' | ').replace(/"/g, '""')}"`
    ]);
    const csv = '\uFEFF' + [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-traffic-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  return (
    <div ref={containerRef} className="w-full space-y-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl shadow-xl w-full border border-slate-200 overflow-hidden flex flex-col">
        {/* Header Banner */}
        <div className="px-6 md:px-8 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0 shadow-sm">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 flex items-center justify-center transition-all cursor-pointer shrink-0 active:scale-95 shadow-xs"
              title="অডিট ক্রাইটেরিয়া ভল্টে ফিরে যান"
              aria-label="ভল্টে ফিরে যান"
            >
              <ChevronLeft size={20} strokeWidth={2.5} />
            </button>
            <div className="w-11 h-11 rounded-2xl bg-cyan-400/20 border border-cyan-300/30 flex items-center justify-center text-cyan-300 shadow-inner shrink-0">
              <Activity size={22} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg sm:text-xl font-black tracking-wide text-white">
                  ট্রাফিক ও ব্যবহারকারী বিশ্লেষণ
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  সুপাবেজ রিয়েল-টাইম সিঙ্ক
                </span>
              </div>
              <p className="text-xs text-slate-300 font-medium mt-0.5">
                কে কতবার প্রবেশ করেছে, কোন ডকুমেন্ট দেখেছে/ডাউনলোড করেছে এবং নতুন ফ্রি ট্রাফিকের সম্পূর্ণ বিবরণ।
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={loadTraffic}
              disabled={isLoading}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center gap-1.5 text-xs font-bold transition-all cursor-pointer border border-white/15 disabled:opacity-60"
              title="তথ্য রিফ্রেশ করুন"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
              <span>রিফ্রেশ</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={tabFilteredRecords.length === 0}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 text-xs font-black transition-all cursor-pointer shadow-sm disabled:opacity-50"
              title="রিপোর্ট CSV ডাউনলোড করুন"
            >
              <FileSpreadsheet size={14} />
              <span>রিপোর্ট CSV</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white flex items-center gap-2 text-xs font-bold transition-all cursor-pointer border border-white/10"
              title="ভল্টে ফিরে যান"
            >
              <ArrowLeft size={14} />
              <span>ভল্টে ফিরুন</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 md:p-6 space-y-5 w-full">
          {/* Top KPI Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-1">
              <div className="flex items-center justify-between text-slate-500 text-[11px] font-bold">
                <span>মোট Gmail ইউজার</span>
                <Users size={15} className="text-blue-600" />
              </div>
              <div className="text-xl font-black text-slate-900">{toBengaliDigits(summary.gmailCount)} জন</div>
              <div className="text-[10.5px] font-bold text-slate-500">
                মোট প্রবেশ: {toBengaliDigits(summary.totalVisits)} বার
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('new_free')}
              className={`text-left rounded-2xl p-3.5 space-y-1 border transition-all cursor-pointer ${
                activeTab === 'new_free'
                  ? 'bg-rose-50 border-rose-400 ring-2 ring-rose-200'
                  : 'bg-rose-50/70 border-rose-200 hover:border-rose-300'
              }`}
            >
              <div className="flex items-center justify-between text-rose-700 text-[11px] font-black">
                <span>নতুন / ফ্রি ট্রাফিক</span>
                <ShieldAlert size={15} className="text-rose-600" />
              </div>
              <div className="text-xl font-black text-rose-800">{toBengaliDigits(summary.newFreeCount)} জন</div>
              <div className="text-[10px] font-bold text-rose-600">
                না পেইড, না অনুমোদিত
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('paid_vip')}
              className={`text-left rounded-2xl p-3.5 space-y-1 border transition-all cursor-pointer ${
                activeTab === 'paid_vip'
                  ? 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-200'
                  : 'bg-emerald-50/60 border-emerald-200 hover:border-emerald-300'
              }`}
            >
              <div className="flex items-center justify-between text-emerald-700 text-[11px] font-bold">
                <span>পেইড ও VIP অনুমোদিত</span>
                <UserCheck size={15} className="text-emerald-600" />
              </div>
              <div className="text-xl font-black text-emerald-800">{toBengaliDigits(summary.paidVipCount)} জন</div>
              <div className="text-[10.5px] font-bold text-emerald-700">
                বিকাশ পেইড: {toBengaliDigits(summary.paidCount)} • VIP: {toBengaliDigits(summary.vipCount)}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('guests')}
              className={`text-left rounded-2xl p-3.5 space-y-1 border transition-all cursor-pointer ${
                activeTab === 'guests'
                  ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-200'
                  : 'bg-slate-50 border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between text-slate-600 text-[11px] font-bold">
                <span>অতিথি (লগইন ছাড়া)</span>
                <UserPlus size={15} className="text-amber-600" />
              </div>
              <div className="text-xl font-black text-slate-900">{toBengaliDigits(summary.guestCount)} জন</div>
              <div className="text-[10.5px] font-bold text-slate-500">
                মোট অতিথি ভিজিট: {toBengaliDigits(summary.guestVisits)} বার
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('top_docs')}
              className={`text-left rounded-2xl p-3.5 space-y-1 border transition-all cursor-pointer ${
                activeTab === 'top_docs'
                  ? 'bg-blue-50 border-blue-400 ring-2 ring-blue-200'
                  : 'bg-blue-50/50 border-blue-200 hover:border-blue-300'
              }`}
            >
              <div className="flex items-center justify-between text-blue-700 text-[11px] font-bold">
                <span>মোট ডাউনলোড</span>
                <Download size={15} className="text-blue-600" />
              </div>
              <div className="text-xl font-black text-blue-900">{toBengaliDigits(summary.totalDownloads)} বার</div>
              <div className="text-[10.5px] font-bold text-blue-700">
                টপ ডকুমেন্ট দেখুন →
              </div>
            </button>

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-1">
              <div className="flex items-center justify-between text-slate-600 text-[11px] font-bold">
                <span>প্রিভিউ ও লকড ক্লিক</span>
                <Eye size={15} className="text-indigo-600" />
              </div>
              <div className="text-xl font-black text-slate-900">
                {toBengaliDigits(summary.totalViews)} <span className="text-xs font-bold text-slate-500">ভিউ</span>
              </div>
              <div className="text-[10.5px] font-bold text-amber-700">
                লকড আনলক চেষ্টা: {toBengaliDigits(summary.totalLockedAttempts)} বার
              </div>
            </div>
          </div>

          {/* Filter Tabs & Controls */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all' as TrafficTab, label: 'সকল ট্রাফিক', count: rangeFilteredRecords.length },
                  { id: 'new_free' as TrafficTab, label: 'নতুন / ফ্রি (না পেইড, না অনুমোদিত)', count: summary.newFreeCount },
                  { id: 'paid_vip' as TrafficTab, label: 'পেইড ও অনুমোদিত', count: summary.paidVipCount },
                  { id: 'guests' as TrafficTab, label: 'অতিথি (লগইন ছাড়া)', count: summary.guestCount },
                  { id: 'top_docs' as TrafficTab, label: 'ডাউনলোড ও জনপ্রিয় ডকুমেন্ট', count: documentLeaderboard.length }
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer ${
                      activeTab === tab.id
                        ? tab.id === 'new_free'
                          ? 'bg-rose-600 text-white shadow-sm'
                          : 'bg-slate-900 text-white shadow-sm'
                        : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                        activeTab === tab.id
                          ? 'bg-white/20 text-white'
                          : tab.id === 'new_free' && tab.count > 0
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {toBengaliDigits(tab.count)}
                    </span>
                  </button>
                ))}
              </div>

              {/* Time Range */}
              <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200">
                {[
                  { id: 'today' as TimeRange, label: 'আজ' },
                  { id: '7d' as TimeRange, label: '৭ দিন' },
                  { id: '30d' as TimeRange, label: '৩০ দিন' },
                  { id: 'all' as TimeRange, label: 'সব' }
                ].map(r => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setTimeRange(r.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                      timeRange === r.id
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              {/* Search */}
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  placeholder="জিমেইল আইডি, ডকুমেন্টের নাম বা ডিভাইস লিখুন..."
                  className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-blue-500"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeTab !== 'top_docs' && (
                  <select
                    value={sortMode}
                    onChange={e => setSortMode(e.target.value as SortMode)}
                    className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-blue-500 cursor-pointer"
                  >
                    <option value="last_seen">সর্বশেষ সক্রিয় অনুযায়ী</option>
                    <option value="visits">সর্বোচ্চ প্রবেশ সংখ্যা অনুযায়ী</option>
                    <option value="downloads">সর্বোচ্চ ডাউনলোড অনুযায়ী</option>
                    <option value="views">সর্বোচ্চ ডকুমেন্ট ভিউ অনুযায়ী</option>
                  </select>
                )}

                {summary.guestCount > 0 && (
                  <div className="relative">
                    {confirmClearGuests ? (
                      <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-300 rounded-xl px-2.5 py-1.5">
                        <span className="text-[11px] font-black text-rose-800">অতিথি লগ মুছবেন?</span>
                        <button
                          type="button"
                          onClick={handleClearGuestRecords}
                          disabled={isDeleting}
                          className="px-2 py-0.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10px] font-black cursor-pointer"
                        >
                          হ্যাঁ
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearGuests(false)}
                          className="px-2 py-0.5 bg-white border border-slate-200 text-slate-700 rounded-lg text-[10px] font-bold cursor-pointer"
                        >
                          না
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmClearGuests(true)}
                        className="px-3 py-2 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                        title="ডাটাবেজ হালকা রাখতে লগইন-ছাড়া অতিথি ভিজিট লগ পরিষ্কার করুন"
                      >
                        <Trash2 size={13} />
                        <span>অতিথি লগ পরিষ্কার</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Main Content Area */}
          {isLoading && records.length === 0 ? (
            <div className="py-16 text-center space-y-3 bg-slate-50 rounded-2xl border border-slate-200">
              <RefreshCw size={28} className="mx-auto text-blue-600 animate-spin" />
              <p className="text-xs font-black text-slate-600">Supabase থেকে ট্রাফিক ডাটা লোড হচ্ছে...</p>
            </div>
          ) : activeTab === 'top_docs' ? (
            /* Document Popularity & Downloader View */
            <div className="space-y-3">
              {documentLeaderboard.length === 0 ? (
                <div className="py-14 text-center bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200">
                  <FileText size={32} className="mx-auto text-slate-300 mb-2" />
                  <p className="text-sm font-black text-slate-700">এই সময়ের মধ্যে কোনো ডকুমেন্ট ভিউ বা ডাউনলোড রেকর্ড পাওয়া যায়নি।</p>
                </div>
              ) : (
                documentLeaderboard.map((doc, idx) => (
                  <div
                    key={doc.docId}
                    className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs hover:shadow-md transition-all space-y-2.5"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="w-7 h-7 rounded-xl bg-slate-900 text-white text-xs font-black flex items-center justify-center shrink-0">
                          {toBengaliDigits(idx + 1)}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                            <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-black">
                              {doc.category}
                            </span>
                            {doc.lastAt > 0 && (
                              <span className="text-[10.5px] text-slate-400 font-bold">
                                সর্বশেষ: {formatRelativeBn(doc.lastAt)}
                              </span>
                            )}
                          </div>
                          <h4 className="text-xs sm:text-sm font-black text-slate-900 leading-snug">
                            {doc.title}
                          </h4>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-black flex items-center gap-1">
                          <Download size={12} /> ডাউনলোড: {toBengaliDigits(doc.downloads)} বার
                        </span>
                        <span className="px-2.5 py-1 rounded-xl bg-blue-50 text-blue-800 border border-blue-200 text-[11px] font-black flex items-center gap-1">
                          <Eye size={12} /> ভিউ: {toBengaliDigits(doc.views)} বার
                        </span>
                        {doc.lockedAttempts > 0 && (
                          <span className="px-2.5 py-1 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-black flex items-center gap-1">
                            <Lock size={12} /> লকড চেষ্টা: {toBengaliDigits(doc.lockedAttempts)} বার
                          </span>
                        )}
                      </div>
                    </div>

                    {doc.downloaders.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                        <span className="text-[10.5px] font-black text-slate-500 mr-1">যারা ডাউনলোড করেছেন:</span>
                        {doc.downloaders
                          .sort((a, b) => b.lastAt - a.lastAt)
                          .map((u, uIdx) => (
                            <span
                              key={`${u.identifier}_${uIdx}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-800 border border-slate-200 text-[10.5px] font-bold"
                              title={formatBnDateTime(u.lastAt)}
                            >
                              <span>{u.identifier}</span>
                              <span className="text-blue-700 font-black">({toBengaliDigits(u.count)})</span>
                            </span>
                          ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          ) : tabFilteredRecords.length === 0 ? (
            <div className="py-14 text-center bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200 space-y-2">
              <Activity size={34} className="mx-auto text-slate-300" />
              <p className="text-sm font-black text-slate-700">এই ফিল্টারে কোনো ট্রাফিক রেকর্ড পাওয়া যায়নি।</p>
              <p className="text-xs text-slate-500 font-medium">
                নতুন কেউ অ্যাপে ঢুকলে বা ডকুমেন্ট ডাউনলোড করলেই এখানে রিয়েল-টাইম তথ্য চলে আসবে।
              </p>
            </div>
          ) : (
            /* User Traffic List */
            <div className="space-y-2.5">
              {tabFilteredRecords.map(rec => {
                const isExpanded = expandedRowId === rec.id;
                const isNewFree = rec.status === 'free';

                return (
                  <div
                    key={rec.id}
                    className={`bg-white border rounded-2xl p-4 shadow-xs transition-all ${
                      isNewFree
                        ? 'border-rose-200 hover:border-rose-300'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      {/* Left: User Identifier & Status */}
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs sm:text-sm font-black text-slate-900 break-all">
                            {rec.identifier}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyEmail(rec.identifier)}
                            className="p-1 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                            title="আইডি কপি করুন"
                          >
                            {copiedId === rec.identifier ? (
                              <Check size={13} className="text-emerald-600" />
                            ) : (
                              <Copy size={13} />
                            )}
                          </button>
                          {getStatusBadge(rec.status, rec.isFreshUnseenFree)}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-bold text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            {rec.deviceInfo.includes('Mobile') ? (
                              <Smartphone size={12} className="text-slate-400" />
                            ) : (
                              <Monitor size={12} className="text-slate-400" />
                            )}
                            {rec.deviceInfo} • {rec.browserInfo}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock size={12} className="text-slate-400" />
                            সর্বশেষ: <strong className="text-slate-700">{formatRelativeBn(rec.lastSeenAt)}</strong> ({formatBnDateTime(rec.lastSeenAt)})
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Calendar size={12} className="text-slate-400" />
                            প্রথম আগমন: {formatBnDateTime(rec.firstSeenAt)}
                          </span>
                        </div>
                      </div>

                      {/* Right: Counters & Quick Actions */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-800 text-[11px] font-black">
                          প্রবেশ: {toBengaliDigits(rec.visitCount)} বার
                        </span>
                        <span className="px-2.5 py-1 rounded-xl bg-blue-50 text-blue-800 border border-blue-200 text-[11px] font-black flex items-center gap-1">
                          <Eye size={12} /> {toBengaliDigits(rec.viewCount)}
                        </span>
                        <span className="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-black flex items-center gap-1">
                          <Download size={12} /> {toBengaliDigits(rec.downloadCount)}
                        </span>
                        {rec.lockedAttemptCount > 0 && (
                          <span
                            className="px-2.5 py-1 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-black flex items-center gap-1"
                            title="লকড ডকুমেন্ট খোলার চেষ্টা"
                          >
                            <Lock size={12} /> {toBengaliDigits(rec.lockedAttemptCount)}
                          </span>
                        )}

                        {rec.kind === 'gmail' && (rec.status === 'free' || rec.status === 'expired') && onQuickWhitelistEmail && (
                          <button
                            type="button"
                            onClick={() => onQuickWhitelistEmail(rec.identifier)}
                            className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer shadow-xs transition-all active:scale-95"
                            title="এই জিমেইলকে ১-ক্লিকে VIP অনুমোদন দিন"
                          >
                            <Sparkles size={11} /> VIP অনুমোদন
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setExpandedRowId(isExpanded ? null : rec.id)}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-blue-700 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <span>বিস্তারিত</span>
                          {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>

                        {confirmDeleteId === rec.id ? (
                          <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-xl px-2 py-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteSingleRecord(rec.id)}
                              disabled={isDeleting}
                              className="px-2 py-0.5 bg-rose-600 text-white rounded-lg text-[10px] font-black cursor-pointer"
                            >
                              মুছুন
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-0.5 text-slate-600 text-[10px] font-bold cursor-pointer"
                            >
                              না
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(rec.id)}
                            className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="এই রেকর্ডটি মুছুন"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Expanded Document Activity Details */}
                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-3 gap-3 animate-in fade-in duration-150">
                        <div className="bg-emerald-50/50 border border-emerald-200/70 rounded-xl p-3 space-y-2">
                          <div className="text-[11px] font-black text-emerald-900 flex items-center gap-1.5">
                            <Download size={13} className="text-emerald-600" />
                            ডাউনলোড করা ডকুমেন্ট ({toBengaliDigits(rec.downloadedDocs.length)}টি)
                          </div>
                          {rec.downloadedDocs.length === 0 ? (
                            <p className="text-[11px] text-slate-500 font-medium">এখনো কোনো ডকুমেন্ট ডাউনলোড করেনি।</p>
                          ) : (
                            <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                              {rec.downloadedDocs.map(doc => (
                                <li key={doc.docId} className="text-[11px] bg-white p-2 rounded-lg border border-emerald-100">
                                  <div className="font-bold text-slate-800 leading-snug">{doc.title}</div>
                                  <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1">
                                    <span>{doc.category} • {toBengaliDigits(doc.count)} বার</span>
                                    <span>{formatRelativeBn(doc.lastAt)}</span>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="bg-blue-50/50 border border-blue-200/70 rounded-xl p-3 space-y-2">
                          <div className="text-[11px] font-black text-blue-900 flex items-center gap-1.5">
                            <Eye size={13} className="text-blue-600" />
                            প্রিভিউ / দেখা ডকুমেন্ট ({toBengaliDigits(rec.viewedDocs.length)}টি)
                          </div>
                          {rec.viewedDocs.length === 0 ? (
                            <p className="text-[11px] text-slate-500 font-medium">কোনো ডকুমেন্ট খোলা হয়নি।</p>
                          ) : (
                            <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                              {rec.viewedDocs.map(doc => (
                                <li key={doc.docId} className="text-[11px] bg-white p-2 rounded-lg border border-blue-100">
                                  <div className="font-bold text-slate-800 leading-snug">{doc.title}</div>
                                  <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1">
                                    <span>{doc.category} • {toBengaliDigits(doc.count)} বার</span>
                                    <span>{formatRelativeBn(doc.lastAt)}</span>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="bg-amber-50/50 border border-amber-200/70 rounded-xl p-3 space-y-2">
                          <div className="text-[11px] font-black text-amber-900 flex items-center gap-1.5">
                            <Lock size={13} className="text-amber-600" />
                            লকড ডকুমেন্ট আনলক চেষ্টা ({toBengaliDigits(rec.lockedDocs.length)}টি)
                          </div>
                          {rec.lockedDocs.length === 0 ? (
                            <p className="text-[11px] text-slate-500 font-medium">লকড ডকুমেন্টে ক্লিক পাওয়া যায়নি।</p>
                          ) : (
                            <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                              {rec.lockedDocs.map(doc => (
                                <li key={doc.docId} className="text-[11px] bg-white p-2 rounded-lg border border-amber-100">
                                  <div className="font-bold text-slate-800 leading-snug">{doc.title}</div>
                                  <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1">
                                    <span>{doc.category} • {toBengaliDigits(doc.count)} বার</span>
                                    <span>{formatRelativeBn(doc.lastAt)}</span>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 md:px-8 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 font-medium">
          <div className="flex items-center gap-2">
            <Activity size={15} className="text-blue-600" />
            <span>
              সর্বশেষ আপডেট: <strong className="text-slate-700">{formatBnDateTime(lastRefreshedAt)}</strong> • সক্রিয় আজ: {toBengaliDigits(summary.activeTodayCount)} জন
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl font-black text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95"
          >
            <ArrowLeft size={14} />
            <span>অডিট ক্রাইটেরিয়া ভল্টে ফিরে যান</span>
          </button>
        </div>
      </div>
    </div>
  );
};
