'use client';
import { useEffect, useState } from 'react';
import { PassportEmblem } from '@/components/passport-emblem';

type Phase = 'active' | 'leaving' | 'done';

/**
 * Short opening preloader: a 3D passport revolves once for ~1 second, then the
 * overlay dissolves to reveal the app. It runs on every full page load on larger
 * screens (where the 3D effect is visible), and is skipped entirely for
 * reduced-motion users and on small screens.
 */
export function PassportPreloader() {
  const [phase, setPhase] = useState<Phase>('active');

  useEffect(() => {
    let skip = false;
    try {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const desktop = window.matchMedia('(min-width: 900px) and (min-height: 560px)').matches;
      skip = reduce || !desktop;
    } catch {
      skip = false;
    }
    if (skip) {
      setPhase('done');
      return;
    }

    const root = document.documentElement;
    root.classList.add('dp-preloading');
    const HOLD_MS = 1000; // one revolution
    const FADE_MS = 520; // dissolve into the app
    const t1 = window.setTimeout(() => setPhase('leaving'), HOLD_MS);
    const t2 = window.setTimeout(() => {
      setPhase('done');
      root.classList.remove('dp-preloading');
    }, HOLD_MS + FADE_MS);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      root.classList.remove('dp-preloading');
    };
  }, []);

  if (phase === 'done') return null;

  return (
    <div
      className={`dp-preloader${phase === 'leaving' ? ' is-leaving' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="Opening the Dreamz OS passport"
    >
      <div className="dp-preloader-stage" aria-hidden="true">
        <div className="dp-preloader-book">
          <div className="dp-pf dp-pf-front">
            <div className="dp-pf-leather" />
            <div className="dp-pf-frame" />
            <div className="dp-pf-spine" />
            <div className="dp-pf-content">
              <PassportEmblem size={82} />
              <div className="dp-pf-org">DREAMZ POWER</div>
              <div className="dp-pf-word">PASSPORT</div>
              <div className="dp-pf-sub">OPERATING SYSTEM</div>
            </div>
          </div>
          <div className="dp-pf dp-pf-back">
            <div className="dp-pf-leather dp-pf-leather-back" />
            <div className="dp-pf-frame" />
            <div className="dp-pf-content">
              <PassportEmblem size={62} />
              <div className="dp-pf-sub">DREAMZ POWER</div>
              <div className="dp-pf-serial">DP-OS-ROH-0001</div>
            </div>
          </div>
          <div className="dp-pf dp-pf-edge dp-pf-right" aria-hidden="true" />
          <div className="dp-pf dp-pf-edge dp-pf-left" aria-hidden="true" />
          <div className="dp-pf dp-pf-edge dp-pf-top" aria-hidden="true" />
          <div className="dp-pf dp-pf-edge dp-pf-bottom" aria-hidden="true" />
        </div>
        <div className="dp-preloader-shadow" aria-hidden="true" />
      </div>
      <div className="dp-preloader-caption" aria-hidden="true">
        <span className="dp-preloader-line" />
        <span>OPENING OFFICIAL PASSPORT</span>
        <span className="dp-preloader-line" />
      </div>
    </div>
  );
}
