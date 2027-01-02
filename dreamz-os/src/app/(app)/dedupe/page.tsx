'use client';
import { useEffect, useState } from 'react';

type Person = { id: string; firstName: string; lastName?: string | null; email?: string | null; phone?: string | null; createdAt: string; _count: { leads: number; cases: number } };
type Group = { key: string; count: number; people: Person[] };

export default function DedupePage() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function load() {
    setLoading(true); setError('');
    const res = await fetch('/api/people/duplicates');
    const data = await res.json();
    if (!res.ok) setError(data.error || 'Failed to load duplicates');
    else setGroups(data.duplicates || []);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function merge(primaryPersonId: string, duplicatePersonId: string) {
    if (!confirm(`Merge ${duplicatePersonId} into ${primaryPersonId}? This moves leads/cases/enrollments/docs/payments to primary and archives duplicate.`)) return;
    setMessage(''); setError('');
    const res = await fetch('/api/people/merge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ primaryPersonId, duplicatePersonId }) });
    const data = await res.json();
    if (!res.ok) { setError(data.error || 'Merge failed'); return; }
    setMessage(`Merged ${duplicatePersonId} into ${primaryPersonId}.`);
    await load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Dedupe Review</h1>
        <p className="text-sm text-slate-500">Review potential duplicate people (same phone/email) and safely merge records. Merge is manager/admin only and audited.</p>
      </div>
      {error && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2">{error}</div>}
      {message && <div className="text-sm text-green-700 bg-green-50 border border-green-100 rounded p-2">{message}</div>}
      <div className="card p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold">Duplicate groups ({groups.length})</h2>
          <button className="btn-secondary" onClick={load}>Refresh</button>
        </div>
        {loading ? <div className="text-sm text-slate-500">Loading...</div> : groups.length === 0 ? (
          <div className="text-sm text-slate-500">No duplicate candidates found by phone/email.</div>
        ) : (
          <div className="space-y-4">
            {groups.map((g, idx) => (
              <div key={idx} className="border border-amber-200 bg-amber-50/40 rounded-lg p-4">
                <div className="text-sm font-medium mb-2">Match key: <span className="font-mono">{g.key}</span> ({g.count} records)</div>
                <div className="overflow-x-auto">
                  <table className="table bg-white">
                    <thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Leads</th><th>Cases</th><th>Created</th><th>Action</th></tr></thead>
                    <tbody>
                      {g.people.map((p, i) => (
                        <tr key={p.id}>
                          <td className="font-medium">{p.firstName} {p.lastName || ''}{i === 0 ? <span className="ml-2 text-xs text-green-700">(suggested primary)</span> : ''}</td>
                          <td>{p.phone || '-'}</td>
                          <td>{p.email || '-'}</td>
                          <td>{p._count.leads}</td>
                          <td>{p._count.cases}</td>
                          <td>{new Date(p.createdAt).toLocaleDateString()}</td>
                          <td>
                            {i !== 0 && <button className="btn-secondary text-xs" onClick={() => merge(g.people[0].id, p.id)}>Merge into primary</button>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
