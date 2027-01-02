import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { auditLog } from '@/lib/audit';
import { getMetaRuntimeConfig, redactMetaSecrets } from './config';
import { fetchLeadFromGraph, MetaGraphError, type MetaFieldEntry, type MetaRetrievedLead } from './graph-client';
import { computeJobIdempotencyKey, computeWebhookDedupeKey, verifySignature } from './security';

const SOURCE_NAME = 'Meta Ads';

export const metaWebhookChangeValueSchema = z.object({
  leadgen_id: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).refine((v) => /^[0-9]+$/.test(v), 'Invalid leadgen_id'),
  page_id: z.union([z.string(), z.number()]).optional().transform((v) => (v !== undefined ? String(v).trim() : undefined)),
  form_id: z.union([z.string(), z.number()]).optional().transform((v) => (v !== undefined ? String(v).trim() : undefined)),
  ad_id: z.union([z.string(), z.number()]).optional().transform((v) => (v !== undefined ? String(v).trim() : undefined)),
  adgroup_id: z.union([z.string(), z.number()]).optional().transform((v) => (v !== undefined ? String(v).trim() : undefined)),
  adset_id: z.union([z.string(), z.number()]).optional().transform((v) => (v !== undefined ? String(v).trim() : undefined)),
  campaign_id: z.union([z.string(), z.number()]).optional().transform((v) => (v !== undefined ? String(v).trim() : undefined)),
  created_time: z.union([z.string(), z.number()]).optional(),
});

export const metaWebhookPayloadSchema = z.object({
  object: z.string().optional(),
  entry: z.array(
    z.object({
      id: z.union([z.string(), z.number()]).optional().transform((v) => (v !== undefined ? String(v).trim() : undefined)),
      time: z.union([z.string(), z.number()]).optional(),
      changes: z.array(
        z.object({
          field: z.string(),
          value: z.record(z.string(), z.unknown()),
        }),
      ).default([]),
    }),
  ).default([]),
});

export function computeRetryBackoffMs(attempt: number, baseMs = 30_000, maxMs = 3_600_000): number {
  const exp = Math.max(0, attempt - 1);
  return Math.min(baseMs * Math.pow(2, exp), maxMs);
}

function parseMetaTimestamp(raw: unknown): Date | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof raw === 'string') {
    if (/^\d+$/.test(raw.trim())) {
      const n = Number(raw.trim());
      const ms = n > 1e12 ? n : n * 1000;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function extractLeadContactFields(fieldData?: MetaFieldEntry[]): {
  fullName: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  interestedService: string | null;
  rawMap: Record<string, string[]>;
} {
  const rawMap: Record<string, string[]> = {};
  const firstValue: Record<string, string> = {};
  for (const entry of fieldData ?? []) {
    if (!entry?.name) continue;
    const key = entry.name.trim();
    const values = Array.isArray(entry.values) ? entry.values.map((v) => String(v ?? '').trim()).filter(Boolean) : [];
    rawMap[key] = values;
    if (values[0]) firstValue[key.toLowerCase()] = values[0];
  }

  const email = firstValue.email || firstValue.work_email || null;
  const phone = firstValue.phone_number || firstValue.phone || firstValue.mobile || null;
  const explicitFirst = firstValue.first_name || null;
  const explicitLast = firstValue.last_name || null;
  const fullName =
    firstValue.full_name ||
    firstValue.name ||
    ([explicitFirst, explicitLast].filter(Boolean).join(' ') || null);

  let firstName = explicitFirst;
  let lastName = explicitLast;
  if (!firstName && fullName) {
    const parts = fullName.trim().split(/\s+/);
    firstName = parts[0] || null;
    if (!lastName && parts.length > 1) lastName = parts.slice(1).join(' ');
  }

  const interestedService =
    firstValue.interested_service ||
    firstValue.course ||
    firstValue.service ||
    firstValue.program ||
    firstValue.country ||
    null;

  return { fullName, firstName, lastName, email, phone, interestedService, rawMap };
}

export interface IngestWebhookResult {
  httpStatus: number;
  accepted: number;
  duplicates: number;
  rejectedPageMismatch: number;
  invalidEvents: number;
  receiptIds: string[];
  error?: string;
}

/**
 * Fast, durable webhook ingestion.
 * - Fails closed on invalid HMAC-SHA256 signature.
 * - Validates payload schema & subscribed Page ID.
 * - Never calls Meta Graph API synchronously inside the webhook HTTP handler.
 * - Never trusts webhook payload field_data as a complete lead record.
 */
export async function ingestMetaWebhookPayload(
  rawBody: string,
  signatureHeader: string | null,
  opts: { expectedPageId?: string; secretOverride?: string | null } = {},
): Promise<IngestWebhookResult> {
  if (!verifySignature(rawBody, signatureHeader, opts.secretOverride)) {
    return {
      httpStatus: 401,
      accepted: 0,
      duplicates: 0,
      rejectedPageMismatch: 0,
      invalidEvents: 0,
      receiptIds: [],
      error: 'Invalid X-Hub-Signature-256 signature',
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody || '{}');
  } catch {
    return {
      httpStatus: 400,
      accepted: 0,
      duplicates: 0,
      rejectedPageMismatch: 0,
      invalidEvents: 1,
      receiptIds: [],
      error: 'Malformed JSON webhook body',
    };
  }

  const parsedPayload = metaWebhookPayloadSchema.safeParse(parsedJson);
  if (!parsedPayload.success) {
    return {
      httpStatus: 400,
      accepted: 0,
      duplicates: 0,
      rejectedPageMismatch: 0,
      invalidEvents: 1,
      receiptIds: [],
      error: 'Invalid Meta webhook payload structure',
    };
  }

  if (parsedPayload.data.object && parsedPayload.data.object !== 'page') {
    return {
      httpStatus: 400,
      accepted: 0,
      duplicates: 0,
      rejectedPageMismatch: 0,
      invalidEvents: 1,
      receiptIds: [],
      error: `Unsupported webhook object: ${parsedPayload.data.object}`,
    };
  }

  const configuredPageId = (opts.expectedPageId ?? getMetaRuntimeConfig().pageId).trim();
  let accepted = 0;
  let duplicates = 0;
  let rejectedPageMismatch = 0;
  let invalidEvents = 0;
  const receiptIds: string[] = [];

  for (const entry of parsedPayload.data.entry) {
    for (const change of entry.changes) {
      if (change.field !== 'leadgen') continue;

      const val = metaWebhookChangeValueSchema.safeParse(change.value);
      if (!val.success) {
        invalidEvents += 1;
        continue;
      }

      const v = val.data;
      const pageId = v.page_id || entry.id || '';
      if (!pageId || pageId !== configuredPageId) {
        rejectedPageMismatch += 1;
        await auditLog({
          actorId: null,
          action: 'REJECT',
          entityType: 'MetaLeadWebhook',
          entityId: v.leadgen_id,
          summary: 'Rejected Meta leadgen webhook due to Page ID mismatch',
          after: { receivedPageId: pageId || 'missing', expectedPageId: configuredPageId },
        });
        continue;
      }

      const dedupeKey = computeWebhookDedupeKey(pageId, v.leadgen_id, v.created_time ?? entry.time ?? null);
      const jobKey = computeJobIdempotencyKey(v.leadgen_id);
      const eventCreatedTime = parseMetaTimestamp(v.created_time ?? entry.time);

      // Persist ONLY non-PII metadata inside redactedPayload.
      const redactedPayload = redactMetaSecrets({
        object: parsedPayload.data.object ?? 'page',
        entryId: entry.id ?? null,
        field: change.field,
        leadgen_id: v.leadgen_id,
        page_id: pageId,
        form_id: v.form_id ?? null,
        ad_id: v.ad_id ?? null,
        adset_id: v.adset_id ?? v.adgroup_id ?? null,
        campaign_id: v.campaign_id ?? null,
        created_time: v.created_time ?? entry.time ?? null,
      }) as Prisma.InputJsonValue;

      try {
        const receipt = await prisma.$transaction(async (tx) => {
          const created = await tx.metaLeadWebhookReceipt.create({
            data: {
              dedupeKey,
              platformLeadId: v.leadgen_id,
              pageId,
              formId: v.form_id ?? null,
              adId: v.ad_id ?? null,
              adsetId: v.adset_id ?? v.adgroup_id ?? null,
              campaignId: v.campaign_id ?? null,
              eventCreatedTime,
              signatureValid: true,
              status: 'QUEUED',
              redactedPayload,
              queuedAt: new Date(),
            },
          });

          // Create durable job if no job exists for this platformLeadId yet.
          const existingJob = await tx.metaLeadJob.findUnique({ where: { idempotencyKey: jobKey } });
          if (!existingJob) {
            await tx.metaLeadJob.create({
              data: {
                receiptId: created.id,
                idempotencyKey: jobKey,
                status: 'QUEUED',
                availableAt: new Date(),
              },
            });
          } else {
            await tx.metaLeadWebhookReceipt.update({
              where: { id: created.id },
              data: { status: 'DUPLICATE', processedAt: new Date() },
            });
          }

          return { created, wasDuplicateJob: Boolean(existingJob) };
        });

        receiptIds.push(receipt.created.id);
        if (receipt.wasDuplicateJob) {
          duplicates += 1;
        } else {
          accepted += 1;
        }
      } catch (err: unknown) {
        const prismaErr = err as { code?: string };
        if (prismaErr?.code === 'P2002') {
          duplicates += 1;
          continue;
        }
        throw err;
      }
    }
  }

  return {
    httpStatus: rejectedPageMismatch > 0 && accepted === 0 && duplicates === 0 ? 403 : 200,
    accepted,
    duplicates,
    rejectedPageMismatch,
    invalidEvents,
    receiptIds,
    ...(rejectedPageMismatch > 0 && accepted === 0 && duplicates === 0
      ? { error: 'Subscribed Page ID mismatch' }
      : {}),
  };
}

/**
 * Processes a single durable MetaLeadJob:
 * - Fetches full lead + ad attribution from Meta Graph API.
 * - Maps fields cleanly without inventing missing values.
 * - Creates CRM Lead exactly once using DB uniqueness (metaLeadId + externalRef).
 * - Handles duplicates, missing contact info (REQUIRES_REVIEW), transient retry backoff, and dead-lettering.
 */
export async function processMetaLeadJob(
  jobId: string,
  opts: {
    workerId?: string;
    fetchLeadFn?: (leadgenId: string) => Promise<MetaRetrievedLead>;
  } = {},
): Promise<{ status: 'IMPORTED' | 'DUPLICATE' | 'FAILED' | 'REQUIRES_REVIEW' | 'SKIPPED'; leadId?: string; errorCode?: string }> {
  const workerId = opts.workerId ?? 'meta-lead-worker';
  const staleBefore = new Date(Date.now() - 5 * 60_000);
  const job = await prisma.metaLeadJob.findUnique({
    where: { id: jobId },
    include: { receipt: true },
  });
  if (!job) return { status: 'SKIPPED' };
  if (job.status === 'IMPORTED' || job.status === 'DUPLICATE' || job.status === 'REQUIRES_REVIEW') {
    return { status: job.status, leadId: job.receipt.leadId ?? undefined };
  }

  // Atomic compare-and-swap lock prevents concurrent cron workers from double-processing a job.
  const claim = await prisma.metaLeadJob.updateMany({
    where: {
      id: job.id,
      OR: [
        { status: { in: ['QUEUED', 'FAILED'] }, finishedAt: null },
        { status: 'PROCESSING', lockedAt: { lt: staleBefore } },
      ],
    },
    data: {
      status: 'PROCESSING',
      attempts: { increment: 1 },
      lockedAt: new Date(),
      workerId,
    },
  });
  if (claim.count === 0) {
    return { status: 'SKIPPED' };
  }

  const nextAttempt = job.attempts + 1;
  await prisma.metaLeadWebhookReceipt.update({
    where: { id: job.receiptId },
    data: { status: 'PROCESSING', attempts: nextAttempt, startedAt: new Date() },
  });

  const platformLeadId = job.receipt.platformLeadId;
  const externalRef = `meta:${platformLeadId}`;

  // Fast idempotency check before calling Graph API.
  const existingLead = await prisma.lead.findFirst({
    where: { OR: [{ metaLeadId: platformLeadId }, { externalRef }] },
    select: { id: true },
  });
  if (existingLead) {
    await prisma.$transaction([
      prisma.metaLeadJob.update({
        where: { id: job.id },
        data: { status: 'DUPLICATE', finishedAt: new Date(), lockedAt: null, lastErrorCode: null, lastErrorMessage: null },
      }),
      prisma.metaLeadWebhookReceipt.update({
        where: { id: job.receiptId },
        data: { status: 'DUPLICATE', leadId: existingLead.id, processedAt: new Date(), nextRetryAt: null },
      }),
    ]);
    return { status: 'DUPLICATE', leadId: existingLead.id };
  }

  try {
    const fetchFn = opts.fetchLeadFn ?? ((id: string) => fetchLeadFromGraph(id));
    const leadData = await fetchFn(platformLeadId);
    const extracted = extractLeadContactFields(leadData.field_data);

    const formId = leadData.form_id ?? job.receipt.formId ?? null;
    const adId = leadData.ad_id ?? job.receipt.adId ?? null;
    const adsetId = leadData.adset_id ?? job.receipt.adsetId ?? null;
    const campaignId = leadData.campaign_id ?? job.receipt.campaignId ?? null;
    const pageId = job.receipt.pageId;
    const metaCreatedTime = parseMetaTimestamp(leadData.created_time) ?? job.receipt.eventCreatedTime;

    const redactedGraph = redactMetaSecrets({
      id: leadData.id,
      created_time: leadData.created_time ?? null,
      form_id: formId,
      ad_id: adId,
      adset_id: adsetId,
      campaign_id: campaignId,
      ad_name: leadData.ad_name ?? null,
      adset_name: leadData.adset_name ?? null,
      campaign_name: leadData.campaign_name ?? null,
      is_organic: leadData.is_organic ?? null,
      fieldKeys: Object.keys(extracted.rawMap),
    }) as Prisma.InputJsonValue;

    // Never silently drop a lead lacking phone/email — park in REQUIRES_REVIEW!
    if (!extracted.phone && !extracted.email) {
      await prisma.$transaction([
        prisma.metaLeadJob.update({
          where: { id: job.id },
          data: {
            status: 'REQUIRES_REVIEW',
            lastErrorCode: 'MISSING_CONTACT_INFO',
            lastErrorMessage: 'Lead retrieved without email or phone_number; requires manual review.',
            lockedAt: null,
            finishedAt: new Date(),
          },
        }),
        prisma.metaLeadWebhookReceipt.update({
          where: { id: job.receiptId },
          data: {
            status: 'REQUIRES_REVIEW',
            formId,
            adId,
            adsetId,
            campaignId,
            graphResponseRedacted: redactedGraph,
            lastErrorCode: 'MISSING_CONTACT_INFO',
            lastErrorMessage: 'Lead retrieved without email or phone_number; requires manual review.',
            processedAt: new Date(),
          },
        }),
      ]);
      await auditLog({
        actorId: null,
        action: 'REVIEW_REQUIRED',
        entityType: 'MetaLeadWebhookReceipt',
        entityId: job.receiptId,
        summary: `Meta lead ${platformLeadId} parked for review (missing phone and email)`,
        after: { formId, adId, adsetId, campaignId },
      });
      return { status: 'REQUIRES_REVIEW', errorCode: 'MISSING_CONTACT_INFO' };
    }

    const createdLead = await prisma.$transaction(async (tx) => {
      const source = await tx.leadSource.upsert({
        where: { name: SOURCE_NAME },
        update: {},
        create: { name: SOURCE_NAME },
      });

      let campaign = null;
      if (campaignId || leadData.campaign_name) {
        const campaignLabel = leadData.campaign_name || `Meta Campaign ${campaignId}`;
        campaign = await tx.campaign.findFirst({ where: { name: campaignLabel, channel: 'Meta' } });
        if (!campaign) {
          campaign = await tx.campaign.create({
            data: { name: campaignLabel, channel: 'Meta', notes: campaignId ? `meta_campaign_id=${campaignId}` : null },
          });
        }
      }

      const orFilters: Prisma.PersonWhereInput[] = [];
      if (extracted.phone) orFilters.push({ phone: extracted.phone });
      if (extracted.email) orFilters.push({ email: extracted.email });

      let person = await tx.person.findFirst({
        where: { deletedAt: null, OR: orFilters },
      });
      if (!person) {
        person = await tx.person.create({
          data: {
            firstName: extracted.firstName || 'Meta',
            lastName: extracted.lastName || null,
            phone: extracted.phone,
            email: extracted.email,
          },
        });
      }

      const lead = await tx.lead.create({
        data: {
          personId: person.id,
          sourceId: source.id,
          campaignId: campaign?.id ?? null,
          vertical: 'GENERAL',
          status: 'NEW',
          interestedService: extracted.interestedService,
          notes: `Meta Lead Ads intake (leadgen_id=${platformLeadId}${formId ? `, form_id=${formId}` : ''})`,
          externalRef,
          metaLeadId: platformLeadId,
          metaPageId: pageId,
          metaFormId: formId,
          metaCampaignId: campaignId,
          metaAdSetId: adsetId,
          metaAdId: adId,
          metaCreatedTime,
          metaRawFields: extracted.rawMap as Prisma.InputJsonValue,
        },
      });

      await tx.metaLeadJob.update({
        where: { id: job.id },
        data: { status: 'IMPORTED', lockedAt: null, finishedAt: new Date(), lastErrorCode: null, lastErrorMessage: null },
      });

      await tx.metaLeadWebhookReceipt.update({
        where: { id: job.receiptId },
        data: {
          status: 'IMPORTED',
          leadId: lead.id,
          formId,
          adId,
          adsetId,
          campaignId,
          graphResponseRedacted: redactedGraph,
          lastErrorCode: null,
          lastErrorMessage: null,
          nextRetryAt: null,
          deadLetteredAt: null,
          processedAt: new Date(),
        },
      });

      return lead;
    });

    // Zero PII in audit logs or notifications!
    await auditLog({
      actorId: null,
      action: 'CREATE',
      entityType: 'Lead',
      entityId: createdLead.id,
      summary: `Meta lead imported (${platformLeadId})`,
      after: {
        source: SOURCE_NAME,
        metaLeadId: platformLeadId,
        metaPageId: pageId,
        metaFormId: formId,
        metaCampaignId: campaignId,
        metaAdSetId: adsetId,
        metaAdId: adId,
      },
    });

    return { status: 'IMPORTED', leadId: createdLead.id };
  } catch (err: unknown) {
    const prismaErr = err as { code?: string };
    if (prismaErr?.code === 'P2002') {
      const existing = await prisma.lead.findFirst({
        where: { OR: [{ metaLeadId: platformLeadId }, { externalRef }] },
        select: { id: true },
      });
      await prisma.$transaction([
        prisma.metaLeadJob.update({
          where: { id: job.id },
          data: { status: 'DUPLICATE', lockedAt: null, finishedAt: new Date() },
        }),
        prisma.metaLeadWebhookReceipt.update({
          where: { id: job.receiptId },
          data: { status: 'DUPLICATE', leadId: existing?.id ?? null, processedAt: new Date() },
        }),
      ]);
      return { status: 'DUPLICATE', leadId: existing?.id };
    }

    const errorCode = err instanceof MetaGraphError ? err.code : 'PROCESSING_ERROR';
    const retryable = err instanceof MetaGraphError ? err.retryable : true;
    const errorMessage = redactMetaSecrets(err instanceof Error ? err.message : 'Meta lead processing failed').slice(0, 500);
    const shouldDeadLetter = !retryable || nextAttempt >= job.maxAttempts;
    const nextRetryAt = shouldDeadLetter ? null : new Date(Date.now() + computeRetryBackoffMs(nextAttempt));

    await prisma.$transaction([
      prisma.metaLeadJob.update({
        where: { id: job.id },
        data: {
          status: 'FAILED',
          lockedAt: null,
          lastErrorCode: errorCode,
          lastErrorMessage: errorMessage,
          availableAt: nextRetryAt ?? new Date(),
          finishedAt: shouldDeadLetter ? new Date() : null,
        },
      }),
      prisma.metaLeadWebhookReceipt.update({
        where: { id: job.receiptId },
        data: {
          status: 'FAILED',
          lastErrorCode: errorCode,
          lastErrorMessage: errorMessage,
          nextRetryAt,
          deadLetteredAt: shouldDeadLetter ? new Date() : null,
          processedAt: shouldDeadLetter ? new Date() : null,
        },
      }),
    ]);

    await auditLog({
      actorId: null,
      action: shouldDeadLetter ? 'DEAD_LETTER' : 'RETRY_SCHEDULED',
      entityType: 'MetaLeadWebhookReceipt',
      entityId: job.receiptId,
      summary: `Meta lead ${platformLeadId} failed (${errorCode}, attempt ${nextAttempt}/${job.maxAttempts})`,
      after: { errorCode, retryable, deadLettered: shouldDeadLetter },
    });

    return { status: 'FAILED', errorCode };
  }
}

export async function runMetaLeadWorkerBatch(opts: {
  limit?: number;
  workerId?: string;
  fetchLeadFn?: (leadgenId: string) => Promise<MetaRetrievedLead>;
} = {}) {
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const now = new Date();
  const staleBefore = new Date(now.getTime() - 5 * 60_000);
  const dueJobs = await prisma.metaLeadJob.findMany({
    where: {
      OR: [
        { status: 'QUEUED', availableAt: { lte: now } },
        { status: 'FAILED', finishedAt: null, availableAt: { lte: now } },
        { status: 'PROCESSING', lockedAt: { lt: staleBefore } },
      ],
    },
    orderBy: { availableAt: 'asc' },
    take: limit,
    select: { id: true },
  });

  const summary = { checked: dueJobs.length, imported: 0, duplicate: 0, failed: 0, requiresReview: 0, skipped: 0 };
  for (const job of dueJobs) {
    const res = await processMetaLeadJob(job.id, { workerId: opts.workerId, fetchLeadFn: opts.fetchLeadFn });
    if (res.status === 'IMPORTED') summary.imported += 1;
    else if (res.status === 'DUPLICATE') summary.duplicate += 1;
    else if (res.status === 'REQUIRES_REVIEW') summary.requiresReview += 1;
    else if (res.status === 'FAILED') summary.failed += 1;
    else summary.skipped += 1;
  }
  return summary;
}

export async function retryMetaReceipt(receiptId: string, actorId: string | null) {
  const receipt = await prisma.metaLeadWebhookReceipt.findUnique({
    where: { id: receiptId },
    include: { jobs: { orderBy: { createdAt: 'desc' }, take: 1 } },
  });
  if (!receipt) throw new Error('NOT_FOUND');

  await prisma.$transaction(async (tx) => {
    await tx.metaLeadWebhookReceipt.update({
      where: { id: receipt.id },
      data: {
        status: 'QUEUED',
        nextRetryAt: new Date(),
        deadLetteredAt: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        queuedAt: new Date(),
      },
    });
    const latestJob = receipt.jobs[0];
    if (latestJob) {
      await tx.metaLeadJob.update({
        where: { id: latestJob.id },
        data: {
          status: 'QUEUED',
          attempts: 0,
          availableAt: new Date(),
          lockedAt: null,
          finishedAt: null,
          lastErrorCode: null,
          lastErrorMessage: null,
        },
      });
    } else {
      await tx.metaLeadJob.create({
        data: {
          receiptId: receipt.id,
          idempotencyKey: computeJobIdempotencyKey(receipt.platformLeadId),
          status: 'QUEUED',
          availableAt: new Date(),
        },
      });
    }
  });

  await auditLog({
    actorId,
    action: 'RETRY',
    entityType: 'MetaLeadWebhookReceipt',
    entityId: receipt.id,
    summary: `Manual retry queued for Meta lead ${receipt.platformLeadId}`,
  });

  return { queued: true, receiptId: receipt.id };
}
