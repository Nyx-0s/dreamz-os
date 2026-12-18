'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

const SEEN_KEY = 'dreamz_desktop_seen_v1';
const BASELINE_KEY = 'dreamz_desktop_baseline_v1';

/**
 * Always-on desktop notifications. There is deliberately no off switch: while a Dreamz OS tab is open,
 * unread notifications (new chat messages, task/leave/finance alerts, automations) pop up as OS
 * notifications. What the browser itself decides (permission denied / unsupported) cannot be overridden here.
 */
export function DesktopNotifications() {
  const router = useRouter();

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    let stopped = false;

    const ask = () => {
      try {
        if (Notification.permission === 'default') Notification.requestPermission().catch(() => {});
      } catch { /* older browsers return a callback-style API; ignore */ }
    };
    ask();
    // Browsers that only allow the prompt after a gesture get a second chance on the first click/keypress.
    const onGesture = () => ask();
    window.addEventListener('pointerdown', onGesture, { once: true });
    window.addEventListener('keydown', onGesture, { once: true });

    // Only pop for things that arrive while this tab is open; older unread items are marked as already handled.
    let baseline = Number(sessionStorage.getItem(BASELINE_KEY) || 0);
    if (!baseline) { baseline = Date.now(); sessionStorage.setItem(BASELINE_KEY, String(baseline)); }
    let seen: string[] = [];
    try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch { seen = []; }
    const seenSet = new Set<string>(seen.slice(-400));
    let firstPoll = true;

    const poll = async () => {
      if (stopped || Notification.permission !== 'granted') { firstPoll = false; return; }
      try {
        const res = await fetch('/api/notifications?unread=1', { cache: 'no-store' });
        if (res.ok) {
          const d = await res.json().catch(() => ({}));
          const items: any[] = Array.isArray(d.notifications) ? d.notifications : [];
          let dirty = false;
          for (const n of items.slice().reverse()) {
            if (!n?.id || seenSet.has(n.id)) continue;
            seenSet.add(n.id); dirty = true;
            if (firstPoll) continue;
            const created = new Date(n.createdAt).getTime();
            if (Number.isFinite(created) && created < baseline - 2000) continue;
            try {
              const pop = new Notification(n.title || 'Dreamz OS', { body: n.body || '', tag: String(n.id) });
              pop.onclick = () => {
                window.focus();
                const cid = n.meta && typeof n.meta === 'object' ? n.meta.conversationId : null;
                router.push(cid ? `/messages?c=${encodeURIComponent(String(cid))}` : '/notifications');
                pop.close();
              };
            } catch { /* the platform may refuse to show it; keep going */ }
          }
          if (dirty) { try { localStorage.setItem(SEEN_KEY, JSON.stringify(Array.from(seenSet).slice(-500))); } catch { /* storage full */ } }
        }
      } catch { /* offline — retry on the next tick */ }
      firstPoll = false;
    };

    poll();
    const timer = window.setInterval(poll, 8000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [router]);

  return null;
}
