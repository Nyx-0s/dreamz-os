'use client';
import { useId, useState } from 'react';

/**
 * Gilded crest used on the passport cover and preloader.
 * Pure inline SVG (no external assets); gradient ids are unique per instance.
 */
export function PassportEmblem({ size = 120, className = '' }: { size?: number; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gold = `url(#pe-g-${uid})`;
  const foil = `url(#pe-f-${uid})`;
  const [noLogo, setNoLogo] = useState(false);

  // Real logo (public/brand/logo.png) takes the place of the DP crest as soon as it is present.
  if (!noLogo) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src="/brand/logo.png"
        alt="Dreamz Power"
        width={size}
        height={size}
        className={className}
        style={{ width: size, height: size, objectFit: 'contain' }}
        onError={() => setNoLogo(true)}
      />
    );
  }

  return (
    <svg viewBox="0 0 200 200" width={size} height={size} className={className} aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`pe-g-${uid}`} cx="34%" cy="26%" r="82%">
          <stop offset="0%" stopColor="#fbf1cf" />
          <stop offset="34%" stopColor="#e6cd88" />
          <stop offset="68%" stopColor="#bf9c51" />
          <stop offset="100%" stopColor="#87682a" />
        </radialGradient>
        <linearGradient id={`pe-f-${uid}`} x1="0" y1="0" x2="0.7" y2="1">
          <stop offset="0%" stopColor="#fff6da" />
          <stop offset="30%" stopColor="#edd490" />
          <stop offset="55%" stopColor="#b48e45" />
          <stop offset="78%" stopColor="#f2e0ab" />
          <stop offset="100%" stopColor="#9c7836" />
        </linearGradient>
      </defs>

      {/* outer double ring with milled edge */}
      <circle cx="100" cy="100" r="95" fill="none" stroke={gold} strokeWidth="1" opacity="0.75" />
      <circle cx="100" cy="100" r="90" fill="none" stroke={gold} strokeWidth="2.2" />
      <circle cx="100" cy="100" r="83" fill="none" stroke={gold} strokeWidth="5" strokeDasharray="0.6 3.6" opacity="0.6" />
      <circle cx="100" cy="100" r="76" fill="none" stroke={gold} strokeWidth="1" opacity="0.8" />

      {/* globe grid */}
      <g stroke={gold} strokeWidth="0.8" fill="none" opacity="0.4">
        <circle cx="100" cy="100" r="60" />
        <ellipse cx="100" cy="100" rx="26" ry="60" />
        <ellipse cx="100" cy="100" rx="48" ry="60" />
        <path d="M40 100h120M52 72h96M52 128h96M66 50c10 9 15 31 15 50s-5 41-15 50M134 50c-10 9-15 31-15 50s5 41 15 50" />
      </g>

      {/* laurel-style arcs flanking the monogram */}
      <g stroke={gold} strokeWidth="2" fill="none" strokeLinecap="round" opacity="0.85">
        <path d="M62 142c-14-18-16-44-6-64" />
        <path d="M138 142c14-18 16-44 6-64" />
        <path d="M56 128c-3-6-4-11-4-17M144 128c3-6 4-11 4-17" opacity="0.7" />
      </g>

      {/* star accents */}
      <g fill={gold} opacity="0.9">
        <path d="M100 30l2.2 5.4 5.8.4-4.4 3.8 1.4 5.6-5-3.1-5 3.1 1.4-5.6-4.4-3.8 5.8-.4z" />
        <circle cx="100" cy="164" r="2" />
      </g>

      {/* monogram */}
      <text x="100" y="116" textAnchor="middle" fontFamily="Georgia, 'Times New Roman', serif" fontWeight="700" fontSize="52" letterSpacing="-1.5" fill={foil}>
        DP
      </text>
      <text x="100" y="141" textAnchor="middle" fontFamily="'IBM Plex Mono', ui-monospace, monospace" fontSize="7.6" letterSpacing="3.2" fill={gold}>
        DREAMZ POWER
      </text>
      <text x="100" y="154" textAnchor="middle" fontFamily="'IBM Plex Mono', ui-monospace, monospace" fontSize="5.6" letterSpacing="2.4" fill={gold} opacity="0.8">
        ROHTAK · INDIA
      </text>
    </svg>
  );
}
