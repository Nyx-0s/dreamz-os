import { redirect } from 'next/navigation';
import { getSessionUser, isManagerRole, hasPermission } from '@/lib/rbac';
import { buildMetaAdminStatusSummary } from '@/lib/meta/analytics';
import { MetaLeadAdsPanel } from '@/components/meta-lead-ads-panel';

export const dynamic = 'force-dynamic';

export default async function MetaLeadAdsSettingsPage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  if (!isManagerRole(user) && !hasPermission(user, 'settings.*') && !hasPermission(user, 'admin.*')) {
    return <div className="card p-6 text-sm text-rose-700">Forbidden: Manager or Settings admin permissions required.</div>;
  }

  const summary = await buildMetaAdminStatusSummary();
  return (
    <MetaLeadAdsPanel
      initial={{
        ...summary,
        recentReceipts: summary.recentReceipts.map((r) => ({
          ...r,
          deadLetteredAt: r.deadLetteredAt ? r.deadLetteredAt.toISOString() : null,
          nextRetryAt: r.nextRetryAt ? r.nextRetryAt.toISOString() : null,
          receivedAt: r.receivedAt.toISOString(),
          processedAt: r.processedAt ? r.processedAt.toISOString() : null,
        })),
      }}
    />
  );
}
