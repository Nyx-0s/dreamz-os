import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { type SessionUser } from '@/lib/rbac';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Employee Records' };

export default async function EmployeeRecordsPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user as unknown as SessionUser | undefined;
  const roles = user?.roles || [];
  if (!roles.includes('Super Admin')) {
    return <div className="card p-6 max-w-xl"><h1 className="text-xl font-bold">Employee Records</h1><p className="text-sm text-slate-600 mt-2">This page is only available to the Super Admin.</p></div>;
  }

  const [employees, signatures, registerItems] = await Promise.all([
    prisma.employee.findMany({ where: { deletedAt: null }, orderBy: [{ status: 'asc' }, { firstName: 'asc' }], select: { id:true, firstName:true, lastName:true, email:true, phone:true, department:true, designation:true, status:true, userId:true } }),
    (prisma as any).legalSignature.findMany({ orderBy: { signedAt: 'desc' }, select: { id:true, userId:true, fullName:true, email:true, documentTitle:true, registerItemId:true, signedAt:true } }),
    prisma.legalRegisterItem.findMany({ orderBy: [{ sortOrder:'asc' }, { title:'asc' }], select: { id:true, title:true, category:true, status:true } }),
  ]);

  const sigsByUser = new Map<string, any[]>();
  for (const s of signatures as any[]) {
    const arr = sigsByUser.get(s.userId) || [];
    arr.push(s);
    sigsByUser.set(s.userId, arr);
  }
  const requiredDocs = (registerItems as any[]).filter((d) => d.status !== 'NOT_APPLICABLE');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Employee Records</h1>
        <p className="text-sm text-slate-600 mt-1">Super Admin view — all employees and their legal document signatures.</p>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold">Employees ({employees.length})</h2>
        <div className="overflow-x-auto mt-3">
          <table className="table">
            <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Department</th><th>Designation</th><th>Status</th><th>Signed</th></tr></thead>
            <tbody>
              {employees.map((e) => {
                const sigs = e.userId ? (sigsByUser.get(e.userId) || []) : [];
                const signedCount = new Set(sigs.map((s:any)=>`${s.registerItemId||''}|${s.documentTitle}`)).size;
                return (
                  <tr key={e.id}>
                    <td className="font-medium">{e.firstName} {e.lastName || ''}</td>
                    <td className="text-sm">{e.email || '-'}</td>
                    <td className="text-sm">{e.phone || '-'}</td>
                    <td className="text-sm">{e.department || '-'}</td>
                    <td className="text-sm">{e.designation || '-'}</td>
                    <td><span className={`badge ${e.status === 'ACTIVE' ? 'badge-success' : 'badge-muted'}`}>{e.status}</span></td>
                    <td className="text-sm">{signedCount} / {requiredDocs.length || 0}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold">Digital signature records</h2>
        <p className="text-sm text-slate-600 mt-1">All employee document signatures.</p>
        <div className="overflow-x-auto mt-3">
          <table className="table">
            <thead><tr><th>Signed at</th><th>Employee</th><th>Email</th><th>Document</th><th>Typed signature</th></tr></thead>
            <tbody>
              {(signatures as any[]).length === 0 && <tr><td colSpan={5} className="text-sm text-slate-500">No signatures yet.</td></tr>}
              {(signatures as any[]).map((s:any) => (
                <tr key={s.id}>
                  <td className="text-sm">{new Date(s.signedAt).toLocaleString()}</td>
                  <td className="text-sm font-medium">{s.fullName}</td>
                  <td className="text-sm text-slate-600">{s.email || '-'}</td>
                  <td className="text-sm">{s.documentTitle}</td>
                  <td className="text-sm">{s.fullName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
