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
    return (
      <div className="card p-6 max-w-xl">
        <h1 className="text-xl font-bold">Employee Records</h1>
        <p className="text-sm text-slate-600 mt-2">This page is only available to the Super Admin.</p>
      </div>
    );
  }

  const [employees, signatures, registerItems] = await Promise.all([
    prisma.employee.findMany({
      where: { deletedAt: null },
      orderBy: [{ status: 'asc' }, { firstName: 'asc' }],
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, department: true, designation: true, status: true, userId: true },
    }),
    (prisma as any).legalSignature.findMany({
      orderBy: { signedAt: 'desc' },
      select: { id: true, userId: true, fullName: true, email: true, documentTitle: true, registerItemId: true, signedAt: true },
    }),
    prisma.legalRegisterItem.findMany({
      orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
      select: { id: true, title: true, category: true, status: true },
    }),
  ]);

  const sigsByUser = new Map<string, any[]>();
  for (const signature of signatures as any[]) {
    const current = sigsByUser.get(signature.userId) || [];
    current.push(signature);
    sigsByUser.set(signature.userId, current);
  }
  const requiredDocs = (registerItems as any[]).filter((doc) => doc.status !== 'NOT_APPLICABLE');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Employee Records</h1>
        <p className="text-sm text-slate-600 mt-1">Super Admin view - all employees and their legal document signatures.</p>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold">Employees ({employees.length})</h2>
        <div className="overflow-x-auto mt-3">
          <table className="table">
            <thead>
              <tr><th>Name</th><th>Email</th><th>Phone</th><th>Department</th><th>Designation</th><th>Status</th><th>Signed</th></tr>
            </thead>
            <tbody>
              {employees.map((employee) => {
                const employeeSignatures = employee.userId ? (sigsByUser.get(employee.userId) || []) : [];
                const signedCount = new Set(employeeSignatures.map((signature: any) => signature.registerItemId || signature.documentTitle)).size;
                return (
                  <tr key={employee.id}>
                    <td className="font-medium">{employee.firstName} {employee.lastName || ''}</td>
                    <td className="text-sm">{employee.email || '-'}</td>
                    <td className="text-sm">{employee.phone || '-'}</td>
                    <td className="text-sm">{employee.department || '-'}</td>
                    <td className="text-sm">{employee.designation || '-'}</td>
                    <td><span className="badge badge-muted">{employee.status}</span></td>
                    <td className="text-sm">{signedCount} / {requiredDocs.length}</td>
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
            <thead>
              <tr><th>Signed at</th><th>Employee</th><th>Email</th><th>Document</th><th>Typed signature</th></tr>
            </thead>
            <tbody>
              {(signatures as any[]).length === 0 && <tr><td colSpan={5} className="text-sm text-slate-500">No signatures yet.</td></tr>}
              {(signatures as any[]).map((signature: any) => (
                <tr key={signature.id}>
                  <td className="text-sm">{new Date(signature.signedAt).toLocaleString()}</td>
                  <td className="text-sm font-medium">{signature.fullName}</td>
                  <td className="text-sm text-slate-600">{signature.email || '-'}</td>
                  <td className="text-sm">{signature.documentTitle}</td>
                  <td className="text-sm">{signature.fullName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
