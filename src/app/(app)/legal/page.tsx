import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { hasPermission, type SessionUser } from '@/lib/rbac';
import { LegalVault } from '@/components/admin/legal-vault';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Legal & Compliance' };

export default async function LegalPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user as unknown as SessionUser | undefined;

  // Same gate as /api/legal/*: admin-level access only (Super Admin, MD, CEO by role;
  // a Super Admin may grant `admin.*` to someone else through Settings -> Users & access).
  if (!user || !hasPermission(user, 'admin.*')) {
    return (
      <div className="card p-6 max-w-xl">
        <h1 className="text-xl font-bold">Legal &amp; Compliance</h1>
        <p className="text-sm text-slate-600 mt-2">
          This section holds the company&apos;s legal documents and is limited to admins (Super Admin, MD, CEO). Ask the
          Super Admin if you need access — it can be granted from Settings → Users &amp; access.
        </p>
      </div>
    );
  }

  return <LegalVault />;
}
