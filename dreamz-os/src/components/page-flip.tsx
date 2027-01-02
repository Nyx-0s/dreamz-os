'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { playPageFlip } from '@/lib/sound';
import { BrandMark } from '@/components/brand-mark';

export function PageFlip() {
  const pathname = usePathname();
  const [flipping, setFlipping] = useState(false);
  const [key, setKey] = useState(0);

  useEffect(() => {
    const prev = sessionStorage.getItem('dp_prev_path');
    sessionStorage.setItem('dp_prev_path', pathname);
    // flip on route change (not first ever load in this tab)
    if (prev && prev !== pathname) {
      setKey((k) => k + 1);
      setFlipping(true);
      playPageFlip();
      const t = setTimeout(() => setFlipping(false), 520);
      return () => clearTimeout(t);
    }
  }, [pathname]);

  if (!flipping) return null;
  return (
    <div className="page-flip-overlay" aria-hidden="true">
      <div key={key} className="page-flip-sheet">
        <div className="page-flip-face page-flip-front">
          <div className="page-flip-texture" />
          <div className="page-flip-lines" />
          <div className="page-flip-stamp">DREAMZ POWER<br/><span>OFFICIAL RECORD</span></div>
          <div className="page-flip-corner" />
          <div className="page-flip-edge-shadow" />
        </div>
        <div className="page-flip-face page-flip-back">
          <div className="page-flip-texture" />
          <div className="page-flip-lines" />
          <div className="page-flip-watermark"><BrandMark size={120} /></div>
        </div>
      </div>
      <div key={'shadow-'+key} className="page-flip-moving-shadow" />
    </div>
  );
}
