import Link from 'next/link';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isAdminRole, isSuperAdmin, isManagerRole, hasPermission, type SessionUser } from '@/lib/rbac';
import { UserAdmin } from '@/components/admin/user-admin';
import { LeadSourcesManager } from '@/components/admin/lead-sources-manager';
import { LeadIntakeManager } from '@/components/admin/lead-intake-manager';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const session = await getServerSession(authOptions);
  const sessionUser = session?.user as unknown as SessionUser;
  const admin = !!sessionUser && isAdminRole(sessionUser);

  const [pipelines, sources, rolesCount] = await Promise.all([
    prisma.pipeline.count(),
    prisma.leadSource.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { leads: true } } } }),
    prisma.role.count(),
  ]);

  if (!admin) {
    // Non-admins never see the user directory. They get their own profile and account actions only.
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">My account</h1>
          <p className="text-sm text-slate-500">Your profile and account security. User and role administration is limited to Super Admin, MD and CEO.</p>
        </div>
        <div className="card p-5 max-w-xl">
          <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-3">Profile</div>
          <dl className="text-sm space-y-2">
            <div className="flex justify-between gap-4 border-b border-[#eceee6] pb-2"><dt className="text-slate-500">Name</dt><dd className="font-medium text-right">{sessionUser?.name || '—'}</dd></div>
            <div className="flex justify-between gap-4 border-b border-[#eceee6] pb-2"><dt className="text-slate-500">Email</dt><dd className="font-medium text-right break-all">{sessionUser?.email || '—'}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-slate-500">Roles</dt><dd className="font-medium text-right">{(sessionUser?.roles || []).join(', ') || '—'}</dd></div>
          </dl>
          <div className="flex gap-2 flex-wrap mt-5">
            <Link href="/change-password" className="btn-primary text-sm">Change password</Link>
            <Link href="/settings/automations" className="btn-secondary text-sm">Automation engine</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Settings &amp; Admin</h1>
          <p className="text-sm text-slate-500">Users, role &amp; department assignment, permission visibility, pipelines and lead sources. Every change is validated and enforced on the server.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Link className="btn-secondary" href="/settings/integrations/meta">Meta Lead Ads</Link>
          <Link className="btn-secondary" href="/settings/automations">Automation engine</Link>
          <Link className="btn-secondary" href="/change-password">Change my password</Link>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="card p-5"><div className="text-sm text-slate-500">Pipelines</div><div className="text-2xl font-bold mt-2">{pipelines}</div></div>
        <div className="card p-5"><div className="text-sm text-slate-500">Roles</div><div className="text-2xl font-bold mt-2">{rolesCount}</div></div>
        <div className="card p-5"><div className="text-sm text-slate-500">Lead sources</div><div className="text-2xl font-bold mt-2">{sources.length}</div></div>
        <div className="card p-5"><div className="text-sm text-slate-500">Approvals</div><div className="text-sm mt-2 text-slate-600">Finance &amp; payroll finalisation: MD / CEO only</div></div>
      </div>

      <UserAdmin currentUserId={sessionUser.id} superAdmin={isSuperAdmin(sessionUser)} />

      <LeadSourcesManager
        initial={sources.map((s) => ({ id: s.id, name: s.name, leadCount: s._count.leads }))}
        canManage={!!sessionUser && (isManagerRole(sessionUser) || isAdminRole(sessionUser) || hasPermission(sessionUser, 'settings.*'))}
      />

      <LeadIntakeManager />
    </div>
  );
}
