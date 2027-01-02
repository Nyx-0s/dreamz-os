'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Tilt3D } from '@/components/tilt-3d';
import { BackgroundScene } from '@/components/background-scene';
import { PageFlip } from '@/components/page-flip';
import { GlobalSearch } from '@/components/global-search';
import { SoundToggle } from '@/components/sound-toggle';
import { PassportEmblem } from '@/components/passport-emblem';
import { BrandMark } from '@/components/brand-mark';
import { DesktopNotifications } from '@/components/desktop-notifications';

type NavItem = { href: string; label: string; short: string; need?: string[]; anyRole?: string[]; onlyRoles?: string[] };

const nav: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', short: 'HQ' },
  { href: '/workspace', label: 'Workspace', short: 'WRK' },
  { href: '/my-workspace', label: 'My Workspace', short: 'ME' },
  { href: '/leads', label: 'CRM', short: 'CRM', need: ['crm.*'] },
  { href: '/dedupe', label: 'Dedupe', short: 'DUP', need: ['crm.*'] },
  { href: '/sheets', label: 'Sheets', short: 'SHT' },
  { href: '/calls', label: 'Calls', short: 'CAL', need: ['calls.*', 'calls.read', 'calls.manage'] },
  { href: '/messages', label: 'Messages', short: 'MSG' },
  { href: '/notifications', label: 'Notifications', short: 'NTF' },
  { href: '/reports', label: 'Reports', short: 'RPT', need: ['reports.*'] },
  { href: '/pipelines', label: 'Pipelines', short: 'PIPE', need: ['pipelines.*'] },
  { href: '/immigration', label: 'Immigration', short: 'IMM', need: ['immigration.*'] },
  { href: '/academy', label: 'Academy', short: 'ACA', need: ['academy.*'] },
  { href: '/mbbs', label: 'MBBS', short: 'MBBS', need: ['mbbs.*'] },
  { href: '/education', label: 'Education', short: 'EDU', need: ['education.*'] },
  { href: '/infra', label: 'Infra', short: 'INF', need: ['infra.*'] },
  { href: '/foundation', label: 'Foundation', short: 'FND', need: ['foundation.*'] },
  { href: '/hrms', label: 'HRMS', short: 'HR', need: ['hrms.*'], anyRole: ['Team Leader', 'Operations Manager', 'HR Manager'] },
  { href: '/finance', label: 'Finance', short: 'FIN', need: ['finance.*'] },
  { href: '/inventory', label: 'Inventory', short: 'INV', need: ['inventory.*'] },
  { href: '/documents', label: 'Documents', short: 'DOC', need: ['documents.*'] },
  { href: '/legal', label: 'Legal', short: 'LEG', need: ['legal.*', 'admin.*'] },
  { href: '/audit', label: 'Audit Explorer', short: 'AUD', need: ['settings.*', 'admin.*'], anyRole: ['HR Manager'] },
  { href: '/employee-records', label: 'Employee Records', short: 'EMP', onlyRoles: ['Super Admin'] },
  { href: '/settings', label: 'Settings', short: 'SET' },
];

function hasPerm(user: { roles?: string[]; permissions?: string[] }, permission: string) {
  const roles = user.roles || [];
  const perms = user.permissions || [];
  if (roles.includes('Super Admin')) return true;
  if (perms.includes('*') || perms.includes(permission)) return true;
  const [scope] = permission.split('.');
  return perms.includes(`${scope}.*`);
}

function visibleNav(user: { roles?: string[]; permissions?: string[] }) {
  const roles = user.roles || [];
  return nav.filter((item) => {
    if (item.onlyRoles) return item.onlyRoles.some((r) => roles.includes(r));
    const byPerm = !item.need || item.need.some((p) => hasPerm(user, p));
    const byRole = !!item.anyRole && item.anyRole.some((r) => roles.includes(r));
    return byPerm || byRole;
  });
}

export function AppShell({ children, user }: { children: React.ReactNode; user: { name?: string | null; email?: string | null; roles?: string[]; permissions?: string[] } }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const indexButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const items = useMemo(() => visibleNav(user), [user]);
  const active = items.find((n) => pathname === n.href || pathname.startsWith(n.href + '/')) || items[0] || nav[0];
  const pageNo = Math.max(1, nav.findIndex((n) => n.href === active.href) + 1);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/notifications?unread=1').then((r) => (r.ok ? r.json() : null)).then((d) => { if (!cancelled && d) setUnread(Number(d.unreadCount || 0)); }).catch(() => {});
    return () => { cancelled = true; };
  }, [pathname]);

  useEffect(() => { setOpen(false); }, [pathname]);

  // Mobile passport index: lock page scroll while it is open, close on Escape, and
  // close automatically if the window grows back to the desktop layout.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('ps-index-open', open);
    if (!open) return () => { root.classList.remove('ps-index-open'); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        indexButtonRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    const focusTimer = window.setTimeout(() => drawerRef.current?.querySelector<HTMLElement>('[data-drawer-close]')?.focus(), 80);
    let mq: MediaQueryList | null = null;
    const onWide = () => { if (mq?.matches) setOpen(false); };
    try {
      mq = window.matchMedia('(min-width: 1101px)');
      mq.addEventListener('change', onWide);
    } catch { /* older browsers: no auto-close on resize */ }
    return () => {
      root.classList.remove('ps-index-open');
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      try { mq?.removeEventListener('change', onWide); } catch { /* ignore */ }
    };
  }, [open]);

  function closeIndex() {
    setOpen(false);
    indexButtonRef.current?.focus();
  }

  return (
    <div className="passport-root min-h-screen bg-[#0c1220] p-3 md:p-6 flex items-center justify-center relative overflow-hidden">
      <BackgroundScene />
      <Tilt3D />
      <DesktopNotifications />

      {/* Mobile top bar (shown ≤1100px; on desktop the passport cover holds this information). */}
      <header className="ps-mobilebar">
        <button
          ref={indexButtonRef}
          type="button"
          className="ps-bar-btn"
          onClick={() => setOpen(true)}
          aria-label={`Open passport index — ${items.length} sections`}
          aria-expanded={open}
          aria-controls="ps-index"
        >
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
        </button>
        <div className="ps-mobilebar-titles">
          <div className="ps-mobilebar-org">DREAMZ POWER · PASSPORT</div>
          <div className="ps-mobilebar-page">{active.label}</div>
        </div>
        <Link href="/notifications" className="ps-bar-btn" aria-label={`Notifications${unread > 0 ? ` (${unread} unread)` : ''}`}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 2 6H4c.5-.5 2-2 2-6Z" /><path d="M10 19a2 2 0 0 0 4 0" /></svg>
          {unread > 0 && <span className="ps-unread">{unread > 99 ? '99+' : unread}</span>}
        </Link>
      </header>

      <div className="passport-shell">
        <div className="passport-cover">
          <div className="passport-cover-stripe top" />
          <div className="passport-cover-stripe bottom" />
          <div className="passport-cover-inner">
            <div className="passport-cover-top">
              <div className="passport-emblem">
                <div className="passport-emblem-ring">
                  <div className="passport-emblem-core">
                    <BrandMark size={44} />
                  </div>
                </div>
              </div>
              <div className="passport-country">DREAMZ POWER</div>
              <div className="passport-title">PASSPORT</div>
              <div className="passport-sub">OPERATING SYSTEM / ROHTAK</div>
            </div>

            <div className="passport-id-card">
              <div className="passport-id-label">HOLDER</div>
              <div className="passport-id-name">{user.name || user.email}</div>
              <div className="passport-id-role">{(user.roles || []).join(' / ') || 'User'}</div>
              <div className="passport-id-meta">
                <span>STATUS: ACTIVE</span>
                <span>ID: {(user.email || '').split('@')[0]}</span>
              </div>
            </div>

            <div className="passport-cover-bottom">
              <div className="passport-stamp">AUTHORIZED<br />ACCESS</div>
              <div className="passport-mini-note">
                <div className="text-[9px] tracking-[0.2em] uppercase text-[#d8d8c8]">Current page</div>
                <div className="text-sm font-semibold text-[#f5f2d8] mt-1">{active.label}</div>
              </div>
              <button className="passport-signout" onClick={() => signOut({ callbackUrl: '/login' })}>Sign out</button>
            </div>
            <div className="passport-cover-footer">PROPERTY OF DREAMZ POWER • ROHTAK HQ</div>
          </div>
        </div>

        <div className="passport-spread">
          <div className="passport-page-left">
            <div className="passport-page-paper">
              <div className="passport-page-header">
                <div className="passport-hdr-title">
                  <div className="passport-micro">DREAMZ OS / OFFICIAL RECORD</div>
                  <div className="passport-page-title">{active.label}</div>
                </div>
                <div className="flex items-center gap-2 md:gap-3 passport-hdr-actions">
                  <GlobalSearch />
                  <Link href="/notifications" className="relative passport-search-btn passport-hdr-notify" title="Alerts" aria-label={`Notifications${unread > 0 ? ` (${unread} unread)` : ''}`}>
                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 2 6H4c.5-.5 2-2 2-6Z" /><path d="M10 19a2 2 0 0 0 4 0" /></svg><span className="hidden md:inline">Alerts</span>
                    {unread > 0 && <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#7a1f2d] text-white text-[10px] leading-[18px] text-center">{unread > 99 ? '99+' : unread}</span>}
                  </Link>
                  <SoundToggle className="passport-search-btn passport-hdr-sound" />
                  <Link href="/change-password" className="passport-search-btn passport-hdr-password hidden sm:inline-flex" title="Change password">Password</Link>
                  <div className="passport-page-no passport-hdr-page hidden sm:block">PAGE {String(pageNo).padStart(2, '0')}</div>
                </div>
              </div>
              <div className="passport-watermark">DREAMZ POWER</div>
              <PageFlip />
              <div key={pathname} className="passport-content page-content-settle">
                {children}
              </div>
            </div>
          </div>

          <div className="passport-bookmarks">
            <div className="passport-bookmarks-list">
              {items.map((item) => {
                const isActive = pathname === item.href || pathname.startsWith(item.href + '/');
                return (
                  <Link key={item.href} href={item.href} className={`passport-bookmark ${isActive ? 'active' : ''}`} aria-current={isActive ? 'page' : undefined}>
                    <span className="passport-bookmark-dot" />
                    <span className="passport-bookmark-label">{item.short}</span>
                    <span className="passport-bookmark-full">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Mobile passport index drawer (shown ≤1100px). */}
      <div id="ps-index" className={`ps-index${open ? ' open' : ''}`} role="dialog" aria-modal="true" aria-label="Passport index" aria-hidden={!open}>
        <button type="button" className="ps-index-backdrop" onClick={closeIndex} tabIndex={-1} aria-label="Close passport index" />
        <div className="ps-index-panel" ref={drawerRef}>
          <div className="ps-index-head">
            <PassportEmblem size={46} />
            <div className="ps-index-head-text">
              <div className="ps-index-org">DREAMZ POWER</div>
              <div className="ps-index-holder">{user.name || user.email}</div>
              <div className="ps-index-role">{(user.roles || []).join(' / ') || 'User'}</div>
            </div>
            <button type="button" className="ps-index-close" data-drawer-close onClick={closeIndex} aria-label="Close passport index">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </div>
          <nav className="ps-index-list" aria-label="Sections in the passport">
            {items.map((item) => {
              const isActive = pathname === item.href || pathname.startsWith(item.href + '/');
              return (
                <Link key={item.href} href={item.href} onClick={() => setOpen(false)} className={`ps-index-link${isActive ? ' active' : ''}`} aria-current={isActive ? 'page' : undefined}>
                  <span className="ps-index-code">{item.short}</span>
                  <span className="ps-index-label">{item.label}</span>
                </Link>
              );
            })}
          </nav>
          <div className="ps-index-foot">
            <Link href="/change-password" className="ps-index-foot-btn" onClick={() => setOpen(false)}>Change password</Link>
            <button type="button" className="ps-index-foot-btn ps-index-signout" onClick={() => signOut({ callbackUrl: '/login' })}>Sign out</button>
          </div>
        </div>
      </div>
    </div>
  );
}
