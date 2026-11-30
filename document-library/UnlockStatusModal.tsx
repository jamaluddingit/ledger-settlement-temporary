import React, { useState, useEffect } from 'react';
import { supabase, signInWithGoogle } from '../lib/supabase';
import {
  Lock, Unlock, ShieldCheck, Sparkles, CheckCircle2,
  Clock, AlertCircle, CreditCard, X, Mail, Edit2, Check, Smartphone, Loader2, Copy, RefreshCw, Calendar, Gift, BookmarkCheck
} from 'lucide-react';
import { toBengaliDigits, formatDateBN } from '../utils/numberUtils';
import {
  SUBSCRIPTION_PLANS,
  SubscriptionPlanId,
  BkashPaymentRequest,
  UserSubscriptionRecord,
  DocumentLockMode,
  DEFAULT_BKASH_NUMBER,
  getDaysRemaining,
  getEffectiveDownloadLimit,
  getRemainingDownloads,
  submitBkashPaymentRequest
} from './subscriptionManager';

interface UnlockStatusModalProps {
  isOpen: boolean;
  onClose: () => void;
  isSubscribed: boolean;
  isAdmin?: boolean;
  whitelistedEmails: string[];
  currentUserEmail: string;
  sessionUserEmail?: string;
  activeSubscription?: UserSubscriptionRecord | null;
  pendingPaymentRequest?: BkashPaymentRequest | null;
  lastRejectedRequest?: BkashPaymentRequest | null;
  onRefreshPaymentStatus?: () => void | Promise<void>;
  onPaymentSubmitted?: (requests: BkashPaymentRequest[]) => void;
  onVerifyGmail: (email: string) => boolean | Promise<boolean>;
  onActivateSubscription: (trxId: string, phone: string) => void;
  onSetDemoState?: (state: { isSubscribed: boolean; isAdmin: boolean; demoEmail?: string }) => void;
  whatsappNumber?: string;
  paymentNumber?: string;
  onUpdatePaymentNumber?: (num: string) => void;
  initialTab?: 'free' | 'payment' | 'gmail';
  lockMode?: DocumentLockMode;
  isFreeSubscriber?: boolean;
  unlockContext?: 'view' | 'download';
  onFreeSubscribeActivated?: () => void | Promise<void>;
}

export const UnlockStatusModal: React.FC<UnlockStatusModalProps> = ({
  isOpen,
  onClose,
  isSubscribed,
  isAdmin = false,
  whitelistedEmails = [],
  currentUserEmail = '',
  sessionUserEmail = '',
  activeSubscription = null,
  pendingPaymentRequest = null,
  lastRejectedRequest = null,
  onRefreshPaymentStatus,
  onPaymentSubmitted,
  onVerifyGmail,
  whatsappNumber,
  paymentNumber,
  onUpdatePaymentNumber,
  initialTab = 'payment',
  lockMode = 'hybrid',
  isFreeSubscriber = false,
  unlockContext = 'view',
  onFreeSubscribeActivated
}) => {
  const resolveDefaultTab = (): 'free' | 'payment' | 'gmail' => {
    if (initialTab === 'free' || initialTab === 'payment' || initialTab === 'gmail') {
      if (initialTab === 'payment' && unlockContext === 'view' && (lockMode === 'hybrid' || lockMode === 'free_subscribe')) {
        return 'free';
      }
      return initialTab;
    }
    return lockMode === 'paid_bkash' || unlockContext === 'download' ? 'payment' : 'free';
  };

  const [activeTab, setActiveTab] = useState<'free' | 'payment' | 'gmail'>(resolveDefaultTab);

  const activeBkashNum = paymentNumber || whatsappNumber || DEFAULT_BKASH_NUMBER;
  const [isEditingBkashNum, setIsEditingBkashNum] = useState(false);
  const [tempBkashNum, setTempBkashNum] = useState(activeBkashNum);
  const [copiedBkash, setCopiedBkash] = useState(false);

  // bKash Subscription Form State
  const [selectedPlanId, setSelectedPlanId] = useState<SubscriptionPlanId>('6m');
  const [senderPhone, setSenderPhone] = useState('');
  const [trxIdInput, setTrxIdInput] = useState('');
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const [paymentFeedback, setPaymentFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showRenewForm, setShowRenewForm] = useState(false);
  const [isRefreshingStatus, setIsRefreshingStatus] = useState(false);
  const [isGoogleRedirecting, setIsGoogleRedirecting] = useState(false);
  const [isActivatingFreeSub, setIsActivatingFreeSub] = useState(false);

  useEffect(() => {
    setTempBkashNum(activeBkashNum);
  }, [activeBkashNum]);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(resolveDefaultTab());
      setPaymentFeedback(null);
      setShowRenewForm(false);
    }
  }, [isOpen, initialTab, lockMode, unlockContext]);

  if (!isOpen) return null;

  const sessEmail = (sessionUserEmail || '').trim().toLowerCase();
  const currEmail = sessEmail;
  const isWhitelisted = Boolean(
    sessEmail &&
    whitelistedEmails.some(e => e.toLowerCase() === sessEmail)
  );
  const hasActivePaidSub = Boolean(activeSubscription);
  const isFullyUnlocked = isAdmin || isSubscribed || isWhitelisted || hasActivePaidSub;

  const selectedPlan = SUBSCRIPTION_PLANS.find(p => p.id === selectedPlanId) || SUBSCRIPTION_PLANS[2];
  const remainingDays = activeSubscription ? getDaysRemaining(activeSubscription.expiresAt) : null;
  const activeDownloadLimit = getEffectiveDownloadLimit(activeSubscription);
  const remainingDownloads = getRemainingDownloads(activeSubscription);

  const handleModalGoogleSignOut = async () => {
    localStorage.removeItem('audit_doc_logged_in_user_email');
    localStorage.removeItem('audit_doc_current_user_email');
    try {
      await supabase.auth.signOut();
    } catch (e) {}
  };

  const handleModalGoogleSignIn = async () => {
    setIsGoogleRedirecting(true);
    try {
      localStorage.setItem('audit_oauth_return_tab', 'archive');
    } catch (e) {}
    const res = await signInWithGoogle();
    if (res?.error) {
      setIsGoogleRedirecting(false);
      try {
        localStorage.removeItem('audit_oauth_return_tab');
      } catch (e) {}
    }
  };

  const handleModalSwitchGoogleAccount = async () => {
    await handleModalGoogleSignOut();
    await handleModalGoogleSignIn();
  };

  const handleCopyBkash = () => {
    const clean = activeBkashNum.replace(/[^0-9]/g, '');
    navigator.clipboard.writeText(clean || activeBkashNum);
    setCopiedBkash(true);
    setTimeout(() => setCopiedBkash(false), 2000);
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessEmail) return;
    setPaymentFeedback(null);
    setIsSubmittingPayment(true);
    try {
      const res = await submitBkashPaymentRequest({
        email: sessEmail,
        planId: selectedPlanId,
        senderPhone,
        trxId: trxIdInput
      });
      if (res.ok && res.requests) {
        onPaymentSubmitted?.(res.requests);
        setSenderPhone('');
        setTrxIdInput('');
        setShowRenewForm(false);
        setPaymentFeedback({ type: 'success', text: res.message });
      } else {
        setPaymentFeedback({ type: 'error', text: res.message });
      }
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  const handleRefreshCheck = async () => {
    setIsRefreshingStatus(true);
    try {
      if (onRefreshPaymentStatus) {
        await onRefreshPaymentStatus();
      }
      if (sessEmail) {
        await onVerifyGmail(sessEmail);
      }
    } finally {
      setIsRefreshingStatus(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[99999] flex items-start justify-center p-4 pt-3 md:pt-4 pb-6 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-300 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-100 overflow-hidden relative animate-in slide-in-from-bottom-6 duration-300 my-auto">

        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-rose-950 to-slate-900 p-6 md:p-8 text-white relative overflow-hidden">
          <div className="absolute top-0 right-0 p-8 text-white/5 pointer-events-none">
            <ShieldCheck size={180} />
          </div>

          <button
            onClick={onClose}
            className="absolute top-6 right-6 z-30 p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer border border-white/10 shadow-lg flex items-center justify-center shrink-0"
            title="বন্ধ করুন"
          >
            <X size={20} />
          </button>

          <div className="relative z-10 space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-pink-500/20 text-pink-200 border border-pink-400/30 rounded-full text-xs font-black tracking-wider uppercase">
              <Sparkles size={14} /> বিকাশ সাবস্ক্রিপশন ও এক্সেস আনলক
            </div>

            <h2 className="text-2xl md:text-3xl font-black text-white tracking-tight">
              অডিট ডকুমেন্ট লাইব্রেরি আনলক করুন
            </h2>

            <p className="text-slate-300 text-sm font-medium max-w-lg leading-relaxed">
              আপনার প্রয়োজন অনুযায়ী মেয়াদভিত্তিক প্যাকেজ নির্বাচন করে বিকাশের মাধ্যমে পেমেন্ট করলেই লাইব্রেরির সকল সরকারি সার্কুলার ও গেজেট উন্মুক্ত হয়ে যাবে।
            </p>

            {/* Current Status Box */}
            <div className="mt-4 p-4 rounded-xl bg-white/10 backdrop-blur-md border border-white/15 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black ${isFullyUnlocked ? 'bg-emerald-500 text-white' : pendingPaymentRequest ? 'bg-blue-500 text-white' : 'bg-amber-500 text-slate-900'}`}>
                  {isFullyUnlocked ? <Unlock size={22} /> : pendingPaymentRequest ? <Clock size={22} /> : <Lock size={22} />}
                </div>
                <div>
                  <div className="text-xs text-slate-300 font-bold">আপনার বর্তমান স্ট্যাটাস:</div>
                  <div className="text-sm md:text-base font-black text-white">
                    {isAdmin ? (
                      <span className="text-blue-300">অ্যাডমিন (সকল ফাইল উন্মুক্ত)</span>
                    ) : hasActivePaidSub && activeSubscription ? (
                      <span className="text-emerald-300">
                        প্রো বিকাশ সাবস্ক্রিপশন ({activeSubscription.planName} • মেয়াদ শেষ: {formatDateBN(activeSubscription.expiresAt.split('T')[0])})
                      </span>
                    ) : isWhitelisted ? (
                      <span className="text-emerald-300">অনুমোদিত ব্যবহারকারী (সকল নথি উন্মুক্ত)</span>
                    ) : pendingPaymentRequest ? (
                      <span className="text-blue-200">বিকাশ পেমেন্ট যাচাইয়ের অপেক্ষায় (TrxID: {pendingPaymentRequest.trxId})</span>
                    ) : isFreeSubscriber && lockMode !== 'paid_bkash' ? (
                      <span className="text-emerald-300">
                        {lockMode === 'free_subscribe'
                          ? 'ফ্রি সাবস্ক্রাইবার সক্রিয় (দেখা ও ডাউনলোড উন্মুক্ত)'
                          : 'ফ্রি সাবস্ক্রাইবার সক্রিয় (অনলাইনে সব পড়া উন্মুক্ত)'}
                      </span>
                    ) : (
                      <span className="text-amber-300">সীমিত এক্সেস (প্রথম ৫টি ফ্রি, অন্যান্য লকড)</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="text-right flex flex-col items-end gap-1">
                {currEmail ? (
                  <span className="text-[11px] font-bold text-emerald-300 bg-emerald-950/60 px-3 py-1 rounded-full border border-emerald-500/30 inline-flex items-center gap-1.5 font-mono">
                    <CheckCircle2 size={12} className="text-emerald-400" />
                    {currEmail}
                  </span>
                ) : (
                  <span className="text-[11px] font-bold text-slate-300 bg-white/10 px-3 py-1 rounded-full border border-white/20 inline-flex items-center gap-1.5">
                    Google সাইন-ইন প্রয়োজন
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-200 bg-slate-50 overflow-x-auto">
          {lockMode !== 'paid_bkash' && (
            <button
              onClick={() => setActiveTab('free')}
              className={`py-3.5 px-4 font-black text-xs md:text-sm flex items-center justify-center gap-2 border-b-2 transition-all whitespace-nowrap cursor-pointer ${activeTab === 'free' ? 'border-emerald-600 text-emerald-700 bg-white' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              <Gift size={16} className="text-emerald-600" /> ফ্রি সাবস্ক্রাইব (৳০)
            </button>
          )}
          <button
            onClick={() => setActiveTab('payment')}
            className={`py-3.5 px-4 font-black text-xs md:text-sm flex items-center justify-center gap-2 border-b-2 transition-all whitespace-nowrap cursor-pointer ${activeTab === 'payment' ? 'border-pink-600 text-pink-700 bg-white' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
          >
            <CreditCard size={16} className="text-pink-600" /> {lockMode === 'hybrid' ? 'প্রো বিকাশ (ডাউনলোড ও অ্যাড-ফ্রি)' : 'বিকাশ সাবস্ক্রিপশন'}
          </button>
          <button
            onClick={() => setActiveTab('gmail')}
            className={`py-3.5 px-4 font-black text-xs md:text-sm flex items-center justify-center gap-2 border-b-2 transition-all whitespace-nowrap cursor-pointer ${activeTab === 'gmail' ? 'border-blue-600 text-blue-700 bg-white' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
          >
            <Mail size={16} className="text-blue-600" /> জিমেইল যাচাই
          </button>
        </div>

        {/* Tab Content */}
        <div className="p-6 md:p-8 space-y-6">

          {/* TAB 0: FREE GOOGLE SUBSCRIBE (৳০) */}
          {activeTab === 'free' && lockMode !== 'paid_bkash' && (
            <div className="space-y-5 animate-in fade-in duration-300">
              <div className="bg-gradient-to-br from-emerald-50 via-teal-50/60 to-white border border-emerald-200 rounded-2xl p-5 space-y-3">
                <div className="flex items-center gap-2 text-emerald-950 font-black text-sm md:text-base">
                  <Gift size={20} className="text-emerald-600 shrink-0" />
                  <span>১-ক্লিকে বিনামূল্যে সাবস্ক্রাইব করে সব সার্কুলার পড়ুন!</span>
                </div>
                <p className="text-xs md:text-sm text-slate-700 font-medium leading-relaxed">
                  কোনো ফি ছাড়াই শুধুমাত্র আপনার Google অ্যাকাউন্ট দিয়ে সাইন-ইন করলেই ভল্টের সকল সরকারি সার্কুলার, অফিস আদেশ ও গেজেট আনলিমিটেড পড়তে এবং বুকমার্ক করে রাখতে পারবেন।
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[11px] font-bold text-emerald-900">
                  <div className="p-2.5 rounded-xl bg-white border border-emerald-100 flex items-center gap-2">
                    <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                    <span>সব সার্কুলার অনলাইন ভিউ</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-emerald-100 flex items-center gap-2">
                    <BookmarkCheck size={14} className="text-emerald-600 shrink-0" />
                    <span>ক্লাউড বুকমার্ক সুবিধা</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-emerald-100 flex items-center gap-2">
                    <Sparkles size={14} className="text-indigo-600 shrink-0" />
                    <span>
                      {lockMode === 'free_subscribe' ? 'ফ্রি ডাউনলোডও উন্মুক্ত' : 'ডাউনলোডের জন্য প্রো বিকাশ'}
                    </span>
                  </div>
                </div>
              </div>

              {sessEmail ? (
                <div className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-slate-500 block">আপনার সংযুক্ত Google অ্যাকাউন্ট:</span>
                      <span className="font-mono font-black text-sm text-emerald-700">{sessEmail}</span>
                    </div>
                    {isFreeSubscriber || isFullyUnlocked ? (
                      <span className="px-3 py-1 bg-emerald-600 text-white rounded-full text-xs font-black inline-flex items-center gap-1.5">
                        <CheckCircle2 size={14} /> ফ্রি সাবস্ক্রাইবার সক্রিয়
                      </span>
                    ) : null}
                  </div>

                  {!isFreeSubscriber && !isFullyUnlocked ? (
                    <button
                      type="button"
                      disabled={isActivatingFreeSub}
                      onClick={async () => {
                        if (!onFreeSubscribeActivated) return;
                        setIsActivatingFreeSub(true);
                        try {
                          await onFreeSubscribeActivated();
                          onClose();
                        } finally {
                          setIsActivatingFreeSub(false);
                        }
                      }}
                      className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-70 text-white rounded-xl font-black text-xs md:text-sm shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer transition-all"
                    >
                      {isActivatingFreeSub ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                      <span>এখনই বিনামূল্যে সাবস্ক্রাইব সক্রিয় করুন</span>
                    </button>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-xs font-bold text-slate-700">
                        {lockMode === 'hybrid' && !isFullyUnlocked
                          ? 'আপনার অনলাইন রিডিং এখন আনলিমিটেড! মূল PDF ফাইল ডাউনলোড করতে বা বিজ্ঞাপনমুক্ত (Ad-Free) অভিজ্ঞতা পেতে চাইলে প্রো বিকাশ প্যাকেজ নিতে পারেন।'
                          : 'আপনার ফ্রি সাবস্ক্রিপশন সক্রিয় রয়েছে। ভল্টের সকল ডকুমেন্ট উপভোগ করুন।'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={onClose}
                          className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black cursor-pointer transition-all"
                        >
                          লাইব্রেরিতে ফিরে যান
                        </button>
                        {lockMode === 'hybrid' && !isFullyUnlocked && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('payment')}
                            className="px-4 py-2.5 bg-pink-600 hover:bg-pink-700 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-all"
                          >
                            <CreditCard size={14} /> প্রো বিকাশ (PDF ডাউনলোড) দেখুন
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-5 bg-white border border-slate-200 rounded-2xl space-y-3">
                  <p className="text-xs font-bold text-slate-700">
                    বিনামূল্যে আনলিমিটেড পড়ার অ্যাক্সেস পেতে নিচের বাটনে ক্লিক করে ১-সেকেন্ডে Google দিয়ে সাইন-ইন করুন:
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleModalGoogleSignIn}
                      disabled={isGoogleRedirecting}
                      className="w-full sm:w-auto px-6 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-80 text-white rounded-xl font-black text-xs md:text-sm flex items-center justify-center gap-2.5 shadow-lg shadow-emerald-600/20 cursor-pointer transition-all active:scale-95"
                    >
                      <svg className="w-4 h-4 shrink-0 bg-white rounded-full p-0.5" viewBox="0 0 24 24">
                        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                      </svg>
                      <span>Google দিয়ে ফ্রি সাবস্ক্রাইব করুন</span>
                    </button>
                    {isGoogleRedirecting && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-indigo-50 text-indigo-700 font-bold rounded-lg text-xs border border-indigo-200">
                        <Loader2 size={13} className="animate-spin text-indigo-600 shrink-0" />
                        <span>Google-এ নিয়ে যাওয়া হচ্ছে...</span>
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 1: BKASH SUBSCRIPTION PAYMENT */}
          {activeTab === 'payment' && (
            <div className="space-y-5 animate-in fade-in duration-300">

              {/* Active Subscription Banner (if already subscribed) */}
              {hasActivePaidSub && activeSubscription && !showRenewForm && (
                <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-emerald-900 font-black text-sm">
                      <CheckCircle2 size={20} className="text-emerald-600 shrink-0" />
                      <span>আপনার সাবস্ক্রিপশন সক্রিয় রয়েছে!</span>
                    </div>
                    {remainingDays !== null && (
                      <span className="px-3 py-1 bg-emerald-600 text-white rounded-full text-xs font-black">
                        বাকি {toBengaliDigits(remainingDays)} দিন
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-white p-3.5 rounded-xl border border-emerald-100">
                    <div>
                      <span className="text-slate-500 font-bold block">প্যাকেজ:</span>
                      <span className="font-black text-slate-900">{activeSubscription.planName} ({toBengaliDigits(activeSubscription.amount)} টাকা)</span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-bold block">মেয়াদ শেষ:</span>
                      <span className="font-black text-emerald-700 flex items-center gap-1">
                        <Calendar size={12} /> {formatDateBN(activeSubscription.expiresAt.split('T')[0])}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-bold block">ডাউনলোড কোটা:</span>
                      <span className="font-black text-blue-700">
                        {activeDownloadLimit === null
                          ? 'আনলিমিটেড ডাউনলোড'
                          : `বাকি ${toBengaliDigits(remainingDownloads ?? 0)} / ${toBengaliDigits(activeDownloadLimit)} টি`}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-bold block">TrxID:</span>
                      <span className="font-mono font-black text-slate-800">{activeSubscription.trxId}</span>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setShowRenewForm(true)}
                      className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-black cursor-pointer transition-all"
                    >
                      আগেই মেয়াদ নবায়ন (Renew) করুন
                    </button>
                  </div>
                </div>
              )}

              {/* Pending Payment Status Card */}
              {pendingPaymentRequest && (
                <div className="p-5 bg-blue-50 border border-blue-200 rounded-2xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-blue-950 font-black text-sm">
                      <Clock size={18} className="text-blue-600 shrink-0" />
                      <span>আপনার বিকাশ পেমেন্ট যাচাইয়ের অপেক্ষায় আছে</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRefreshCheck}
                      disabled={isRefreshingStatus}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all"
                    >
                      <RefreshCw size={13} className={isRefreshingStatus ? 'animate-spin' : ''} />
                      <span>স্ট্যাটাস চেক করুন</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-white p-3.5 rounded-xl border border-blue-100 text-xs">
                    <div>
                      <span className="text-slate-500 font-bold block">প্যাকেজ:</span>
                      <span className="font-black text-slate-900">{pendingPaymentRequest.planName}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-bold block">টাকা:</span>
                      <span className="font-black text-pink-700">{toBengaliDigits(pendingPaymentRequest.amount)} ৳</span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-bold block">বিকাশ নম্বর:</span>
                      <span className="font-mono font-bold text-slate-800">{pendingPaymentRequest.senderPhone}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-bold block">TrxID:</span>
                      <span className="font-mono font-black text-blue-800">{pendingPaymentRequest.trxId}</span>
                    </div>
                  </div>
                  <p className="text-xs text-blue-900 font-medium leading-relaxed">
                    এডমিন আপনার Transaction ID যাচাই করে অনুমোদন দেওয়ার সাথে সাথেই এই জিমেইলের জন্য সকল ডকুমেন্ট স্বয়ংক্রিয়ভাবে আনলক হয়ে যাবে।
                  </p>
                </div>
              )}

              {/* Rejected Notice (if last attempt was rejected and no new pending) */}
              {!pendingPaymentRequest && !hasActivePaidSub && lastRejectedRequest && (
                <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900 space-y-1">
                  <div className="font-black flex items-center gap-1.5 text-rose-700">
                    <AlertCircle size={15} /> পূর্বের পেমেন্ট রিকোয়েস্ট (TrxID: {lastRejectedRequest.trxId}) বাতিল করা হয়েছে
                  </div>
                  {lastRejectedRequest.rejectionReason && (
                    <p className="font-medium">কারণ: {lastRejectedRequest.rejectionReason}</p>
                  )}
                  <p className="text-slate-600 font-medium">অনুগ্রহ করে সঠিক Transaction ID দিয়ে নিচে পুনরায় সাবমিট করুন।</p>
                </div>
              )}

              {/* Subscription Packages + bKash Form (shown if not active or renewing, and no pending request) */}
              {(!hasActivePaidSub || showRenewForm) && !pendingPaymentRequest && (
                <>
                  {/* Step 1: Package Selection */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black text-slate-800 uppercase tracking-wider">
                        ১. সাবস্ক্রিপশন প্যাকেজ নির্বাচন করুন:
                      </label>
                      {showRenewForm && (
                        <button
                          type="button"
                          onClick={() => setShowRenewForm(false)}
                          className="text-xs font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer"
                        >
                          বাতিল
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {SUBSCRIPTION_PLANS.map(plan => {
                        const isSelected = selectedPlanId === plan.id;
                        return (
                          <button
                            key={plan.id}
                            type="button"
                            onClick={() => setSelectedPlanId(plan.id)}
                            className={`relative p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                              isSelected
                                ? 'border-pink-600 bg-pink-50/70 shadow-md ring-2 ring-pink-500/20'
                                : 'border-slate-200 bg-white hover:border-pink-300 hover:bg-slate-50'
                            }`}
                          >
                            {plan.badge && (
                              <span className={`self-start px-2 py-0.5 rounded-full text-[10px] font-black ${
                                plan.id === '1y' ? 'bg-amber-500 text-slate-950' : 'bg-pink-600 text-white'
                              }`}>
                                {plan.badge}
                              </span>
                            )}
                            <div>
                              <div className="text-sm font-black text-slate-900">{plan.name}</div>
                              <div className="text-[11px] font-bold text-slate-500">{plan.durationLabel} মেয়াদ</div>
                              <div className={`mt-1 text-[10px] font-black px-2 py-0.5 rounded-md inline-block ${
                                plan.downloadLimit === null
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                  : 'bg-slate-100 text-slate-700'
                              }`}>
                                {plan.downloadLabel}
                              </div>
                            </div>
                            <div className="text-lg font-black text-pink-700 font-mono">
                              ৳{toBengaliDigits(plan.price)}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] font-bold text-slate-600 flex flex-wrap items-center justify-between gap-2">
                      <span>✓ {selectedPlan.description}</span>
                      <span className="text-slate-500">🔒 ১টি সক্রিয় ডিভাইস ও ইউজার ওয়াটারমার্ক সুরক্ষিত</span>
                    </div>
                  </div>

                  {/* Step 2: bKash Personal Send Money Box */}
                  <div className="bg-gradient-to-br from-pink-50 via-rose-50/50 to-white border border-pink-200 rounded-2xl p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-pink-950 font-black text-xs sm:text-sm">
                        <Smartphone size={17} className="text-pink-600 shrink-0" />
                        <span>২. নিচের বিকাশ নম্বরে (Personal) <span className="text-pink-700 underline">Send Money</span> করুন</span>
                      </div>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setIsEditingBkashNum(!isEditingBkashNum)}
                          className="text-[11px] font-bold text-blue-600 hover:text-blue-800 underline flex items-center gap-1 cursor-pointer"
                        >
                          <Edit2 size={12} /> {isEditingBkashNum ? 'বাতিল' : 'নম্বর এডিট'}
                        </button>
                      )}
                    </div>

                    {isAdmin && isEditingBkashNum && (
                      <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl flex gap-2">
                        <input
                          type="text"
                          value={tempBkashNum}
                          onChange={e => setTempBkashNum(e.target.value)}
                          placeholder="যেমন: 01789-539494"
                          className="flex-1 px-3 py-1.5 bg-white border border-blue-300 rounded-lg text-xs font-mono font-bold outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (tempBkashNum.trim()) {
                              onUpdatePaymentNumber?.(tempBkashNum.trim());
                              setIsEditingBkashNum(false);
                            }
                          }}
                          className="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-black hover:bg-blue-700 flex items-center gap-1 cursor-pointer"
                        >
                          <Check size={14} /> সেভ
                        </button>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-pink-200/80 shadow-2xs">
                      <div>
                        <div className="text-[11px] font-bold text-slate-500">বিকাশ পার্সোনাল নম্বর (Send Money):</div>
                        <div className="text-lg sm:text-xl font-mono font-black text-pink-700 tracking-wide">
                          {activeBkashNum}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="px-3 py-1.5 bg-pink-50 border border-pink-200 rounded-lg text-xs font-black text-pink-800">
                          পরিমাণ: ৳{toBengaliDigits(selectedPlan.price)} ({selectedPlan.name})
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyBkash}
                          className="px-3.5 py-2 bg-pink-600 hover:bg-pink-700 text-white rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 shrink-0"
                        >
                          {copiedBkash ? <Check size={14} /> : <Copy size={14} />}
                          <span>{copiedBkash ? 'কপি হয়েছে' : 'নম্বর কপি'}</span>
                        </button>
                      </div>
                    </div>

                    <ul className="text-[11px] text-slate-700 font-medium space-y-1 pl-1">
                      <li>• bKash অ্যাপ বা *247# ডায়াল করে <strong>Send Money</strong> অপশন থেকে <strong>৳{toBengaliDigits(selectedPlan.price)}</strong> পাঠান।</li>
                      <li>• টাকা পাঠানোর পর বিকাশ SMS থেকে প্রাপ্ত <strong>Transaction ID (TrxID)</strong> এবং আপনার বিকাশ নম্বর নিচে সাবমিট করুন।</li>
                    </ul>
                  </div>

                  {/* Step 3: Google Sign-in & TrxID Submission */}
                  <div className="bg-slate-50 p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
                    <div className="text-xs font-black text-slate-800 uppercase tracking-wider">
                      ৩. পেমেন্ট তথ্য সাবমিট করুন:
                    </div>

                    {!sessEmail ? (
                      <div className="space-y-3 bg-white p-4 rounded-xl border border-slate-200">
                        <p className="text-xs text-slate-700 font-bold">
                          সাবস্ক্রিপশন আপনার Gmail অ্যাকাউন্টের সাথে যুক্ত থাকবে। পেমেন্ট সাবমিট করতে অনুগ্রহ করে প্রথমে Google দিয়ে সাইন-ইন করুন:
                        </p>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            onClick={handleModalGoogleSignIn}
                            disabled={isGoogleRedirecting}
                            className="px-5 py-2.5 bg-white hover:bg-slate-100 disabled:opacity-80 text-slate-900 border border-slate-300 rounded-xl font-black text-xs flex items-center justify-center gap-2.5 shadow-sm cursor-pointer transition-all"
                          >
                            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                            </svg>
                            <span>Google দিয়ে সাইন-ইন করুন</span>
                          </button>
                          {isGoogleRedirecting && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-indigo-50 text-indigo-700 font-bold rounded-lg text-xs border border-indigo-200">
                              <Loader2 size={13} className="animate-spin text-indigo-600 shrink-0" />
                              <span>যাচাই হচ্ছে...</span>
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <form onSubmit={handlePaymentSubmit} className="space-y-3">
                        <div className="flex items-center justify-between px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs">
                          <span className="text-slate-500 font-bold">সাইন-ইনকৃত জিমেইল:</span>
                          <span className="font-mono font-black text-emerald-700">{sessEmail}</span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="text-[11px] font-black text-slate-700 block">
                              আপনার বিকাশ নম্বর (যে নম্বর থেকে পাঠিয়েছেন):
                            </label>
                            <input
                              type="text"
                              required
                              value={senderPhone}
                              onChange={e => setSenderPhone(e.target.value)}
                              placeholder="যেমন: 017XXXXXXXX"
                              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold outline-none focus:border-pink-500"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[11px] font-black text-slate-700 block">
                              বিকাশ Transaction ID (TrxID):
                            </label>
                            <input
                              type="text"
                              required
                              value={trxIdInput}
                              onChange={e => setTrxIdInput(e.target.value.toUpperCase())}
                              placeholder="যেমন: BKA8X49P2Q"
                              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-mono font-black uppercase outline-none focus:border-pink-500"
                            />
                          </div>
                        </div>

                        <button
                          type="submit"
                          disabled={isSubmittingPayment}
                          className="w-full py-3.5 bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-700 hover:to-rose-700 disabled:opacity-70 text-white rounded-xl font-black text-xs md:text-sm shadow-lg shadow-pink-600/20 flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.99]"
                        >
                          {isSubmittingPayment ? (
                            <>
                              <Loader2 size={16} className="animate-spin" />
                              <span>জমা হচ্ছে...</span>
                            </>
                          ) : (
                            <>
                              <CreditCard size={17} />
                              <span>৳{toBengaliDigits(selectedPlan.price)} ({selectedPlan.name}) পেমেন্ট সাবমিট করুন</span>
                            </>
                          )}
                        </button>
                      </form>
                    )}

                    {paymentFeedback && (
                      <div className={`p-3.5 rounded-xl text-xs font-bold flex items-start gap-2 border ${
                        paymentFeedback.type === 'success'
                          ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                          : 'bg-rose-50 text-rose-900 border-rose-200'
                      }`}>
                        {paymentFeedback.type === 'success' ? (
                          <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                        )}
                        <span>{paymentFeedback.text}</span>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: GMAIL WHITELIST ACCESS */}
          {activeTab === 'gmail' && (
            <div className="space-y-6 animate-in fade-in duration-300">

              {/* Notice Banner */}
              <div className="bg-emerald-50/90 border border-emerald-200 rounded-2xl p-5 space-y-3">
                <div className="flex items-center gap-2 text-emerald-900 font-black text-sm">
                  <Mail size={18} className="text-emerald-600 shrink-0" />
                  Google অ্যাকাউন্ট যাচাইয়ের মাধ্যমে অ্যাক্সেস পরীক্ষা করুন
                </div>
                <p className="text-slate-700 text-xs md:text-sm font-medium leading-relaxed">
                  নিরাপত্তার স্বার্থে আপনার নিজের Google অ্যাকাউন্ট দিয়ে সাইন-ইন করতে হবে। আপনার সাবস্ক্রিপশন বা এডমিন অনুমোদন সক্রিয় থাকলে সাথে সাথে সকল নথি উন্মুক্ত হয়ে যাবে।
                </p>
              </div>

              {/* Verified Google Account Box */}
              <div className="space-y-4 bg-slate-50 p-5 rounded-2xl border border-slate-200">
                <label className="text-xs font-black text-slate-700 flex items-center gap-1.5 uppercase tracking-wider">
                  <Mail size={15} className="text-emerald-600" /> আপনার যাচাইকৃত জিমেইল আইডি:
                </label>

                {sessEmail ? (
                  <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-white border border-slate-300 rounded-xl shadow-inner">
                      <span className="font-mono font-bold text-xs md:text-sm text-slate-800">
                        {sessEmail}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleModalSwitchGoogleAccount}
                          className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-bold border border-indigo-200 cursor-pointer transition-all"
                        >
                          অন্য জিমেইল দিয়ে যাচাই
                        </button>
                        <button
                          type="button"
                          onClick={handleModalGoogleSignOut}
                          className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-xs font-bold border border-rose-200 cursor-pointer transition-all"
                        >
                          সাইন আউট
                        </button>
                      </div>
                    </div>

                    {hasActivePaidSub && activeSubscription ? (
                      <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2">
                        <div className="flex items-center gap-2 text-emerald-900 font-black text-xs md:text-sm">
                          <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                          <span>আপনার {activeSubscription.planName} সাবস্ক্রিপশন সক্রিয় রয়েছে!</span>
                        </div>
                        <p className="text-xs text-emerald-800 font-medium">
                          মেয়াদ শেষ: {formatDateBN(activeSubscription.expiresAt.split('T')[0])} — অনলাইনে সকল সার্কুলার উন্মুক্ত ({activeDownloadLimit === null ? 'আনলিমিটেড ডাউনলোড' : `ডাউনলোড বাকি: ${toBengaliDigits(remainingDownloads ?? 0)}/${toBengaliDigits(activeDownloadLimit)} টি`})।
                        </p>
                      </div>
                    ) : isWhitelisted ? (
                      <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2">
                        <div className="flex items-center gap-2 text-emerald-900 font-black text-xs md:text-sm">
                          <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                          <span>আপনার যাচাইকৃত জিমেইল আইডিটি এডমিন কর্তৃক অনুমোদিত!</span>
                        </div>
                        <p className="text-xs text-emerald-800 font-medium">
                          আপনার জন্য অডিট ক্রাইটেরিয়ার সকল সার্কুলার ও নথিপত্র সফলভাবে আনলক করা হয়েছে।
                        </p>
                      </div>
                    ) : (
                      <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl space-y-3">
                        <div className="flex items-center gap-2 text-rose-900 font-black text-xs md:text-sm">
                          <AlertCircle size={18} className="text-rose-600 shrink-0" />
                          <span>এই জিমেইল আইডিটিতে ({sessEmail}) সক্রিয় সাবস্ক্রিপশন নেই!</span>
                        </div>
                        <p className="text-xs text-slate-600 font-medium">
                          সকল নথিতে এক্সেস পেতে “বিকাশ সাবস্ক্রিপশন” ট্যাব থেকে আপনার পছন্দের প্যাকেজটি বেছে নিন।
                        </p>
                        <button
                          type="button"
                          onClick={() => setActiveTab('payment')}
                          className="px-4 py-2 bg-pink-600 hover:bg-pink-700 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-all"
                        >
                          <CreditCard size={14} />
                          <span>বিকাশ প্যাকেজ দেখুন</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleModalGoogleSignIn}
                        disabled={isGoogleRedirecting}
                        className="w-full sm:w-auto px-5 py-3 bg-white hover:bg-slate-100 disabled:opacity-80 text-slate-900 border border-slate-300 rounded-xl font-black text-xs md:text-sm flex items-center justify-center gap-2.5 shadow-sm cursor-pointer transition-all active:scale-95"
                      >
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                        </svg>
                        <span>Google দিয়ে জিমেইল যাচাই করুন</span>
                      </button>

                      {isGoogleRedirecting && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-indigo-50 text-indigo-700 font-bold rounded-lg text-xs border border-indigo-200">
                          <Loader2 size={13} className="animate-spin text-indigo-600 shrink-0" />
                          <span>যাচাই হচ্ছে...</span>
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 font-medium">
                      আপনার নিজের Google অ্যাকাউন্ট দিয়ে সাইন-ইন করলে সিস্টেম স্বয়ংক্রিয়ভাবে সাবস্ক্রিপশন ও অনুমোদন যাচাই করবে।
                    </p>
                  </div>
                )}
              </div>

            </div>
          )}

        </div>
      </div>
    </div>
  );
};
