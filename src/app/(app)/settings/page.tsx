import { prisma } from '@/lib/prisma';
export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const [users, roles, pipelines, sources] = await Promise.all([
    prisma.user.findMany({ where: { deletedAt: null }, include: { roles: { include: { role: true } } }, orderBy: { createdAt: 'asc' } }),
    prisma.role.findMany({ include: { _count: { select: { users: true, permissions: true } } }, orderBy: { name: 'asc' } }),
    prisma.pipeline.count(),
    prisma.leadSource.findMany({ orderBy: { name: 'asc' } }),
  ]);
  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap"><div><h1 className="text-2xl font-bold">Settings & Admin</h1><p className="text-sm text-slate-500">Users, roles, pipelines, lead sources, and integration configuration. (Admin UI actions are being expanded; RBAC enforced server-side.)</p></div><div className="flex gap-2"><a className="btn-secondary" href="/settings/integrations/meta">Meta Lead Ads</a><a className="btn-secondary" href="/settings/automations">Automation engine</a></div></div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="card p-5"><div className="text-sm text-slate-500">Users</div><div className="text-2xl font-bold mt-2">{users.length}</div></div>
        <div className="card p-5"><div className="text-sm text-slate-500">Roles</div><div className="text-2xl font-bold mt-2">{roles.length}</div></div>
        <div className="card p-5"><div className="text-sm text-slate-500">Pipelines</div><div className="text-2xl font-bold mt-2">{pipelines}</div></div>
        <div className="card p-5"><div className="text-sm text-slate-500">Lead sources</div><div className="text-2xl font-bold mt-2">{sources.length}</div></div>
      </div>
      <div className="card p-5"><h2 className="font-semibold mb-3">Users</h2><div className="overflow-x-auto"><table className="table"><thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Roles</th></tr></thead><tbody>
        {users.map(u => <tr key={u.id}><td className="font-medium">{u.name}</td><td>{u.email}</td><td>{u.status}</td><td>{u.roles.map(r=>r.role.name).join(', ') || '-'}</td></tr>)}
      </tbody></table></div></div>
      <div className="card p-5"><h2 className="font-semibold mb-3">Roles</h2><div className="overflow-x-auto"><table className="table"><thead><tr><th>Role</th><th>Users</th><th>Permissions</th><th>System</th></tr></thead><tbody>
        {roles.map(r => <tr key={r.id}><td className="font-medium">{r.name}</td><td>{r._count.users}</td><td>{r._count.permissions}</td><td>{r.isSystem ? 'Yes' : 'No'}</td></tr>)}
      </tbody></table></div></div>
      <div className="card p-5"><h2 className="font-semibold mb-3">Lead sources</h2><div className="flex flex-wrap gap-2">{sources.map(s=><span key={s.id} className="text-xs bg-slate-100 rounded-full px-3 py-1">{s.name}</span>)}</div></div>
    </div>
  );
}
