import React from 'react';
import { X, ShieldCheck, CheckCircle2 } from 'lucide-react';

interface ChangePasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[20000] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-300">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-[2rem] p-7 space-y-5 shadow-[0_0_50px_rgba(0,0,0,0.3)] animate-in zoom-in-95 duration-300 relative overflow-hidden">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-emerald-600 text-white rounded-xl flex items-center justify-center shadow-lg shadow-emerald-600/20">
              <ShieldCheck size={20} />
            </div>
            <div>
              <h3 className="text-slate-900 font-black text-lg tracking-tight">এডমিন সিকিউরিটি</h3>
              <p className="text-emerald-600 text-[9px] font-black uppercase tracking-[0.2em]">Google Auth Protected</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-100 text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-all cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-start gap-3">
          <CheckCircle2 size={20} className="text-emerald-600 shrink-0 mt-0.5" />
          <div className="space-y-1.5 text-xs text-slate-700 font-medium leading-relaxed">
            <p className="font-black text-emerald-900">লোকাল পাসওয়ার্ড বন্ধ ও Google Auth সক্রিয়</p>
            <p>
              নিরাপত্তার স্বার্থে অ্যাপের ভেতরের লোকাল এডমিন পাসওয়ার্ড সরিয়ে দেওয়া হয়েছে। আপনার এডমিন অ্যাক্সেস এখন সম্পূর্ণভাবে আপনার অনুমোদিত Google অ্যাকাউন্ট (Google Sign-In) দ্বারা সুরক্ষিত।
            </p>
            <p className="text-[11px] text-slate-500">
              পাসওয়ার্ড বা ২-ধাপের নিরাপত্তা (2FA) পরিবর্তন করতে আপনার Google অ্যাকাউন্ট সেটিংস ব্যবহার করুন।
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-3 bg-slate-900 text-white rounded-xl font-black text-xs hover:bg-slate-800 transition-all active:scale-95 cursor-pointer"
        >
          বুঝেছি
        </button>
      </div>
    </div>
  );
};

export default ChangePasswordModal;