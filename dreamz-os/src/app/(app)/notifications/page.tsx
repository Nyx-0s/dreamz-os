'use client';
import { useEffect, useState } from 'react';

export default function NotificationsPage() {
  const [items, setItems] = useState<any[]>([]);
  const [unread, setUnread] = useState(0);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch('/api/notifications');
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed to load');
      setItems(d.notifications || []);
      setUnread(d.unreadCount || 0);
      setErr('');
    } catch (e: any) { setErr(e.message || 'Failed'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function markAllRead() {
    await fetch('/api/notifications', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ markAllRead: true }) });
    load();
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Notification Center</h1>
          <p className="text-sm text-slate-500">In-app reminders, approvals, and system alerts. {unread > 0 ? `${unread} unread.` : 'All caught up.'}</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-secondary" onClick={load}>Refresh</button>
          <button className="btn-primary" onClick={markAllRead} disabled={unread===0}>Mark all read</button>
        </div>
      </div>
      {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2">{err}</div>}
      <div className="card p-5">
        {loading && <div className="text-sm text-slate-500">Loading notifications...</div>}
        {!loading && items.length === 0 && <div className="text-sm text-slate-500">No notifications yet.</div>}
        <div className="space-y-3">
          {items.map((n:any) => {
            const unreadItem = n.status === 'PENDING' || n.status === 'SENT';
            return (
              <div key={n.id} className={`border rounded p-4 ${unreadItem ? 'bg-[#fffdf2] border-[#eadf9a]' : 'bg-white border-slate-200'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      {unreadItem && <span className="inline-block w-2 h-2 rounded-full bg-[#7a1f2d]" />}
                      <div className="font-medium text-[#1d1d1a]">{n.title}</div>
                    </div>
                    {n.body && <div className="text-sm text-slate-600 mt-1">{n.body}</div>}
                    <div className="text-xs text-slate-400 mt-2">{n.channel} · {new Date(n.createdAt).toLocaleString()}</div>
                  </div>
                  <div className="text-[10px] font-mono uppercase tracking-[0.12em] text-slate-400">{n.status}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
