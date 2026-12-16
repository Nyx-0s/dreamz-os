'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useEffect, useState } from 'react';
import { Tilt3D } from '@/components/tilt-3d';
import { BackgroundScene } from '@/components/background-scene';
import { PageFlip } from '@/components/page-flip';
import { GlobalSearch } from '@/components/global-search';

const nav = [
  { href: '/dashboard', label: 'Dashboard', short: 'HQ' },
  { href: '/workspace', label: 'Workspace', short: 'WRK' },
  { href: '/my-workspace', label: 'My Workspace', short: 'ME' },
  { href: '/leads', label: 'CRM', short: 'CRM' },
  { href: '/dedupe', label: 'Dedupe', short: 'DUP' },
  { href: '/calls', label: 'Calls', short: 'CAL' },
  { href: '/messages', label: 'Messages', short: 'MSG' },
  { href: '/notifications', label: 'Notifications', short: 'NTF' },
  { href: '/reports', label: 'Reports', short: 'RPT' },
  { href: '/pipelines', label: 'Pipelines', short: 'PIPE' },
  { href: '/immigration', label: 'Immigration', short: 'IMM' },
  { href: '/academy', label: 'Academy', short: 'ACA' },
  { href: '/mbbs', label: 'MBBS', short: 'MBBS' },
  { href: '/education', label: 'Education', short: 'EDU' },
  { href: '/infra', label: 'Infra', short: 'INF' },
  { href: '/foundation', label: 'Foundation', short: 'FND' },
  { href: '/hrms', label: 'HRMS', short: 'HR' },
  { href: '/finance', label: 'Finance', short: 'FIN' },
  { href: '/documents', label: 'Documents', short: 'DOC' },
  { href: '/audit', label: 'Audit Explorer', short: 'AUD' },
  { href: '/settings', label: 'Settings', short: 'SET' },
];

export function AppShell({ children, user }: { children: React.ReactNode; user: { name?: string | null; email?: string | null; roles?: string[] } }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const active = nav.find((n) => pathname === n.href || pathname.startsWith(n.href + '/')) || nav[0];
  useEffect(() => {
    fetch('/api/notifications?unread=1').then(r=>r.json()).then(d=>setUnread(Number(d.unreadCount||0))).catch(()=>{});
  }, [pathname]);
  return (
    <div className="min-h-screen bg-[#0c1220] p-3 md:p-6 flex items-center justify-center relative overflow-hidden">
      <BackgroundScene />
      <Tilt3D />
      <div className="passport-shell">
        <div className="passport-cover">
          <div className="passport-cover-stripe top" />
          <div className="passport-cover-stripe bottom" />
          <div className="passport-cover-inner">
            <div className="passport-cover-top">
              <div className="passport-emblem">
                <div className="passport-emblem-ring">
                  <div className="passport-emblem-core">DP</div>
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
              <div className="passport-stamp">AUTHORIZED<br/>ACCESS</div>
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
                <div>
                  <div className="passport-micro">DREAMZ OS / OFFICIAL RECORD</div>
                  <div className="passport-page-title">{active.label}</div>
                </div>
                <div className="flex items-center gap-3">
                  <GlobalSearch />
                  <Link href="/notifications" className="relative passport-search-btn" title="Notifications">
                    <span>🔔</span><span className="hidden md:inline">Alerts</span>
                    {unread > 0 && <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#7a1f2d] text-white text-[10px] leading-[18px] text-center">{unread > 99 ? '99+' : unread}</span>}
                  </Link>
                  <div className="passport-page-no">PAGE {String(nav.findIndex(n=>n.href===active.href)+1).padStart(2,'0')}</div>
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
            <button className="md:hidden passport-mobile-tab" onClick={()=>setOpen(!open)}>{open ? 'Close index' : 'Open index'}</button>
            <div className={`passport-bookmarks-list ${open ? 'open' : ''}`}>
              {nav.map((item) => {
                const isActive = pathname === item.href || pathname.startsWith(item.href + '/');
                return (
                  <Link key={item.href} href={item.href} onClick={()=>setOpen(false)} className={`passport-bookmark ${isActive ? 'active' : ''}`}>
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
    </div>
  );
}
