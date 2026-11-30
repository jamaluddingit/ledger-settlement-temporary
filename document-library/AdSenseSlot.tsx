import React, { useEffect, useRef } from 'react';

interface AdSenseSlotProps {
  enabled: boolean;
  clientId: string;
  slotId?: string;
  format?: 'auto' | 'fluid' | 'rectangle';
  label?: string;
  className?: string;
}

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

const VALID_CLIENT_RE = /^ca-pub-\d{10,20}$/;

const ensureAdSenseScript = (clientId: string) => {
  if (typeof document === 'undefined' || !VALID_CLIENT_RE.test(clientId)) return;
  const existing = document.querySelector<HTMLScriptElement>(
    `script[data-adsense-client="${clientId}"]`
  );
  if (existing) return;
  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.dataset.adsenseClient = clientId;
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(
    clientId
  )}`;
  document.head.appendChild(script);
};

export const AdSenseSlot: React.FC<AdSenseSlotProps> = ({
  enabled,
  clientId,
  slotId,
  format = 'auto',
  label = 'বিজ্ঞাপন (Sponsored)',
  className = ''
}) => {
  const pushedRef = useRef(false);
  const cleanClient = (clientId || '').trim();
  const cleanSlot = (slotId || '').trim();
  const isValidClient = VALID_CLIENT_RE.test(cleanClient);

  useEffect(() => {
    if (!enabled || !isValidClient) return;
    ensureAdSenseScript(cleanClient);

    if (!cleanSlot || pushedRef.current) return;
    try {
      window.adsbygoogle = window.adsbygoogle || [];
      window.adsbygoogle.push({});
      pushedRef.current = true;
    } catch {
      // AdSense script not loaded or adblocker active; ignore safely
    }
  }, [enabled, isValidClient, cleanClient, cleanSlot]);

  if (!enabled || !isValidClient) return null;

  // If Publisher ID is active for Auto Ads without a specific Slot ID, script loads cleanly without rendering empty boxes
  if (!cleanSlot) return null;

  return (
    <div
      className={`w-full rounded-2xl border border-slate-200/80 bg-white/90 px-4 py-3 text-center shadow-2xs ${className}`}
      aria-label="Sponsored advertisement"
    >
      <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase mb-1.5 select-none">
        {label}
      </div>
      <ins
        className="adsbygoogle block w-full overflow-hidden"
        style={{ display: 'block' }}
        data-ad-client={cleanClient}
        data-ad-slot={cleanSlot}
        data-ad-format={format}
        data-full-width-responsive="true"
      />
    </div>
  );
};

export default AdSenseSlot;
