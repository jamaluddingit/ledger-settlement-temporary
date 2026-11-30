import React from 'react';
import { X, Info, ShieldCheck, FileCheck2, Scale, MessageCircle, ExternalLink } from 'lucide-react';

export type PublicLegalSection = 'about' | 'privacy' | 'terms' | 'dmca' | 'contact';

interface PublicLegalModalProps {
  section: PublicLegalSection | null;
  onClose: () => void;
  onSelectSection: (section: PublicLegalSection) => void;
  contactLink?: string;
}

const SECTION_TABS: { id: PublicLegalSection; label: string }[] = [
  { id: 'about', label: 'আমাদের সম্পর্কে' },
  { id: 'privacy', label: 'প্রাইভেসি পলিসি' },
  { id: 'terms', label: 'শর্তাবলী' },
  { id: 'dmca', label: 'কপিরাইট / DMCA' },
  { id: 'contact', label: 'যোগাযোগ' }
];

export const PublicLegalModal: React.FC<PublicLegalModalProps> = ({
  section,
  onClose,
  onSelectSection,
  contactLink = 'https://wa.me/8801700000000'
}) => {
  if (!section) return null;

  return (
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-200 font-bengali"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <ShieldCheck size={20} className="text-emerald-400 shrink-0" />
            <div>
              <h2 className="text-base md:text-lg font-black leading-tight">
                তথ্য, নীতিমালা ও যোগাযোগ
              </h2>
              <p className="text-[11px] text-slate-300 font-medium">
                সরকারি অডিট সার্কুলার ও গেজেট ডিজিটাল আর্কাইভ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            title="বন্ধ করুন"
          >
            <X size={18} />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="flex items-center gap-1 px-4 py-2.5 bg-slate-50 border-b border-slate-200 overflow-x-auto shrink-0">
          {SECTION_TABS.map((tab) => {
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectSection(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-black whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4 text-xs md:text-sm text-slate-700 leading-relaxed text-justify">
          {section === 'about' && (
            <div className="space-y-3">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Info size={18} className="text-blue-600 shrink-0" />
                <span>আমাদের সম্পর্কে (About Us)</span>
              </h3>
              <p>
                <strong>সরকারি অডিট সার্কুলার ও গেজেট ভল্ট</strong> হলো অডিট কর্মকর্তা, হিসাবরক্ষণ কর্মকর্তা এবং আগ্রহী পেশাজীবীদের জন্য তৈরি একটি ডিজিটাল রেফারেন্স লাইব্রেরি। অর্থ মন্ত্রণালয়, বাংলাদেশের মহাহিসাব নিরীক্ষক ও নিয়ন্ত্রক (CAG), জাতীয় রাজস্ব বোর্ড (NBR), বাংলাদেশ ব্যাংক এবং জনপ্রশাসন মন্ত্রণালয়ের গুরুত্বপূর্ণ সার্কুলার, অফিস আদেশ, গেজেট ও অডিট নীতিমালা এখানে একত্রিত করে সহজ অনুসন্ধানযোগ্যভাবে সংরক্ষণ করা হয়।
              </p>
              <p>
                প্রতিটি নথির সাথে স্মারক নম্বর, জারির তারিখ, ইস্যুকারী কর্তৃপক্ষ, এবং দ্রুত অডিট রেফারেন্সের জন্য বাংলায় মূল সারাংশ (Key Takeaway) ও সাইটেশন কপি করার সুবিধা যুক্ত করা হয়েছে।
              </p>
            </div>
          )}

          {section === 'privacy' && (
            <div className="space-y-3">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <ShieldCheck size={18} className="text-emerald-600 shrink-0" />
                <span>গোপনীয়তা নীতি (Privacy Policy)</span>
              </h3>
              <p>
                ব্যবহারকারীদের ব্যক্তিগত তথ্যের নিরাপত্তা আমাদের কাছে সর্বোচ্চ অগ্রাধিকার পায়। এই প্ল্যাটফর্ম ব্যবহারের ক্ষেত্রে নিচের তথ্য নীতিমালা অনুসরণ করা হয়:
              </p>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>Google সাইন-ইন ও জিমেইল:</strong> আপনি স্বেচ্ছায় Google দিয়ে ফ্রি সাবস্ক্রাইব, বুকমার্ক সংরক্ষণ অথবা বিকাশ প্রো সাবস্ক্রিপশন যাচাইয়ের জন্য সাইন-ইন করলে শুধুমাত্র আপনার ইমেইল ঠিকানাটি ব্যবহারকারীর অ্যাক্সেস ও বুকমার্ক সিঙ্ক করার কাজে ব্যবহৃত হয়। আমরা কোনো পাসওয়ার্ড সংরক্ষণ করি না।
                </li>
                <li>
                  <strong>Google AdSense ও কুকিজ (DART Cookie):</strong> এই পাবলিক ডকুমেন্ট ভল্ট অংশে প্রাসঙ্গিক বিজ্ঞাপন প্রদর্শনের জন্য Google AdSense ব্যবহার করা হতে পারে। Google এবং এর থার্ড-পার্টি ভেন্ডররা ব্যবহারকারীর পূর্ববর্তী ভিজিটের ওপর ভিত্তি করে বিজ্ঞাপন দেখানোর জন্য কুকিজ (যেমন DoubleClick DART Cookie) ব্যবহার করে। আপনি চাইলে{' '}
                  <a
                    href="https://adssettings.google.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 underline font-bold"
                  >
                    Google Ads Settings
                  </a>{' '}
                  থেকে পার্সোনালাইজড বিজ্ঞাপন বন্ধ করতে পারেন।
                </li>
                <li>
                  <strong>অভ্যন্তরীণ রেজিস্টার সুরক্ষা:</strong> অভ্যন্তরীণ অডিট মীমাংসা রেজিস্টার ও গোপনীয় দাপ্তরিক হিসাবসমূহ পাবলিক ইনডেক্স, সার্চ ইঞ্জিন ও বিজ্ঞাপন নেটওয়ার্ক থেকে সম্পূর্ণ বিচ্ছিন্ন ও সুরক্ষিত রাখা হয়।
                </li>
              </ul>
            </div>
          )}

          {section === 'terms' && (
            <div className="space-y-3">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <FileCheck2 size={18} className="text-indigo-600 shrink-0" />
                <span>ব্যবহারের শর্তাবলী (Terms &amp; Conditions)</span>
              </h3>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  এই ডিজিটাল ভল্টে প্রদর্শিত সকল সার্কুলার, অফিস আদেশ ও গেজেট তথ্য ও রেফারেন্সের উদ্দেশ্যে সংকলিত। গুরুত্বপূর্ণ দাপ্তরিক বা অডিট সিদ্ধান্ত গ্রহণের পূর্বে সংশ্লিষ্ট মন্ত্রণালয় বা কর্তৃপক্ষের মূল গেজেট/নথি যাচাই করে নেওয়া বাঞ্ছনীয়।
                </li>
                <li>
                  ডাউনলোডযোগ্য নথিতে প্রদত্ত ব্যবহারকারী-ভিত্তিক ওয়াটারমার্ক অপসারণ বা অননুমোদিত বাণিজ্যিক পুনঃবিতরণ নিষিদ্ধ।
                </li>
                <li>
                  বিকাশ প্রো সাবস্ক্রিপশন ডিজিটাল ডাউনলোড সুবিধা ও বিজ্ঞাপনমুক্ত ব্যবহারের জন্য প্রযোজ্য এবং অনুমোদনের পর নির্ধারিত মেয়াদ পর্যন্ত সক্রিয় থাকে।
                </li>
              </ul>
            </div>
          )}

          {section === 'dmca' && (
            <div className="space-y-3">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Scale size={18} className="text-amber-600 shrink-0" />
                <span>কপিরাইট ও সংশোধনী নীতি (Copyright / DMCA)</span>
              </h3>
              <p>
                এই আর্কাইভে সংরক্ষিত সরকারি সার্কুলার, প্রজ্ঞাপন ও গেজেটসমূহ সংশ্লিষ্ট সরকারি দপ্তর/কর্তৃপক্ষ কর্তৃক জনস্বার্থে প্রকাশিত গণ-নথি (Public Records), যা যথাযথ স্মারক নম্বর ও কর্তৃপক্ষের সূত্র উল্লেখ করে সংরক্ষণ করা হয়েছে।
              </p>
              <p>
                কোনো নথির শিরোনাম, স্মারক, উৎস বা প্রদর্শনের বিষয়ে কোনো কপিরাইট/সংশোধনী সংক্রান্ত আপত্তি থাকলে অনুগ্রহ করে যোগাযোগ মাধ্যমে নথির আইডি/লিংকসহ আমাদের জানান—যাচাই সাপেক্ষে দ্রুত সংশোধন বা অপসারণ করা হবে।
              </p>
            </div>
          )}

          {section === 'contact' && (
            <div className="space-y-4">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <MessageCircle size={18} className="text-emerald-600 shrink-0" />
                <span>যোগাযোগ (Contact Us)</span>
              </h3>
              <p>
                নতুন সরকারি সার্কুলার সংযোজন, বিকাশ পেমেন্ট ভেরিফিকেশন, সাবস্ক্রিপশন সহায়তা কিংবা যেকোনো সংশোধনীর জন্য সরাসরি আমাদের সাপোর্ট চ্যানেলে যোগাযোগ করুন:
              </p>
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-emerald-800">সরাসরি সাপোর্ট ও ফিডব্যাক:</div>
                  <div className="font-mono text-xs font-black text-slate-800 break-all mt-0.5">
                    {contactLink}
                  </div>
                </div>
                <a
                  href={contactLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 shadow-sm transition-all"
                >
                  <span>যোগাযোগ করুন</span>
                  <ExternalLink size={14} />
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default PublicLegalModal;
