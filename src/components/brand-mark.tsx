'use client';
import { useState } from 'react';

/**
 * Dreamz Power logo mark. Drop the logo image at `public/brand/logo.png` and it is used
 * everywhere the old "DP" monogram appeared (login passport, sidebar cover emblem, page-flip
 * watermark). Until the file exists the component falls back to the "DP" text so nothing breaks.
 */
export const BRAND_LOGO_SRC = '/brand/logo.png';

export function BrandMark({ size = 48, fallback = 'DP', className = '' }: { size?: number; fallback?: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span
        aria-hidden="true"
        className={className}
        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: size, height: size, fontSize: Math.round(size * 0.42), fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1 }}
      >
        {fallback}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={BRAND_LOGO_SRC}
      alt="Dreamz Power"
      width={size}
      height={size}
      className={className}
      style={{ width: size, height: size, objectFit: 'contain' }}
      onError={() => setFailed(true)}
    />
  );
}
