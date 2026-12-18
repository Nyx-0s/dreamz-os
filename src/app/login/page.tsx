'use client';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { BackgroundScene } from '@/components/background-scene';
import { PassportEmblem } from '@/components/passport-emblem';
import { SoundToggle } from '@/components/sound-toggle';
import { playCoverOpen } from '@/lib/sound';

/** The sections waiting behind the bookmarks once the holder signs in. */
const SECTIONS: [short: string, label: string][] = [
  ['HQ', 'Dashboard'],
  ['CRM', 'Leads & Cases'],
  ['HR', 'HRMS'],
  ['FIN', 'Finance'],
  ['RPT', 'Reports'],
  ['SET', 'Settings'],
];

/** Keep in sync with the cover transition duration in globals.css (.lp-cover). */
const OPEN_MS = 1050;

export default function LoginPage() {
  const router = useRouter();
  // Seeded demo credentials are only prefilled in local development — never on the live site.
  const isDev = process.env.NODE_ENV === 'development';
  const [email, setEmail] = useState(isDev ? 'system.admin@dreams.local' : '');
  const [password, setPassword] = useState(isDev ? 'Password@123' : '');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [bookOpen, setBookOpen] = useState(false);
  const [settled, setSettled] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  // Small screens show the identity page straight away (there is no room to swing the cover).
  useEffect(() => {
    try {
      if (window.matchMedia('(max-width: 1099px)').matches) {
        setBookOpen(true);
        setSettled(true);
      }
    } catch {
      /* ignore */
    }
  }, []);

  // While the passport is closed the identity page is inert, so keyboard focus stays on the cover.
  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    try {
      (el as any).inert = !bookOpen;
    } catch {
      /* older browsers: the closed cover still blocks pointer input visually */
    }
    if (bookOpen) el.removeAttribute('aria-hidden');
    else el.setAttribute('aria-hidden', 'true');
  }, [bookOpen]);

  useEffect(() => {
    if (!bookOpen) {
      setSettled(false);
      return;
    }
    const t = window.setTimeout(() => setSettled(true), OPEN_MS);
    return () => window.clearTimeout(t);
  }, [bookOpen]);

  // Move the caret into the first field once the cover has landed.
  useEffect(() => {
    if (!settled) return;
    let reduce = false;
    try {
      reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      /* ignore */
    }
    const t = window.setTimeout(() => emailRef.current?.focus({ preventScroll: true }), reduce ? 0 : 120);
    return () => window.clearTimeout(t);
  }, [settled]);

  const openBook = useCallback(() => {
    if (bookOpen) return;
    playCoverOpen();
    setBookOpen(true);
  }, [bookOpen]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading || signingIn) return;
    setLoading(true);
    setError('');
    const res = await signIn('credentials', { email, password, redirect: false });
    if (!res || res.error) {
      setLoading(false);
      setError('Invalid credentials. Access denied.');
      return;
    }
    setSigningIn(true);
    // The app shell flips a page when the route changes: tell it which "page" we are leaving.
    try {
      sessionStorage.setItem('dp_prev_path', '/login');
    } catch {
      /* ignore */
    }
    window.setTimeout(() => {
      router.push('/dashboard');
      router.refresh();
    }, 720);
  }

  return (
    <div className="lp-screen">
      <BackgroundScene />
      <SoundToggle className="lp-sound-toggle" />

      <main className={`lp-stage${signingIn ? ' is-signing-in' : ''}${bookOpen ? ' is-open' : ' is-closed'}`}>
        <div className={`lp-book${bookOpen ? ' is-open' : ' is-closed'}${settled ? ' is-settled' : ''}`} data-open={bookOpen ? 'true' : 'false'}>
          {/* Left half of the open spread — the inside of the front cover (endpaper). */}
          <div className="lp-inside-cover" aria-hidden="true" />

          {/* Page block peeking out on the right while the passport is closed. */}
          <div className="lp-pageblock" aria-hidden="true" />

          {/* The closed cover. It sits over the identity page and swings open to the left on its hinge. */}
          <div className={`lp-cover${bookOpen ? ' is-open' : ''}`}>
            <div className="lp-cover-face lp-cover-front">
              <button
                type="button"
                className="lp-cover-btn"
                onClick={openBook}
                aria-hidden={bookOpen}
                tabIndex={bookOpen ? -1 : 0}
                aria-label="Open passport to sign in"
              >
                <span className="lp-cover-leather" aria-hidden="true" />
                <span className="lp-cover-guilloche" aria-hidden="true" />
                <span className="lp-cover-frame" aria-hidden="true" />
                <span className="lp-cover-spine" aria-hidden="true" />
                <span className="lp-cover-pages" aria-hidden="true" />
                <span className="lp-cover-content">
                  <span className="lp-cover-crest">
                    <PassportEmblem size={122} />
                  </span>
                  <span className="lp-cover-org">DREAMZ POWER</span>
                  <span className="lp-cover-rule" aria-hidden="true" />
                  <span className="lp-cover-word">PASSPORT</span>
                  <span className="lp-cover-kind">OPERATING SYSTEM · OFFICIAL ACCESS</span>
                  <span className="lp-cover-place">ROHTAK • HARYANA • INDIA</span>
                  <span className="lp-cover-bio" aria-hidden="true">
                    <span className="lp-chip" />
                    <span>BIOMETRIC E-PASSPORT</span>
                  </span>
                  <span className="lp-cover-foot">
                    <span className="lp-cover-serial">DP-OS-ROH-0001</span>
                    <span className="lp-cover-cta">
                      Open passport <span aria-hidden="true">→</span>
                    </span>
                  </span>
                </span>
              </button>
            </div>

            <div className="lp-cover-face lp-cover-back" aria-hidden={!bookOpen}>
              <div className="lp-endpaper">
                <div className="lp-endpaper-guilloche" aria-hidden="true" />
                <div className="lp-endpaper-frame" aria-hidden="true" />
                <div className="lp-endpaper-inner">
                  <PassportEmblem size={104} />
                  <div className="lp-endpaper-title">DREAMZ POWER</div>
                  <div className="lp-endpaper-sub">OFFICIAL OPERATING PASSPORT</div>
                  <div className="lp-endpaper-rule" aria-hidden="true" />
                  <p className="lp-endpaper-text">
                    This passport is the property of Dreamz Power, Rohtak. It admits the holder to Dreamz OS and to every approved vertical —
                    Immigration, Language Academy, MBBS Abroad, Education, Foundation and Infra Solutions.
                  </p>
                  <p className="lp-endpaper-text lp-endpaper-small">
                    If found, return to Rohtak HQ. The holder must present valid credentials on the Identity Check page to continue.
                  </p>
                  <div className="lp-endpaper-foot">ROHTAK • HARYANA • INDIA · DP-OS-ROH-0001</div>
                </div>
              </div>
            </div>
          </div>

          {/* Right half of the spread — Identity Check (the sign-in form). */}
          <div ref={pageRef} className="lp-page passport-page-paper login-page-paper">
            <div className="passport-page-header">
              <div>
                <div className="passport-micro">DREAMZ POWER / OFFICIAL RECORD</div>
                <div className="passport-page-title">Identity Check</div>
              </div>
              <div className="passport-page-no">PAGE 01</div>
            </div>

            <div className="passport-watermark">DREAMZ POWER</div>

            <div className="login-page-content">
              <div className="lp-stamp-row">
                <div className="login-visa-stamp">
                  <div className="login-visa-stamp-inner">
                    <div style={{ fontSize: 9, letterSpacing: '0.2em', fontWeight: 800 }}>DREAMZ OS</div>
                    <div style={{ fontSize: 22, fontWeight: 900, lineHeight: 1, margin: '6px 0' }}>ENTRY</div>
                    <div style={{ fontSize: 7.5, letterSpacing: '0.14em' }}>AUTHORIZED PERSONNEL ONLY</div>
                  </div>
                </div>
                <div className="passport-meta-block">
                  <div className="passport-meta-row"><span>TYPE</span><strong>OP</strong></div>
                  <div className="passport-meta-row"><span>COUNTRY</span><strong>IND</strong></div>
                  <div className="passport-meta-row"><span>OFFICE</span><strong>ROHTAK</strong></div>
                  <div className="passport-meta-row"><span>STATUS</span><strong>ACTIVE</strong></div>
                </div>
              </div>

              <div className="login-form-wrap">
                <div className="login-field-label">SIGN IN TO CONTINUE</div>
                <p className="login-instruction">Present your credentials to access the operating passport.</p>

                <form onSubmit={onSubmit} className="lp-form" noValidate={false}>
                  <div>
                    <label className="passport-field-label" htmlFor="lp-email">Email address</label>
                    <input
                      id="lp-email"
                      ref={emailRef}
                      className="passport-input"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      autoComplete="email"
                      placeholder="you@dreamzpower.xyz"
                    />
                  </div>
                  <div>
                    <label className="passport-field-label" htmlFor="lp-password">Password</label>
                    <input
                      id="lp-password"
                      className="passport-input"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      autoComplete="current-password"
                      placeholder="••••••••••••"
                    />
                  </div>
                  {error && (
                    <div className="passport-error" role="alert">
                      {error}
                    </div>
                  )}
                  <button className="passport-submit" disabled={loading || signingIn}>
                    {signingIn ? 'STAMPING ENTRY…' : loading ? 'VERIFYING…' : 'OPEN PASSPORT →'}
                  </button>
                </form>

                <div className="passport-mrz" aria-hidden="true">
                  <div>P&lt;DREAMZOS&lt;&lt;AUTHORIZED&lt;&lt;USER&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</div>
                  <div>DP0001&lt;&lt;&lt;0DZO2601010&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;00</div>
                </div>
                {isDev && <p className="login-dev-note">Local dev only: system.admin@dreams.local / Password@123</p>}
              </div>
            </div>
          </div>

          {/* Bookmarks on the right edge: the sections inside, locked until sign-in. */}
          <nav className={`lp-tabs${bookOpen ? ' is-open' : ''}`} aria-label="Sections inside the passport">
            {SECTIONS.map(([short, label], i) => (
              <span
                key={short}
                className="lp-tab"
                style={{ top: `${40 + i * 40}px`, transitionDelay: bookOpen ? `${620 + i * 55}ms` : '0ms' }}
                title={`${label} — sign in to unlock`}
              >
                <span className="lp-tab-dot" aria-hidden="true" />
                <span className="lp-tab-short">{short}</span>
                <span className="lp-tab-label">
                  {label} <span className="lp-tab-lock" aria-hidden="true">· locked</span>
                </span>
              </span>
            ))}
            <span className={`lp-tabs-note${bookOpen ? ' is-open' : ''}`} aria-hidden="true">SIGN IN TO UNLOCK</span>
          </nav>
        </div>

        <p className={`lp-hint${bookOpen ? ' is-hidden' : ''}`} aria-hidden={bookOpen}>
          Passport closed — click the cover to open it
        </p>
      </main>
    </div>
  );
}
