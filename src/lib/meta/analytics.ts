import { prisma } from '@/lib/prisma';
import { getMetaConfigurationStatus } from './config';

/**
 * Privacy-minimized aggregate Meta Lead Ads analytics for Dreamz Intelligence.
 * Strictly zero raw lead PII (no names, emails, phones, or raw form field values).
 * Computes Cost Per Lead (CPL) ONLY when verified MetaAdSpendRecord data exists.
 */
export async function buildMetaLeadAnalytics(params: { startDate?: Date; endDate?: Date } = {}) {
  const endDate = params.endDate ?? new Date();
  const startDate = params.startDate ?? new Date(endDate.getTime() - 30 * 24 * 60 * 60 * 1000);

  const leadWhere = {
    deletedAt: null,
    metaLeadId: { not: null },
    createdAt: { gte: startDate, lte: endDate },
  };

  const [leads, receipts, verifiedSpend] = await Promise.all([
    prisma.lead.findMany({
      where: leadWhere,
      select: {
        id: true,
        status: true,
        metaCampaignId: true,
        metaAdSetId: true,
        metaAdId: true,
        metaFormId: true,
        metaPageId: true,
        metaCreatedTime: true,
        createdAt: true,
      },
    }),
    prisma.metaLeadWebhookReceipt.findMany({
      where: { receivedAt: { gte: startDate, lte: endDate } },
      select: { status: true, deadLetteredAt: true },
    }),
    prisma.metaAdSpendRecord.findMany({
      where: { verified: true, date: { gte: startDate, lte: endDate } },
      select: { campaignId: true, adsetId: true, adId: true, spendAmount: true, currency: true },
    }),
  ]);

  const byCampaign = new Map<string, { leads: number; converted: number; spend: number | null }>();
  const byAdSet = new Map<string, { leads: number; converted: number; spend: number | null }>();
  const byAd = new Map<string, { leads: number; converted: number; spend: number | null }>();
  const byForm = new Map<string, { leads: number; converted: number }>();
  const daily = new Map<string, number>();
  const weekly = new Map<string, number>();
  const monthly = new Map<string, number>();

  let withCampaign = 0;
  let withAdSet = 0;
  let withAd = 0;
  let withForm = 0;

  for (const l of leads) {
    const isConverted = l.status === 'CONVERTED';
    if (l.metaCampaignId) withCampaign += 1;
    if (l.metaAdSetId) withAdSet += 1;
    if (l.metaAdId) withAd += 1;
    if (l.metaFormId) withForm += 1;

    const cKey = l.metaCampaignId || 'UNATTRIBUTED';
    const c = byCampaign.get(cKey) ?? { leads: 0, converted: 0, spend: null };
    c.leads += 1;
    if (isConverted) c.converted += 1;
    byCampaign.set(cKey, c);

    const asKey = l.metaAdSetId || 'UNATTRIBUTED';
    const as = byAdSet.get(asKey) ?? { leads: 0, converted: 0, spend: null };
    as.leads += 1;
    if (isConverted) as.converted += 1;
    byAdSet.set(asKey, as);

    const aKey = l.metaAdId || 'UNATTRIBUTED';
    const a = byAd.get(aKey) ?? { leads: 0, converted: 0, spend: null };
    a.leads += 1;
    if (isConverted) a.converted += 1;
    byAd.set(aKey, a);

    const fKey = l.metaFormId || 'UNATTRIBUTED';
    const f = byForm.get(fKey) ?? { leads: 0, converted: 0 };
    f.leads += 1;
    if (isConverted) f.converted += 1;
    byForm.set(fKey, f);

    const ts = l.metaCreatedTime ?? l.createdAt;
    const dayKey = ts.toISOString().slice(0, 10);
    daily.set(dayKey, (daily.get(dayKey) ?? 0) + 1);

    const monthKey = ts.toISOString().slice(0, 7);
    monthly.set(monthKey, (monthly.get(monthKey) ?? 0) + 1);

    const weekStart = new Date(Date.UTC(ts.getUTCFullYear(), ts.getUTCMonth(), ts.getUTCDate() - ts.getUTCDay()));
    const weekKey = weekStart.toISOString().slice(0, 10);
    weekly.set(weekKey, (weekly.get(weekKey) ?? 0) + 1);
  }

  let totalVerifiedSpend = 0;
  const hasVerifiedSpend = verifiedSpend.length > 0;
  let currency = 'INR';
  for (const s of verifiedSpend) {
    currency = s.currency || currency;
    totalVerifiedSpend += s.spendAmount;
    if (s.campaignId) {
      const c = byCampaign.get(s.campaignId) ?? { leads: 0, converted: 0, spend: 0 };
      c.spend = (c.spend ?? 0) + s.spendAmount;
      byCampaign.set(s.campaignId, c);
    }
    if (s.adsetId) {
      const as = byAdSet.get(s.adsetId) ?? { leads: 0, converted: 0, spend: 0 };
      as.spend = (as.spend ?? 0) + s.spendAmount;
      byAdSet.set(s.adsetId, as);
    }
    if (s.adId) {
      const a = byAd.get(s.adId) ?? { leads: 0, converted: 0, spend: 0 };
      a.spend = (a.spend ?? 0) + s.spendAmount;
      byAd.set(s.adId, a);
    }
  }

  const totalReceipts = receipts.length;
  const duplicates = receipts.filter((r) => r.status === 'DUPLICATE').length;
  const failed = receipts.filter((r) => r.status === 'FAILED').length;
  const requiresReview = receipts.filter((r) => r.status === 'REQUIRES_REVIEW').length;
  const deadLettered = receipts.filter((r) => Boolean(r.deadLetteredAt)).length;
  const totalLeads = leads.length;

  const cfg = getMetaConfigurationStatus();

  return {
    generatedAt: new Date().toISOString(),
    source: 'DREAMZ_OS_META_LEADS',
    provenance: 'CONNECTED',
    period: { startDate: startDate.toISOString(), endDate: endDate.toISOString() },
    readiness: {
      implemented: cfg.implemented,
      configured: cfg.configured,
      businessVerificationStatus: cfg.businessVerificationStatus,
      productionVerified: totalLeads > 0,
    },
    totals: {
      totalLeads,
      convertedLeads: leads.filter((l) => l.status === 'CONVERTED').length,
      totalReceipts,
      duplicates,
      failed,
      requiresReview,
      deadLettered,
      duplicateRate: totalReceipts > 0 ? Number((duplicates / totalReceipts).toFixed(4)) : null,
      failureRate: totalReceipts > 0 ? Number((failed / totalReceipts).toFixed(4)) : null,
      verifiedSpend: hasVerifiedSpend ? Number(totalVerifiedSpend.toFixed(2)) : null,
      currency: hasVerifiedSpend ? currency : null,
      costPerLead: hasVerifiedSpend && totalLeads > 0 ? Number((totalVerifiedSpend / totalLeads).toFixed(2)) : null,
    },
    attributionCompleteness: {
      campaignPct: totalLeads > 0 ? Number(((withCampaign / totalLeads) * 100).toFixed(1)) : null,
      adSetPct: totalLeads > 0 ? Number(((withAdSet / totalLeads) * 100).toFixed(1)) : null,
      adPct: totalLeads > 0 ? Number(((withAd / totalLeads) * 100).toFixed(1)) : null,
      formPct: totalLeads > 0 ? Number(((withForm / totalLeads) * 100).toFixed(1)) : null,
    },
    breakdowns: {
      byCampaign: Array.from(byCampaign.entries()).map(([campaignId, d]) => ({
        campaignId,
        leads: d.leads,
        converted: d.converted,
        conversionRate: d.leads > 0 ? Number((d.converted / d.leads).toFixed(4)) : null,
        verifiedSpend: d.spend !== null ? Number(d.spend.toFixed(2)) : null,
        costPerLead: d.spend !== null && d.leads > 0 ? Number((d.spend / d.leads).toFixed(2)) : null,
      })),
      byAdSet: Array.from(byAdSet.entries()).map(([adsetId, d]) => ({
        adsetId,
        leads: d.leads,
        converted: d.converted,
        conversionRate: d.leads > 0 ? Number((d.converted / d.leads).toFixed(4)) : null,
        verifiedSpend: d.spend !== null ? Number(d.spend.toFixed(2)) : null,
        costPerLead: d.spend !== null && d.leads > 0 ? Number((d.spend / d.leads).toFixed(2)) : null,
      })),
      byAd: Array.from(byAd.entries()).map(([adId, d]) => ({
        adId,
        leads: d.leads,
        converted: d.converted,
        conversionRate: d.leads > 0 ? Number((d.converted / d.leads).toFixed(4)) : null,
        verifiedSpend: d.spend !== null ? Number(d.spend.toFixed(2)) : null,
        costPerLead: d.spend !== null && d.leads > 0 ? Number((d.spend / d.leads).toFixed(2)) : null,
      })),
      byForm: Array.from(byForm.entries()).map(([formId, d]) => ({
        formId,
        leads: d.leads,
        converted: d.converted,
        conversionRate: d.leads > 0 ? Number((d.converted / d.leads).toFixed(4)) : null,
      })),
    },
    volumes: {
      daily: Array.from(daily.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count })),
      weekly: Array.from(weekly.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([weekStart, count]) => ({ weekStart, count })),
      monthly: Array.from(monthly.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) => ({ month, count })),
    },
  };
}

export async function buildMetaAdminStatusSummary() {
  const cfg = getMetaConfigurationStatus();
  const [countsRaw, lastReceipt, lastImport, recentReceipts, pendingJobs, deadLetterCount] = await Promise.all([
    prisma.metaLeadWebhookReceipt.groupBy({
      by: ['status'],
      _count: { _all: true },
    }),
    prisma.metaLeadWebhookReceipt.findFirst({
      orderBy: { receivedAt: 'desc' },
      select: { receivedAt: true, status: true, platformLeadId: true },
    }),
    prisma.metaLeadWebhookReceipt.findFirst({
      where: { status: 'IMPORTED' },
      orderBy: { processedAt: 'desc' },
      select: { processedAt: true, platformLeadId: true, leadId: true },
    }),
    prisma.metaLeadWebhookReceipt.findMany({
      orderBy: { receivedAt: 'desc' },
      take: 30,
      select: {
        id: true,
        platformLeadId: true,
        pageId: true,
        formId: true,
        campaignId: true,
        adsetId: true,
        adId: true,
        status: true,
        attempts: true,
        maxAttempts: true,
        lastErrorCode: true,
        lastErrorMessage: true,
        deadLetteredAt: true,
        nextRetryAt: true,
        receivedAt: true,
        processedAt: true,
        leadId: true,
      },
    }),
    prisma.metaLeadJob.count({ where: { status: { in: ['QUEUED', 'PROCESSING'] } } }),
    prisma.metaLeadWebhookReceipt.count({ where: { deadLetteredAt: { not: null } } }),
  ]);

  const byStatus: Record<string, number> = {};
  let totalNotifications = 0;
  for (const row of countsRaw) {
    byStatus[row.status] = row._count._all;
    totalNotifications += row._count._all;
  }

  return {
    configuration: cfg,
    lifecycle: {
      implemented: true,
      configured: cfg.configured,
      authorized: false, // Requires live verified Graph API check
      webhookSubscribed: false, // Requires live verified subscribed_apps check
      productionVerified: (byStatus.IMPORTED ?? 0) > 0,
    },
    stats: {
      totalNotifications,
      imported: byStatus.IMPORTED ?? 0,
      duplicates: byStatus.DUPLICATE ?? 0,
      failed: byStatus.FAILED ?? 0,
      requiresReview: byStatus.REQUIRES_REVIEW ?? 0,
      pendingJobs,
      deadLettered: deadLetterCount,
    },
    lastWebhookReceivedAt: lastReceipt?.receivedAt?.toISOString() ?? null,
    lastSuccessfulImportAt: lastImport?.processedAt?.toISOString() ?? null,
    recentReceipts,
  };
}
