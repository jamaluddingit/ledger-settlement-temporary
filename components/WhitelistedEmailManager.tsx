import React, { useState, useEffect } from 'react';
import { 
  Mail, Plus, Trash2, CheckCircle2, XCircle, 
  RefreshCw, Copy, Sparkles, ShieldCheck, Search
} from 'lucide-react';
import { supabase, isSupabaseConfigured, getAuthHeaders } from '../lib/supabase';
import { toBengaliDigits } from '../utils/numberUtils';

export const WhitelistedEmailManager: React.FC = () => {
  const [emails, setEmails] = useState<string[]>([]);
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
  const [loading, setLoading] = useState(true);
  const [newEmailInput, setNewEmailInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    loadWhitelistedEmails();
    loadAuditRegisterEmails();

    const handleAuditRegUpdate = (e: Event) => {
      const detail = (e as CustomEvent<string[]>).detail;
      if (Array.isArray(detail)) {
        setAuditRegisterEmails(detail);
      }
    };
    window.addEventListener('audit-register-emails-updated', handleAuditRegUpdate);
    return () => window.removeEventListener('audit-register-emails-updated', handleAuditRegUpdate);
  }, []);

  const loadAuditRegisterEmails = async () => {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from('settlement_entries')
          .select('*')
          .eq('id', 'doc_audit_register_emails')
          .maybeSingle();

        if (!error && data && data.content !== undefined && data.content !== null) {
          let parsedList = data.content;
          if (typeof parsedList === 'string') {
            try { parsedList = JSON.parse(parsedList); } catch (e) { parsedList = null; }
          }
          if (Array.isArray(parsedList)) {
            const cleanList = Array.from(
              new Set(parsedList.map((e: unknown) => String(e).trim().toLowerCase()).filter(Boolean))
            );
            setAuditRegisterEmails(cleanList);
            localStorage.setItem('audit_doc_audit_register_emails', JSON.stringify(cleanList));
            return;
          }
        }
      } catch (err) {
        console.warn('Could not fetch doc_audit_register_emails from Supabase:', err);
      }
    }

    try {
      const res = await fetch('/api/admin/audit-register-emails?t=' + Date.now(), {
        cache: 'no-store',
        headers: await getAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.emails)) {
          const cleanList = Array.from(
            new Set(data.emails.map((e: unknown) => String(e).trim().toLowerCase()).filter(Boolean))
          );
          setAuditRegisterEmails(cleanList);
          localStorage.setItem('audit_doc_audit_register_emails', JSON.stringify(cleanList));
          return;
        }
      }
    } catch (e) {}
  };

  const syncAuditRegisterList = async (updated: string[]) => {
    const cleanList = Array.from(new Set(updated.map(e => e.trim().toLowerCase()).filter(Boolean)));
    localStorage.setItem('audit_doc_audit_register_emails', JSON.stringify(cleanList));
    window.dispatchEvent(new CustomEvent('audit-register-emails-updated', { detail: cleanList }));

    try {
      await fetch('/api/admin/audit-register-emails', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ emails: cleanList })
      });
    } catch (e) {}

    if (isSupabaseConfigured) {
      try {
        const { error } = await supabase
          .from('settlement_entries')
          .upsert({
            id: 'doc_audit_register_emails',
            content: JSON.stringify(cleanList),
            created_at: new Date().toISOString()
          });
        if (error) {
          await supabase
            .from('settlement_entries')
            .update({ content: JSON.stringify(cleanList) })
            .eq('id', 'doc_audit_register_emails');
        }
      } catch (err) {}
    }
  };

  const loadWhitelistedEmails = async () => {
    setLoading(true);

    // 1. Primary source of truth: Supabase settlement_entries ('doc_whitelisted_emails')
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from('settlement_entries')
          .select('*')
          .eq('id', 'doc_whitelisted_emails')
          .maybeSingle();

        if (!error && data && data.content !== undefined && data.content !== null) {
          let parsedList = data.content;
          if (typeof parsedList === 'string') {
            try { parsedList = JSON.parse(parsedList); } catch (e) { parsedList = null; }
          }
          if (Array.isArray(parsedList)) {
            const cleanList = Array.from(
              new Set(
                parsedList
                  .map((e: unknown) => String(e).trim().toLowerCase())
                  .filter(e => Boolean(e) && e !== 'approved.auditor@gmail.com')
              )
            );
            setEmails(cleanList);
            localStorage.setItem('audit_doc_whitelisted_emails', JSON.stringify(cleanList));
            setLoading(false);
            return;
          }
        }
      } catch (err) {
        console.warn('Could not fetch doc_whitelisted_emails from Supabase:', err);
      }
    }

    // 2. Fallback: server API
    try {
      const res = await fetch('/api/admin/whitelisted-emails?t=' + Date.now(), {
        cache: 'no-store',
        headers: await getAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.emails)) {
          const cleanList = Array.from(
            new Set(data.emails.map((e: unknown) => String(e).trim().toLowerCase()).filter(Boolean))
          );
          setEmails(cleanList);
          localStorage.setItem('audit_doc_whitelisted_emails', JSON.stringify(cleanList));
          setLoading(false);
          return;
        }
      }
    } catch (e) {
      console.warn('Failed to load whitelisted emails from API:', e);
    }

    // 3. Fallback to LocalStorage
    try {
      const saved = localStorage.getItem('audit_doc_whitelisted_emails');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setEmails(parsed);
          setLoading(false);
          return;
        }
      }
    } catch (e) {}

    setEmails([]);
    setLoading(false);
  };

  const syncWhitelistedList = async (updated: string[]) => {
    localStorage.setItem('audit_doc_whitelisted_emails', JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('whitelisted-emails-updated', { detail: updated }));

    try {
      await fetch('/api/admin/whitelisted-emails', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ emails: updated })
      });
    } catch (e) {}

    if (isSupabaseConfigured) {
      try {
        const { error } = await supabase
          .from('settlement_entries')
          .upsert({
            id: 'doc_whitelisted_emails',
            content: JSON.stringify(updated),
            created_at: new Date().toISOString()
          });
        if (error) {
          await supabase
            .from('settlement_entries')
            .update({ content: JSON.stringify(updated) })
            .eq('id', 'doc_whitelisted_emails');
        }
      } catch (err) {}
    }
  };

  const handleAddEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = (newEmailInput || '').trim().toLowerCase();

    if (!cleanEmail) {
      setStatusMessage({ type: 'error', text: 'দয়া করে একটি সঠিক জিমেইল আইডি লিখুন।' });
      return;
    }

    if (!cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setStatusMessage({ type: 'error', text: 'ইমেইলের বিন্যাস সঠিক নয়! যেমন: name@gmail.com' });
      return;
    }

    if (emails.some(e => e.toLowerCase() === cleanEmail)) {
      setStatusMessage({ type: 'error', text: 'এই জিমেইল আইডিটি ইতোমধ্যেই অনুমোদিত তালিকায় রয়েছে!' });
      return;
    }

    const updated = Array.from(new Set([cleanEmail, ...emails.map(em => em.trim().toLowerCase()).filter(Boolean)]));
    setEmails(updated);
    setNewEmailInput('');
    await syncWhitelistedList(updated);

    setStatusMessage({ type: 'success', text: `সাফল্যের সাথে জিমেইল আইডি "${cleanEmail}" অনুমোদন করা হয়েছে!` });
    setTimeout(() => setStatusMessage(null), 4000);
  };

  const handleToggleAuditRegister = async (targetEmail: string) => {
    const clean = targetEmail.trim().toLowerCase();
    const isCurrentlyEnabled = auditRegisterEmails.some(e => e.toLowerCase() === clean);
    const updated = isCurrentlyEnabled
      ? auditRegisterEmails.filter(e => e.toLowerCase() !== clean)
      : Array.from(new Set([...auditRegisterEmails, clean]));

    setAuditRegisterEmails(updated);
    await syncAuditRegisterList(updated);

    setStatusMessage({
      type: 'success',
      text: isCurrentlyEnabled
        ? `"${clean}"-এর জন্য অডিট রেজিস্টার সুবিধা বন্ধ করা হয়েছে।`
        : `"${clean}"-এর জন্য অডিট রেজিস্টার সুবিধা চালু করা হয়েছে!`
    });
    setTimeout(() => setStatusMessage(null), 3500);
  };

  const handleRemoveEmail = async (emailToRemove: string) => {
    if (!confirm(`আপনি কি সত্যিই "${emailToRemove}" জিমেইল আইডিটির অনুমোদন বাতিল করতে চান?`)) {
      return;
    }

    const cleanRemove = emailToRemove.trim().toLowerCase();
    const updated = emails.filter(e => e.toLowerCase() !== cleanRemove);
    setEmails(updated);
    await syncWhitelistedList(updated);

    if (auditRegisterEmails.some(e => e.toLowerCase() === cleanRemove)) {
      const updatedReg = auditRegisterEmails.filter(e => e.toLowerCase() !== cleanRemove);
      setAuditRegisterEmails(updatedReg);
      await syncAuditRegisterList(updatedReg);
    }

    setStatusMessage({ type: 'success', text: `"${emailToRemove}" আইডিটির অনুমোদন বাতিল করা হয়েছে।` });
    setTimeout(() => setStatusMessage(null), 3000);
  };

  const handleCopy = (emailStr: string) => {
    navigator.clipboard.writeText(emailStr);
    setCopiedEmail(emailStr);
    setTimeout(() => setCopiedEmail(null), 2000);
  };

  const filteredEmails = emails.filter(e => 
    e.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="p-5 md:p-6 bg-gradient-to-r from-slate-900 via-emerald-950 to-slate-900 rounded-2xl text-white shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 p-8 text-white/5 pointer-events-none">
          <Mail size={160} />
        </div>
        <div className="relative z-10 space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-emerald-400/20 text-emerald-300 border border-emerald-400/30 rounded-full text-xs font-black tracking-wider uppercase">
            <ShieldCheck size={14} /> জিমেইল আইডি অনুমোদন প্যানেল
          </div>
          <h2 className="text-xl md:text-2xl font-black text-white">
            অনুমোদিত জিমেইল আইডি ব্যবস্থাপনা
          </h2>
          <p className="text-slate-300 text-xs md:text-sm max-w-2xl leading-relaxed">
            এখানে এডমিন যেসব জিমেইল আইডি ইনপুট দিয়ে অনুমোদন দিবেন, ব্যবহারকারী অডিট ক্রাইটেরিয়া অংশে গিয়ে কেবল ঐ জিমেইল আইডি ইনপুট দিলেই অডিট ক্রাইটেরিয়ার সকল নথি উন্মুক্তভাবে দেখতে পাবেন।
          </p>
        </div>
      </div>

      {statusMessage && (
        <div className={`p-4 rounded-xl text-xs md:text-sm font-bold flex items-center gap-2 shadow-sm border ${
          statusMessage.type === 'success' 
            ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
            : 'bg-rose-50 text-rose-800 border-rose-200'
        }`}>
          {statusMessage.type === 'success' ? <CheckCircle2 size={18} className="text-emerald-600 shrink-0" /> : <XCircle size={18} className="text-rose-600 shrink-0" />}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Add New Email Box */}
      <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2 text-slate-800 font-black text-sm">
            <Plus className="text-emerald-600" size={18} />
            <span>নতুন জিমেইল আইডি অনুমোদন দিন</span>
          </div>
          <span className="text-xs font-bold text-slate-400">
            এডমিন এক্সেস পাওয়ার সুবিধা
          </span>
        </div>

        <form onSubmit={handleAddEmail} className="flex flex-col md:flex-row gap-3">
          <div className="flex-1">
            <label className="block text-xs font-bold text-slate-600 mb-1">
              ব্যবহারকারীর জিমেইল আইডি (Gmail ID):
            </label>
            <input
              type="email"
              required
              value={newEmailInput}
              onChange={(e) => setNewEmailInput(e.target.value)}
              placeholder="যেমন: auditor.user@gmail.com"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800 outline-none focus:bg-white focus:border-emerald-500 transition-all"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              className="w-full md:w-auto px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 shrink-0 cursor-pointer"
            >
              <CheckCircle2 size={16} />
              <span>আইডি অনুমোদন দিন</span>
            </button>
          </div>
        </form>
      </div>

      {/* Whitelisted Emails List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden space-y-3">
        <div className="p-4 bg-slate-50/80 border-b border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-slate-800 font-black text-sm">
            <Mail size={18} className="text-emerald-600" />
            <span>অনুমোদিত জিমেইল তালিকাসমূহ ({toBengaliDigits(emails.length.toString())} টি)</span>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder="খুঁজুন..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-emerald-500 w-44"
              />
            </div>

            <button
              onClick={() => {
                loadWhitelistedEmails();
                loadAuditRegisterEmails();
              }}
              className="p-1.5 text-slate-500 hover:text-emerald-600 rounded-lg hover:bg-slate-100 transition-all cursor-pointer"
              title="রিফ্রেশ করুন"
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-slate-400 text-xs font-bold">
            লোড হচ্ছে...
          </div>
        ) : filteredEmails.length === 0 ? (
          <div className="p-8 text-center text-slate-400 text-xs font-bold space-y-2">
            <Mail size={32} className="mx-auto text-slate-300" />
            <p>কোনো জিমেইল আইডি পাওয়া যায়নি। উপরের ফরম থেকে জিমেইল আইডি যুক্ত করুন।</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100/70 text-slate-600 font-black border-b border-slate-200 uppercase tracking-wider">
                <tr>
                  <th className="p-3.5 pl-4">অনুমোদিত জিমেইল আইডি</th>
                  <th className="p-3.5">স্ট্যাটাস</th>
                  <th className="p-3.5 text-center">অডিট রেজিস্টার অনুমতি</th>
                  <th className="p-3.5 text-right pr-4">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {filteredEmails.map((email, idx) => {
                  const isAuditRegisterAllowed = auditRegisterEmails.some(e => e.toLowerCase() === email.toLowerCase());
                  return (
                  <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                    <td className="p-3.5 pl-4">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-emerald-800 bg-emerald-50 border border-emerald-200/80 px-2.5 py-1 rounded-lg text-xs">
                          {email}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy(email)}
                          className="p-1 text-slate-400 hover:text-emerald-600 rounded transition-all cursor-pointer"
                          title="কপি করুন"
                        >
                          {copiedEmail === email ? <CheckCircle2 size={14} className="text-emerald-600" /> : <Copy size={14} />}
                        </button>
                      </div>
                    </td>

                    <td className="p-3.5">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                        <CheckCircle2 size={12} /> অনুমোদিত (Whitelisted)
                      </span>
                    </td>

                    <td className="p-3.5">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleAuditRegister(email)}
                          className={`relative inline-flex h-7 w-[58px] shrink-0 cursor-pointer items-center rounded-full border-2 border-[#1c1c1c] overflow-hidden transition-all duration-300 select-none focus:outline-none ${
                            isAuditRegisterAllowed
                              ? 'bg-gradient-to-r from-[#2ebd59] to-[#39db39] shadow-[inset_0_2px_4px_rgba(0,0,0,0.35)]'
                              : 'bg-gradient-to-r from-slate-400 to-slate-500 shadow-[inset_0_2px_4px_rgba(0,0,0,0.25)]'
                          }`}
                          title={isAuditRegisterAllowed ? `${email}-এর জন্য অডিট রেজিস্টার চালু আছে (বন্ধ করতে ক্লিক করুন)` : `${email}-এর জন্য অডিট রেজিস্টার চালু করুন`}
                        >
                          {isAuditRegisterAllowed ? (
                            <span className="ml-auto mr-2 text-white text-[9px] font-black tracking-wider select-none">ON</span>
                          ) : (
                            <span className="ml-2 mr-auto text-white text-[9px] font-black tracking-wider select-none">OFF</span>
                          )}
                          <span
                            className="absolute h-5 w-5 rounded-full bg-gradient-to-b from-[#404040] to-[#1e1e1e] border border-[#0d0d0d] shadow-md transition-all duration-300 ease-out"
                            style={{ left: isAuditRegisterAllowed ? '2px' : '32px' }}
                          />
                        </button>
                      </div>
                    </td>

                    <td className="p-3.5 text-right pr-4">
                      <button
                        onClick={() => handleRemoveEmail(email)}
                        className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ml-auto cursor-pointer"
                        title="অনুমোদন বাতিল করুন"
                      >
                        <Trash2 size={14} />
                        <span>বাতিল করুন</span>
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
