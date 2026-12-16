'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

type Item = { id: string; title: string; subtitle?: string; href: string };
type Group = { type: string; items: Item[] };

export function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const flat = groups.flatMap(g => g.items);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(v => !v); }
      if (e.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 20); else { setQ(''); setGroups([]); setErr(''); setActive(0); } }, [open]);

  useEffect(() => {
    if (!open) return;
    const query = q.trim();
    if (query.length < 2) { setGroups([]); setLoading(false); return; }
    setLoading(true); setErr('');
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/search?q=' + encodeURIComponent(query));
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Search failed');
        setGroups(data.results || []);
        setActive(0);
      } catch (e: any) { setErr(e.message || 'Search failed'); setGroups([]); }
      finally { setLoading(false); }
    }, 250);
    return () => clearTimeout(t);
  }, [q, open]);

  function go(item?: Item) {
    if (!item) return;
    setOpen(false);
    router.push(item.href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(i + 1, Math.max(0, flat.length - 1))); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(i - 1, 0)); }
    if (e.key === 'Enter') { e.preventDefault(); go(flat[active]); }
  }

  return (
    <>
      <button onClick={() => setOpen(true)} className="passport-search-btn" title="Search (Ctrl+K)">
        <span style={{opacity:.8}}>⌕</span><span className="hidden md:inline">Search</span><span className="passport-kbd">Ctrl K</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center bg-black/45 p-4 md:p-16" onMouseDown={(e)=>{ if(e.target===e.currentTarget) setOpen(false); }}>
          <div className="w-full max-w-2xl rounded-xl border border-[#d8d0bf] bg-[#fbfaf5] shadow-2xl overflow-hidden" onMouseDown={e=>e.stopPropagation()}>
            <div className="flex items-center gap-3 border-b border-[#e5dcc8] px-4 py-3">
              <span className="text-slate-500">⌕</span>
              <input ref={inputRef} value={q} onChange={e=>setQ(e.target.value)} onKeyDown={onKeyDown} placeholder="Search leads, cases, tasks, employees, documents..." className="w-full bg-transparent outline-none text-sm text-[#1b1b18] placeholder:text-slate-400" />
              {loading && <span className="text-xs text-slate-400">Searching...</span>}
              <button onClick={()=>setOpen(false)} className="text-xs text-slate-500 border rounded px-2 py-1">Esc</button>
            </div>
            <div className="max-h-[60vh] overflow-auto p-2">
              {err && <div className="p-3 text-sm text-red-700 bg-red-50 rounded">{err}</div>}
              {!err && q.trim().length < 2 && <div className="p-4 text-sm text-slate-500">Type at least 2 characters. Results are permission-scoped.</div>}
              {!err && q.trim().length >= 2 && !loading && flat.length === 0 && <div className="p-4 text-sm text-slate-500">No matching records found.</div>}
              {groups.map(group => (
                <div key={group.type} className="mb-2">
                  <div className="px-3 py-2 text-[10px] font-mono uppercase tracking-[0.18em] text-slate-500">{group.type}</div>
                  {group.items.map((item) => {
                    const idx = flat.findIndex(x => x.id === item.id && x.href === item.href);
                    const selected = idx === active;
                    return (
                      <button key={group.type+item.id} onClick={()=>go(item)} onMouseEnter={()=>setActive(idx)} className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between gap-3 ${selected ? 'bg-[#efe7d2] text-[#1a1a17]' : 'hover:bg-[#f3efe4]'}`}>
                        <div>
                          <div className="text-sm font-medium">{item.title}</div>
                          {item.subtitle && <div className="text-xs text-slate-500">{item.subtitle}</div>}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">↵</div>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
