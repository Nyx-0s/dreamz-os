import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { hasPermission, type SessionUser } from '@/lib/rbac';
import { LegalVault } from '@/components/admin/legal-vault';
import { LegalSign } from '@/components/legal-sign';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Legal & Compliance' };

export default async function LegalPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user as unknown as SessionUser | undefined;
  const isAdmin = !!user && (hasPermission(user, 'admin.*') || hasPermission(user, 'legal.*'));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Legal &amp; Compliance</h1>
        <p className="text-sm text-slate-600 mt-1">
          {isAdmin
            ? 'Manage company legal documents and review digital signature records.'
            : 'Review and digitally sign the required company documents. Type your full name to sign.'}
        </p>
      </div>

      <LegalSign isAdmin={isAdmin} currentName={session?.user?.name || ''} />

      {isAdmin && <LegalVault />}
    </div>
  );
}
