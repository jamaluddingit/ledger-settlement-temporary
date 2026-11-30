import React, { useEffect, useRef, useState } from 'react';
import { Fingerprint, X, ShieldCheck, AlertCircle, LogIn } from 'lucide-react';
import { signInWithGoogle, supabase, isSupabaseConfigured } from '../lib/supabase';

interface AdminLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const AdminLoginModal: React.FC<AdminLoginModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [isRedirecting, setIsRedirecting] = useState(false);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setIsRedirecting(false);
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    }
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleGoogleAdminLogin = async () => {
    if (isRedirecting) return;
    setIsRedirecting(true);
    let hasError = false;
    try {
      if (isSupabaseConfigured && supabase?.auth) {
        const { data } = await supabase.auth.getSession();
        const currentEmail = data?.session?.user?.email?.trim().toLowerCase();
        if (currentEmail && currentEmail !== 'jamaluddinkh3424@gmail.com') {
          await supabase.auth.signOut();
        }
      }
      const res = await signInWithGoogle();
      if (!isSupabaseConfigured || res?.error) {
        hasError = true;
      }
    } catch {
      hasError = true;
    } finally {
      if (hasError) {
        setIsRedirecting(false);
      } else {
        resetTimerRef.current = window.setTimeout(() => {
          setIsRedirecting(false);
          resetTimerRef.current = null;
        }, 4000);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-[20000] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-300">
      <div className="w-full max-w-md bg-slate-900 border border-slate-700/80 rounded-[2rem] shadow-[0_0_50px_rgba(0,0,0,0.7)] p-6 sm:p-8 space-y-6 animate-in zoom-in-95 duration-300 relative overflow-y-auto max-h-[90vh] no-scrollbar">
        {/* Decorative Glows */}
        <div className="absolute -top-24 -left-24 w-48 h-48 bg-blue-600/20 blur-[80px] rounded-full pointer-events-none"></div>
        <div className="absolute -bottom-24 -right-24 w-48 h-48 bg-emerald-600/10 blur-[80px] rounded-full pointer-events-none"></div>
        
        <div className="relative z-10 space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-indigo-600 text-white rounded-xl flex items-center justify-center shadow-lg shadow-blue-500/20 ring-4 ring-blue-500/10 shrink-0">
                <Fingerprint size={20} />
              </div>
              <div>
                <h3 className="text-white font-black text-lg tracking-tight">সিকিউরিটি এক্সেস</h3>
                <p className="text-blue-400/80 text-[9.5px] font-black uppercase tracking-[0.2em]">Administrator Portal</p>
              </div>
            </div>
            <button 
              type="button"
              onClick={onClose} 
              className="w-8 h-8 flex items-center justify-center rounded-full bg-white/5 text-slate-400 hover:text-white hover:bg-white/10 transition-colors duration-200 border border-white/10 cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          <div className="p-4 bg-slate-800/70 border border-slate-700/80 rounded-2xl flex items-start gap-3">
            <ShieldCheck size={20} className="text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-white font-black text-xs">গুগল অ্যাকাউন্ট (Google Auth) ভেরিফিকেশন</p>
              <p className="text-slate-300 text-[11px] font-medium leading-relaxed">
                নিরাপত্তার স্বার্থে এডমিন প্যানেলে প্রবেশ শুধুমাত্র অনুমোদিত এডমিন গুগল অ্যাকাউন্টের মাধ্যমে সীমাবদ্ধ করা হয়েছে।
              </p>
            </div>
          </div>

          <div className="p-3 bg-red-950/30 border border-red-900/50 rounded-xl flex items-start gap-2.5">
            <AlertCircle size={16} className="text-red-400 shrink-0 mt-0.5" />
            <p className="text-[10.5px] font-black text-red-200/90 leading-normal">
              নিরাপত্তা সতর্কীকরণ: অনুমোদিত এডমিন Gmail দিয়ে Google Sign-In করলেই কেবল অ্যাডমিন সুবিধা চালু হবে।
            </p>
          </div>

          <div className="flex gap-3 pt-1">
            <button 
              type="button" 
              onClick={onClose} 
              className="px-5 py-3 bg-slate-800 text-slate-300 rounded-xl font-bold text-xs hover:bg-slate-700 transition-colors duration-200 border border-slate-700 cursor-pointer whitespace-nowrap shrink-0"
            >
              বাতিল
            </button>
            <button 
              type="button"
              onClick={handleGoogleAdminLogin}
              disabled={isRedirecting}
              className="flex-1 py-3 px-4 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-xl font-black text-xs hover:from-blue-500 hover:to-indigo-500 transition-colors duration-200 shadow-lg shadow-blue-600/25 ring-2 ring-blue-500/20 cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-80 disabled:cursor-wait"
            >
              <LogIn size={15} className="shrink-0" />
              <span className="leading-none">প্রবেশ করুন</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
