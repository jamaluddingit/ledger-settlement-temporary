import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Clock } from 'lucide-react';

interface UploaderPendingCelebrationProps {
  docTitle?: string | null;
  onClose: () => void;
}

interface CelebrationParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rotation: number;
  vRot: number;
  color: string;
  shape: 'bubble' | 'confetti';
  opacity: number;
  swayOffset: number;
  swaySpeed: number;
}

const CELEBRATION_COLORS = [
  '#38BDF8', // sky blue
  '#34D399', // mint emerald
  '#FBBF24', // sunny yellow
  '#F472B6', // coral pink
  '#A78BFA', // soft violet
  '#FB923C'  // warm orange
];

export const UploaderPendingCelebration: React.FC<UploaderPendingCelebrationProps> = ({
  docTitle,
  onClose
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState<'enter' | 'visible' | 'fading'>('enter');
  const closedRef = useRef(false);

  const triggerFadeAndClose = () => {
    if (closedRef.current) return;
    closedRef.current = true;
    setPhase('fading');
    window.setTimeout(() => {
      onClose();
    }, 700);
  };

  useEffect(() => {
    const enterTimer = window.setTimeout(() => {
      setPhase((prev) => (prev === 'enter' ? 'visible' : prev));
    }, 30);

    const fadeStartTimer = window.setTimeout(() => {
      triggerFadeAndClose();
    }, 4300);

    return () => {
      window.clearTimeout(enterTimer);
      window.clearTimeout(fadeStartTimer);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const centerX = width / 2;
    const spreadWidth = Math.min(width * 0.86, 680);

    const particles: CelebrationParticle[] = Array.from({ length: 78 }, (_, idx) => {
      const isBubble = idx % 3 === 0;
      const startFromTop = idx < 52;
      return {
        x: centerX + (Math.random() - 0.5) * spreadWidth,
        y: startFromTop
          ? -20 - Math.random() * (height * 0.45)
          : height * 0.12 + Math.random() * (height * 0.35),
        vx: (Math.random() - 0.5) * 1.1,
        vy: isBubble ? 1.05 + Math.random() * 1.35 : 1.35 + Math.random() * 1.75,
        size: isBubble ? 4 + Math.random() * 5.5 : 5 + Math.random() * 5.5,
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.08,
        color: CELEBRATION_COLORS[idx % CELEBRATION_COLORS.length],
        shape: isBubble ? 'bubble' : 'confetti',
        opacity: 0.72 + Math.random() * 0.28,
        swayOffset: Math.random() * Math.PI * 2,
        swaySpeed: 0.02 + Math.random() * 0.025
      };
    });

    if (prefersReducedMotion) {
      ctx.clearRect(0, 0, width, height);
      particles.slice(0, 32).forEach((p) => {
        ctx.save();
        ctx.globalAlpha = p.opacity * 0.75;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, Math.max(40, Math.min(height - 40, p.y + height * 0.28)), p.size * 0.75, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
      return () => {
        window.removeEventListener('resize', resize);
      };
    }

    let rafId = 0;
    let tick = 0;

    const renderFrame = () => {
      tick += 1;
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const sway = Math.sin(tick * p.swaySpeed + p.swayOffset) * 0.55;
        p.x += p.vx + sway;
        p.y += p.vy;
        p.rotation += p.vRot;

        if (p.y > height + 24) {
          p.y = -18 - Math.random() * 60;
          p.x = width / 2 + (Math.random() - 0.5) * Math.min(width * 0.86, 680);
        }

        ctx.save();
        ctx.globalAlpha = p.opacity;
        ctx.fillStyle = p.color;
        ctx.translate(p.x, p.y);

        if (p.shape === 'bubble') {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.68, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.45)';
          ctx.beginPath();
          ctx.arc(-p.size * 0.2, -p.size * 0.2, p.size * 0.18, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.rotate(p.rotation);
          ctx.fillRect(-p.size * 0.65, -p.size * 0.28, p.size * 1.3, p.size * 0.56);
        }

        ctx.restore();
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const isVisible = phase === 'visible';

  return (
    <div
      role="status"
      aria-live="polite"
      onClick={triggerFadeAndClose}
      className={`fixed inset-0 z-[130] flex items-center justify-center p-4 transition-all duration-700 ease-out ${
        isVisible
          ? 'bg-slate-950/35 backdrop-blur-[2px] opacity-100 pointer-events-auto'
          : phase === 'enter'
          ? 'bg-slate-950/0 opacity-0 pointer-events-auto'
          : 'bg-slate-950/0 backdrop-blur-0 opacity-0 pointer-events-none'
      }`}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none"
      />

      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 w-full max-w-lg bg-white border-2 border-emerald-500 rounded-2xl shadow-2xl shadow-emerald-950/15 px-6 py-7 sm:px-8 sm:py-8 text-center space-y-4 transition-all duration-700 ease-out ${
          isVisible
            ? 'opacity-100 scale-100 translate-y-0'
            : phase === 'enter'
            ? 'opacity-0 scale-95 translate-y-3'
            : 'opacity-0 scale-95 -translate-y-2'
        }`}
      >
        {/* Top Circular Mint Check Badge */}
        <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shadow-inner">
          <Check size={28} strokeWidth={3} />
        </div>

        {/* Status Pill */}
        <div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-black">
            <Check size={12} strokeWidth={3} /> সফলভাবে এডমিনের কাছে প্রেরিত
          </span>
        </div>

        {/* Headline */}
        <h3 className="text-xl sm:text-2xl font-black text-slate-900 leading-snug">
          ডকুমেন্টটি এডমিনের অনুমোদনের অপেক্ষায় আছে!
        </h3>

        {/* Clear Explanation */}
        <p className="text-xs sm:text-sm font-medium text-slate-600 leading-relaxed max-w-md mx-auto">
          আপনার প্রেরিত ডকুমেন্টটি সফলভাবে এডমিনের কাছে পৌঁছে গেছে। এডমিন যাচাই করে অনুমোদন দিলে এটি মূল ভল্টে প্রকাশিত হবে।
        </p>

        {/* Inner Document Info Box */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-700 flex items-center justify-center gap-2">
          <Clock size={13} className="text-emerald-600 shrink-0" />
          <span className="truncate">
            {docTitle && docTitle.trim()
              ? `নথি: "${docTitle.trim()}" — এখন এডমিন অনুমোদনের অপেক্ষায়`
              : 'এডমিন অনুমোদন প্যানেলে সফলভাবে জমা হয়েছে'}
          </span>
        </div>

        {/* Dismiss CTA */}
        <div className="pt-1">
          <button
            type="button"
            onClick={triggerFadeAndClose}
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-lg shadow-emerald-600/20 transition-all cursor-pointer active:scale-95"
          >
            <span>ঠিক আছে</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};
