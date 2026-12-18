'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type Person = { id: string; name: string; email?: string };
type LastMessage = { id: string; body: string; createdAt: string; senderId: string; senderName?: string };
type Conv = { id: string; type: 'DIRECT' | 'GROUP'; name?: string | null; updatedAt: string; members: Person[]; lastMessage?: LastMessage | null; messageCount?: number; unread?: number };
type Message = { id: string; senderId: string; body: string; createdAt: string; sender?: Person };
type Thread = { conversation: { id: string; type: 'DIRECT' | 'GROUP'; name?: string | null; members: Person[] }; messages: Message[]; readOnly: boolean };

function timeLabel(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  const yest = new Date(now); yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export default function MessagesPage() {
  const [me, setMe] = useState<Person | null>(null);
  const [mine, setMine] = useState<Conv[]>([]);
  const [all, setAll] = useState<Conv[] | null>(null);
  const [canViewAll, setCanViewAll] = useState(false);
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [users, setUsers] = useState<Person[]>([]);
  const [activeId, setActiveId] = useState('');
  const [thread, setThread] = useState<Thread | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [threadLoading, setThreadLoading] = useState(false);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [panel, setPanel] = useState<null | 'dm' | 'group'>(null);
  const [dmTo, setDmTo] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupPick, setGroupPick] = useState<Record<string, boolean>>({});
  const [personFilter, setPersonFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const bottomRef = useRef<HTMLDivElement>(null);
  const threadRef = useRef<Thread | null>(null);
  threadRef.current = thread;

  const loadList = useCallback(async (which: 'mine' | 'all', quiet = false) => {
    try {
      const res = await fetch('/api/messages/conversations' + (which === 'all' ? '?all=1' : ''), { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { if (!quiet) setErr(d.error || 'Could not load chats'); return; }
      if (which === 'all') setAll(d.conversations || []);
      else { setMine(d.conversations || []); setCanViewAll(!!d.canViewAll); }
    } catch { if (!quiet) setErr('Could not load chats. Check your connection.'); }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [sRes, uRes] = await Promise.all([fetch('/api/auth/session'), fetch('/api/users/options')]);
        const s = await sRes.json().catch(() => ({}));
        const u = uRes.ok ? await uRes.json() : { users: [] };
        if (cancelled) return;
        const uMe = s?.user?.id ? { id: s.user.id, name: s.user.name || 'Me' } : null;
        setMe(uMe);
        setUsers(u.users || []);
      } catch { /* list still loads */ }
      await loadList('mine');
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [loadList]);

  // Open a specific chat from a desktop-notification link (/messages?c=<conversationId>).
  const openedFromLink = useRef(false);
  useEffect(() => {
    if (openedFromLink.current || loading) return;
    const c = new URLSearchParams(window.location.search).get('c');
    if (c) { openedFromLink.current = true; openConversation(c); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const loadThread = useCallback(async (id: string, quiet = false) => {
    if (!id) return;
    if (!quiet) { setThreadLoading(true); setErr(''); }
    try {
      const res = await fetch(`/api/messages/conversations/${id}`, { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { if (!quiet) { setErr(d.error || 'Could not open this chat'); setThread(null); } return; }
      setThread((prev) => {
        const sameCount = prev && prev.conversation.id === id && prev.messages.length === (d.messages || []).length;
        return sameCount ? prev : { conversation: d.conversation, messages: d.messages || [], readOnly: !!d.readOnly };
      });
    } catch { if (!quiet) setErr('Could not open this chat. Check your connection.'); }
    finally { if (!quiet) setThreadLoading(false); }
  }, []);

  function openConversation(id: string) {
    setActiveId(id); setThread(null); setNotice(''); setDraft(''); setPanel(null);
    if (scope === 'all') { loadThread(id); } else { loadThread(id); }
  }

  // Poll the open thread every 5s, and refresh the chat list every 20s (unread badges).
  useEffect(() => {
    if (!activeId) return;
    loadThread(activeId, threadRef.current?.conversation.id === activeId);
    const t = window.setInterval(() => loadThread(activeId, true), 5000);
    return () => window.clearInterval(t);
  }, [activeId, loadThread]);
  useEffect(() => {
    const t = window.setInterval(() => { loadList(scope, true); if (activeId) loadList('mine', true); }, 20000);
    return () => window.clearInterval(t);
  }, [scope, activeId, loadList]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [thread?.messages.length, activeId]);

  const titleOf = useCallback((c: { type: string; name?: string | null; members: Person[] }) => {
    if (c.type === 'GROUP') return c.name || 'Group';
    const other = c.members.find((m) => m.id !== me?.id) || c.members[0];
    return other?.name || 'Direct chat';
  }, [me?.id]);

  const list = scope === 'all' ? (all || []) : mine;

  async function startDm(e: React.FormEvent) {
    e.preventDefault();
    if (!dmTo) { setErr('Pick a colleague first.'); return; }
    setErr(''); setNotice('');
    const res = await fetch('/api/messages/conversations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'DIRECT', userId: dmTo }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || 'Could not start the chat'); return; }
    setPanel(null); setDmTo('');
    await loadList('mine');
    setScope('mine'); openConversation(d.conversation.id);
  }

  async function startGroup(e: React.FormEvent) {
    e.preventDefault();
    const memberIds = Object.keys(groupPick).filter((k) => groupPick[k]);
    if (groupName.trim().length < 2) { setErr('Give the group a name first.'); return; }
    if (memberIds.length === 0) { setErr('Pick at least one person for the group.'); return; }
    setErr(''); setNotice('');
    const res = await fetch('/api/messages/conversations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'GROUP', name: groupName.trim(), memberIds }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || 'Could not create the group'); return; }
    setPanel(null); setGroupName(''); setGroupPick({}); setPersonFilter('');
    await loadList('mine');
    setScope('mine'); openConversation(d.conversation.id);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !activeId || sending) return;
    setSending(true); setErr('');
    try {
      const res = await fetch(`/api/messages/conversations/${activeId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: text }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || 'Message not sent'); return; }
      setDraft('');
      setThread((t) => (t ? { ...t, messages: [...t.messages, d.message] } : t));
      loadList('mine', true);
      if (scope === 'all') loadList('all', true);
    } catch { setErr('Message not sent. Check your connection and try again.'); }
    finally { setSending(false); }
  }

  const otherUsers = useMemo(() => users.filter((u) => u.id !== me?.id && `${u.name}`.toLowerCase().includes(personFilter.trim().toLowerCase())), [users, personFilter, me?.id]);
  const pickedCount = Object.values(groupPick).filter(Boolean).length;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Messages</h1>
          <p className="text-sm text-slate-500 max-w-3xl">Chat one-to-one or in groups with anyone at Dreamz Power. Desktop notifications are always on: allow notifications when your browser asks and new messages will pop up even while you are on another tab.</p>
        </div>
      </div>
      {err && <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3" role="alert">{err}</div>}
      {notice && <div className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-100 rounded p-2">{notice}</div>}

      <div className="grid grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)] gap-4 items-start">
        {/* ---------------- Sidebar: chats ---------------- */}
        <aside className={`card p-3 w-full ${activeId ? 'hidden md:block' : ''}`}>
          <div className="flex gap-1.5 mb-3">
            <button type="button" className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-medium ${scope === 'mine' ? 'bg-[#141414] text-white' : 'bg-[#f1f2ee] text-[#3a3a35]'}`} onClick={() => { setScope('mine'); }}>My chats</button>
            {canViewAll && (
              <button type="button" className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-medium ${scope === 'all' ? 'bg-[#7a1f2d] text-white' : 'bg-[#f1f2ee] text-[#3a3a35]'}`} onClick={() => { setScope('all'); loadList('all'); }} title="Owner view of every conversation">All chats</button>
            )}
          </div>
          <div className="flex gap-1.5 mb-3">
            <button type="button" className={`flex-1 rounded-lg border px-2 py-1.5 text-xs font-medium ${panel === 'dm' ? 'border-[#141414] bg-[#141414] text-white' : 'border-[#d7dbcf] bg-white'}`} onClick={() => { setPanel(panel === 'dm' ? null : 'dm'); setErr(''); }}>+ New chat</button>
            <button type="button" className={`flex-1 rounded-lg border px-2 py-1.5 text-xs font-medium ${panel === 'group' ? 'border-[#141414] bg-[#141414] text-white' : 'border-[#d7dbcf] bg-white'}`} onClick={() => { setPanel(panel === 'group' ? null : 'group'); setErr(''); }}>+ New group</button>
          </div>

          {panel === 'dm' && (
            <form onSubmit={startDm} className="mb-3 rounded-xl border border-[#e3e5dc] bg-[#fbfaf4] p-3 space-y-2">
              <div className="text-xs font-medium text-slate-600">Message a colleague</div>
              <select className="input w-full" value={dmTo} onChange={(e) => setDmTo(e.target.value)} required aria-label="Colleague">
                <option value="">Select person…</option>
                {users.filter((u) => u.id !== me?.id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
              <button className="btn-primary text-xs w-full" type="submit">Start chat</button>
            </form>
          )}

          {panel === 'group' && (
            <form onSubmit={startGroup} className="mb-3 rounded-xl border border-[#e3e5dc] bg-[#fbfaf4] p-3 space-y-2">
              <div className="text-xs font-medium text-slate-600">New group</div>
              <input className="input w-full" placeholder="Group name (e.g. Admissions Team)" value={groupName} onChange={(e) => setGroupName(e.target.value)} maxLength={80} aria-label="Group name" />
              <input className="input w-full" placeholder="Search people…" value={personFilter} onChange={(e) => setPersonFilter(e.target.value)} aria-label="Search people" />
              <div className="max-h-44 overflow-y-auto rounded border border-[#e3e5dc] bg-white divide-y divide-[#f0f1ec]">
                {otherUsers.map((u) => (
                  <label key={u.id} className="flex items-center gap-2 px-2 py-1.5 text-xs cursor-pointer hover:bg-[#f7f6f1]">
                    <input type="checkbox" checked={!!groupPick[u.id]} onChange={(e) => setGroupPick((p) => ({ ...p, [u.id]: e.target.checked }))} />
                    <span>{u.name}</span>
                  </label>
                ))}
                {otherUsers.length === 0 && <div className="px-2 py-2 text-xs text-slate-500">No one matches.</div>}
              </div>
              <button className="btn-primary text-xs w-full" type="submit" disabled={pickedCount === 0 || groupName.trim().length < 2}>Create group ({pickedCount} selected)</button>
            </form>
          )}

          {scope === 'all' && (
            <div className="mb-2 text-[11px] text-slate-500 px-1">Owner view · every chat, including ones you are not part of. Read-only where you are not a member.</div>
          )}

          <div className="space-y-1 max-h-[56vh] overflow-y-auto pr-0.5">
            {list.map((c) => {
              const active = c.id === activeId;
              const t = titleOf(c);
              const last = c.lastMessage;
              const preview = last ? `${c.type === 'GROUP' && last.senderName ? `${last.senderName}: ` : ''}${last.body}` : 'No messages yet';
              return (
                <button key={c.id} type="button" onClick={() => openConversation(c.id)} className={`w-full text-left rounded-xl px-3 py-2.5 transition-colors border ${active ? 'border-[#7a1f2d]/40 bg-[#f7efe9]' : 'border-transparent hover:bg-[#f6f5ef]'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold truncate flex items-center gap-1.5">
                      {c.type === 'GROUP' && <span className="text-[9px] font-mono uppercase tracking-wide rounded bg-[#e9e6da] px-1.5 py-0.5 text-[#5a5f55]">group</span>}
                      <span className="truncate">{t}</span>
                    </span>
                    <span className="text-[10px] text-slate-400 shrink-0">{timeLabel(c.updatedAt)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1">
                    <span className="text-xs text-slate-500 truncate">{preview}</span>
                    {scope === 'mine' && (c.unread || 0) > 0 && <span className="shrink-0 min-w-[18px] h-[18px] px-1 rounded-full bg-[#7a1f2d] text-white text-[10px] leading-[18px] text-center">{c.unread! > 99 ? '99+' : c.unread}</span>}
                  </div>
                  {c.type === 'GROUP' && <div className="text-[10px] text-slate-400 truncate mt-0.5">{(c.members || []).map((m) => m.name).join(', ')}</div>}
                </button>
              );
            })}
            {loading && <div className="text-sm text-slate-500 px-2 py-4">Loading chats…</div>}
            {!loading && list.length === 0 && (
              <div className="text-sm text-slate-500 px-2 py-4">{scope === 'all' ? 'No conversations in the workspace yet.' : 'No chats yet. Start a new chat or create a group.'}</div>
            )}
          </div>
        </aside>

        {/* ---------------- Thread ---------------- */}
        <section className={`card p-0 overflow-hidden w-full flex-col ${activeId ? 'flex' : 'hidden md:flex'}`} style={{ minHeight: '58vh' }}>
          {!activeId && (
            <div className="flex-1 flex items-center justify-center p-10 text-center text-sm text-slate-500">
              Pick a chat on the left, or start a new chat / group.
            </div>
          )}
          {activeId && (
            <>
              <header className="flex items-center gap-2 border-b border-[#eceee6] px-4 py-3 bg-[#fbfaf4]">
                <button type="button" className="md:hidden rounded-lg border border-[#d7dbcf] px-2 py-1 text-xs" onClick={() => { setActiveId(''); setThread(null); }} aria-label="Back to chats">← Chats</button>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-sm truncate flex items-center gap-2">
                    {thread ? titleOf(thread.conversation) : 'Opening…'}
                    {thread?.readOnly && <span className="text-[9px] font-mono uppercase tracking-wide rounded bg-[#7a1f2d]/10 text-[#7a1f2d] px-1.5 py-0.5">owner view · read-only</span>}
                  </div>
                  {thread && (
                    <div className="text-[11px] text-slate-500 truncate">
                      {thread.conversation.type === 'GROUP'
                        ? `${thread.conversation.members.length} members · ${thread.conversation.members.map((m) => m.name).join(', ')}`
                        : `Direct chat with ${(thread.conversation.members.find((m) => m.id !== me?.id) || { name: 'colleague' }).name}`}
                    </div>
                  )}
                </div>
                <button type="button" className="text-[11px] text-slate-500 underline" onClick={() => { loadThread(activeId); loadList(scope, true); loadList('mine', true); }}>Refresh</button>
              </header>

              <div className="flex-1 overflow-y-auto px-3 md:px-4 py-4 space-y-2 bg-[#faf9f4]" style={{ maxHeight: '56vh', minHeight: '34vh' }}>
                {threadLoading && !thread && <div className="text-sm text-slate-500 text-center py-8">Opening chat…</div>}
                {thread && thread.messages.length === 0 && <div className="text-sm text-slate-500 text-center py-8">No messages yet. Say hello 👋</div>}
                {thread?.messages.map((m) => {
                  const own = m.senderId === me?.id;
                  return (
                    <div key={m.id} className={`flex ${own ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[86%] md:max-w-[72%] rounded-2xl px-3.5 py-2 text-sm shadow-sm ${own ? 'bg-[#7a1f2d] text-white rounded-br-md' : 'bg-white border border-[#e3e5dc] text-[#1d1d1a] rounded-bl-md'}`}>
                        {!own && thread.conversation.type === 'GROUP' && <div className="text-[11px] font-semibold text-[#7a1f2d] mb-0.5">{m.sender?.name || 'Member'}</div>}
                        <div className="whitespace-pre-wrap break-words">{m.body}</div>
                        <div className={`text-[10px] mt-1 text-right ${own ? 'text-white/70' : 'text-slate-400'}`}>{new Date(m.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              {thread && !thread.readOnly ? (
                <form onSubmit={send} className="flex items-end gap-2 border-t border-[#eceee6] bg-white px-3 py-2.5">
                  <textarea
                    className="input flex-1 resize-none py-2"
                    rows={1}
                    placeholder="Type a message… (Enter to send, Shift+Enter for a new line)"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(e as any); } }}
                    maxLength={4000}
                    aria-label="Message"
                  />
                  <button className="btn-primary text-sm" type="submit" disabled={sending || !draft.trim()}>{sending ? '…' : 'Send'}</button>
                </form>
              ) : thread ? (
                <div className="border-t border-[#eceee6] bg-[#fbfaf4] px-4 py-3 text-xs text-slate-500">Read-only view — you are not a member of this conversation.</div>
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
