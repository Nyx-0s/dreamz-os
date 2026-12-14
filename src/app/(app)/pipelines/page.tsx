'use client';
import { useEffect, useState } from 'react';

type Pipeline = { id: string; name: string; vertical: string; description?: string | null; isActive: boolean; stages: { id: string; name: string; order: number }[]; _count: { cases: number } };

export default function PipelinesPage() {
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    const res = await fetch('/api/pipelines');
    const data = await res.json();
    if (!res.ok) setError(data.error || 'Failed to load');
    else setPipelines(data.pipelines || []);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Configurable Pipelines</h1>
        <p className="text-sm text-slate-500">Each business vertical has its own configurable pipeline. Stages are stored in DB and can be extended.</p>
      </div>
      {error && <div className="text-sm text-red-600">{error}</div>}
      {loading ? <div className="text-sm text-slate-500">Loading...</div> : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {pipelines.map(p => (
            <div key={p.id} className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-brand-600 font-semibold">{p.vertical}</div>
                  <h2 className="font-semibold text-lg">{p.name}</h2>
                  <p className="text-sm text-slate-500">{p.description || 'No description'}</p>
                </div>
                <div className="text-xs bg-slate-100 rounded px-2 py-1">{p._count.cases} cases</div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {p.stages.map(s => (
                  <span key={s.id} className="text-xs bg-blue-50 text-blue-800 border border-blue-100 rounded-full px-3 py-1">{s.order}. {s.name}</span>
                ))}
              </div>
            </div>
          ))}
          {pipelines.length === 0 && <div className="card p-5 text-sm text-slate-500">No pipelines found. Run seed or create via API.</div>}
        </div>
      )}
    </div>
  );
}
