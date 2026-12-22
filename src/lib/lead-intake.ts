// Lead intake from Meta Lead Ads and Google Ads lead forms.
//  - Pure parsers (unit tested) turn the provider webhook payloads into a flat field map.
//  - ingestProviderLead() creates/links the Person + Lead exactly once per provider lead id,
//    records a LeadIntakeEvent (trace + idempotency) and fires the "new lead" automations
//    (WhatsApp message, AI qualification call).
import { prisma } from '@/lib/prisma';
import { auditLog } from '@/lib/audit';
import { onLeadCreated } from '@/lib/lead-automation';

export type IntakeProvider = 'META' | 'GOOGLE';

export const INTAKE_SOURCE_NAMES: Record<IntakeProvider, string> = {
  META: 'Meta Lead Ads',
  GOOGLE: 'Google Ads Lead Forms',
};

/** Digits only; Indian numbers: strip leading 0 / 91 so a 10-digit mobile is stored as 10 digits. */
export function normalizePhone(raw: unknown): string {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 13 && d.startsWith('091')) d = d.slice(3);
  return d;
}

export function splitFullName(full: string): { firstName: string; lastName?: string } {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '' };
  if (parts.length === 1) return { firstName: parts[0] };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

function normKey(k: string) {
  return String(k || '').trim().toUpperCase().replace(/[\s-]+/g, '_').replace(/[^A-Z0-9_]/g, '');
}

const ALIASES = {
  firstName: ['FIRST_NAME', 'FIRSTNAME', 'GIVEN_NAME'],
  lastName: ['LAST_NAME', 'LASTNAME', 'SURNAME', 'FAMILY_NAME'],
  fullName: ['FULL_NAME', 'FULLNAME', 'NAME', 'CUSTOMER_NAME', 'YOUR_NAME'],
  phone: ['PHONE_NUMBER', 'PHONE', 'MOBILE', 'MOBILE_NUMBER', 'WHATSAPP_NUMBER', 'CONTACT_NUMBER', 'PHONE_NUM', 'CONTACT_PHONE'],
  email: ['EMAIL', 'WORK_EMAIL', 'EMAIL_ADDRESS', 'E_MAIL'],
  service: ['SERVICE', 'INTERESTED_SERVICE', 'INTEREST', 'COURSE', 'PROGRAM', 'PROGRAMME', 'PRODUCT', 'INTERESTED_IN'],
  city: ['CITY', 'LOCATION', 'TOWN'],
  message: ['MESSAGE', 'REMARKS', 'QUESTION', 'COMMENTS', 'QUERY', 'NOTES'],
};
const KNOWN_KEYS = new Set(Object.values(ALIASES).flat());

export type MappedLead = {
  firstName: string;
  lastName?: string;
  email?: string;
  phone: string;
  service?: string;
  city?: string;
  message?: string;
  extras: { key: string; value: string }[];
};

/** Flat provider fields (any key style) -> lead fields. */
export function mapLeadFields(fields: Record<string, unknown>): MappedLead {
  const byKey: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields || {})) {
    const val = Array.isArray(v) ? v.join(', ') : v == null ? '' : String(v);
    const key = normKey(k);
    if (key && val.trim() && byKey[key] == null) byKey[key] = val.trim();
  }
  const pick = (names: string[]) => {
    for (const n of names) if (byKey[n]) return byKey[n];
    return '';
  };
  const full = pick(ALIASES.fullName);
  const split = full ? splitFullName(full) : { firstName: '' };
  const phone = normalizePhone(pick(ALIASES.phone));
  const email = pick(ALIASES.email);
  const service = pick(ALIASES.service);
  const city = pick(ALIASES.city);
  const message = pick(ALIASES.message);
  const firstName = pick(ALIASES.firstName) || split.firstName || 'Lead';
  const lastName = pick(ALIASES.lastName) || split.lastName || undefined;
  const extras = Object.entries(byKey)
    .filter(([k]) => !KNOWN_KEYS.has(k))
    .map(([key, value]) => ({ key, value }));
  return { firstName, lastName, email: email || undefined, phone, service: service || undefined, city: city || undefined, message: message || undefined, extras };
}

export type MetaLeadEvent = {
  leadgenId: string;
  formId?: string;
  adId?: string;
  campaignId?: string;
  createdTime?: number;
  fields: Record<string, string>;
};

/** Extract leadgen events from a Meta webhook body. `field_data` is present only on some payloads. */
export function parseMetaEvents(body: any): MetaLeadEvent[] {
  const out: MetaLeadEvent[] = [];
  const entries = Array.isArray(body?.entry) ? body.entry : [];
  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const ch of changes) {
      if (String(ch?.field || '') !== 'leadgen') continue;
      const v = ch?.value || {};
      const leadgenId = v.leadgen_id ? String(v.leadgen_id) : '';
      if (!leadgenId) continue;
      const fields: Record<string, string> = {};
      if (Array.isArray(v.field_data)) {
        for (const f of v.field_data) {
          const name = String(f?.name || '').trim();
          const val = Array.isArray(f?.values) ? f.values.filter((x: any) => x != null && x !== '').join(', ') : (f?.values ?? '');
          if (name && val !== '') fields[name] = String(val);
        }
      }
      out.push({
        leadgenId,
        formId: v.form_id ? String(v.form_id) : undefined,
        adId: v.ad_id ? String(v.ad_id) : undefined,
        campaignId: v.campaign_id ? String(v.campaign_id) : undefined,
        createdTime: v.created_time ? Number(v.created_time) : undefined,
        fields,
      });
    }
  }
  return out;
}

export type GoogleLeadForm = {
  leadId: string;
  gclId?: string;
  campaignId?: string;
  adGroupId?: string;
  fields: Record<string, string>;
};

function columnName(c: any) {
  return String(c?.column_name ?? c?.columnName ?? c?.name ?? '').trim();
}
function columnValue(c: any) {
  const v = c?.string_value ?? c?.stringValue ?? c?.value ?? '';
  return v == null ? '' : String(v).trim();
}

function fieldsFromColumnArray(arr: any[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const c of arr) {
    const name = columnName(c);
    const val = columnValue(c);
    if (name && val) fields[name] = val;
  }
  return fields;
}

/** Google Ads lead form webhook: application/x-www-form-urlencoded (also accepts JSON bodies). */
export function parseGoogleLeadForm(sp: URLSearchParams): GoogleLeadForm | null {
  const leadId = (sp.get('lead_id') || '').trim();
  const fields: Record<string, string> = {};
  const json = sp.get('user_column_data');
  if (json) {
    try {
      const arr = JSON.parse(json);
      if (Array.isArray(arr)) Object.assign(fields, fieldsFromColumnArray(arr));
    } catch { /* ignore malformed */ }
  }
  const indexed: Record<string, { name?: string; value?: string }> = {};
  for (const key of Array.from(new Set(Array.from(sp.keys())))) {
    const m = /^user_column_data\[(\d+)\]\[(column_name|string_value)\]$/.exec(key);
    if (!m) continue;
    const idx = m[1];
    indexed[idx] = { ...(indexed[idx] || {}) };
    if (m[2] === 'column_name') indexed[idx].name = sp.get(key) || '';
    else indexed[idx].value = sp.get(key) || '';
  }
  for (const { name, value } of Object.values(indexed)) {
    if (name && value) fields[name] = String(value).trim();
  }
  if (!leadId) return null;
  return {
    leadId,
    gclId: sp.get('gcl_id') || undefined,
    campaignId: sp.get('campaign_id') || undefined,
    adGroupId: sp.get('adgroup_id') || undefined,
    fields,
  };
}

export function parseGoogleLeadFormJson(body: any): GoogleLeadForm | null {
  const leadId = body?.lead_id != null ? String(body.lead_id).trim() : '';
  if (!leadId) return null;
  let arr: any[] = [];
  if (Array.isArray(body?.user_column_data)) arr = body.user_column_data;
  else if (body?.user_column_data && typeof body.user_column_data === 'object') {
    arr = Object.entries(body.user_column_data).map(([column_name, string_value]) => ({ column_name, string_value }));
  }
  return {
    leadId,
    gclId: body?.gcl_id != null ? String(body.gcl_id) : undefined,
    campaignId: body?.campaign_id != null ? String(body.campaign_id) : undefined,
    adGroupId: body?.adgroup_id != null ? String(body.adgroup_id) : undefined,
    fields: fieldsFromColumnArray(arr),
  };
}

export type IntakeResult = {
  status: 'IMPORTED' | 'DUPLICATE' | 'FAILED' | 'PENDING';
  leadId?: string;
  detail: string;
};

async function recordEvent(provider: IntakeProvider, externalId: string, status: string, detail: string, payload: any, leadId?: string | null) {
  return prisma.leadIntakeEvent.upsert({
    where: { provider_externalId: { provider, externalId } },
    update: { status, detail, leadId: leadId ?? null, payload: payload ?? undefined },
    create: { provider, externalId, status, detail, leadId: leadId ?? null, payload: payload ?? undefined },
  });
}

/** Record an event that could not be imported yet (e.g. Meta sent only a leadgen_id and no Page token is set). */
export async function recordPendingIntake(provider: IntakeProvider, externalId: string, status: 'PENDING' | 'FAILED' | 'NEEDS_CREDENTIALS', detail: string, payload?: any) {
  await recordEvent(provider, externalId, status, detail, payload, null).catch(() => null);
}

export async function ingestProviderLead(input: {
  provider: IntakeProvider;
  externalId: string;
  fields: Record<string, string>;
  raw?: any;
  meta?: { formId?: string; adId?: string; campaignId?: string };
}): Promise<IntakeResult> {
  const { provider } = input;
  const externalId = String(input.externalId || '').trim();
  const sourceName = INTAKE_SOURCE_NAMES[provider];
  if (!externalId) {
    return { status: 'FAILED', detail: 'Webhook payload had no lead id' };
  }

  const prior = await prisma.leadIntakeEvent.findUnique({ where: { provider_externalId: { provider, externalId } } });
  if (prior && prior.status === 'IMPORTED') {
    return { status: 'DUPLICATE', leadId: prior.leadId || undefined, detail: `Already imported (${prior.leadId})` };
  }
  if (prior && prior.status === 'DUPLICATE') {
    return { status: 'DUPLICATE', leadId: prior.leadId || undefined, detail: prior.detail || 'Already received' };
  }

  const mapped = mapLeadFields(input.fields || {});
  if (!mapped.phone && !mapped.email) {
    const detail = 'The form had no phone number or email address';
    await recordEvent(provider, externalId, 'FAILED', detail, input.raw, null);
    return { status: 'FAILED', detail };
  }

  const externalRef = `${provider.toLowerCase()}:${externalId}`;
  const externalLead = await prisma.lead.findFirst({ where: { externalRef, deletedAt: null }, select: { id: true } });
  if (externalLead) {
    await recordEvent(provider, externalId, 'DUPLICATE', 'Lead already exists for this provider lead id', input.raw, externalLead.id);
    return { status: 'DUPLICATE', leadId: externalLead.id, detail: 'Lead already exists for this provider lead id' };
  }

  // Same person again? Match on the phone variants or email, like the manual Create lead form.
  const phoneVariants = mapped.phone ? [mapped.phone, `+91${mapped.phone}`, `91${mapped.phone}`, `+91 ${mapped.phone}`] : [];
  let person = await prisma.person.findFirst({
    where: {
      deletedAt: null,
      OR: [...phoneVariants.map((phone) => ({ phone })), ...(mapped.email ? [{ email: mapped.email }] : [])],
    },
  });
  if (person) {
    const patch: any = {};
    if (!person.email && mapped.email) patch.email = mapped.email;
    if (!person.phone && mapped.phone) patch.phone = mapped.phone;
    if (!person.lastName && mapped.lastName) patch.lastName = mapped.lastName;
    if (!person.city && mapped.city) patch.city = mapped.city;
    if (Object.keys(patch).length) person = await prisma.person.update({ where: { id: person.id }, data: patch });
  } else {
    person = await prisma.person.create({
      data: { firstName: mapped.firstName, lastName: mapped.lastName || null, email: mapped.email || null, phone: mapped.phone || null, city: mapped.city || null },
    });
  }

  const source = await prisma.leadSource.upsert({ where: { name: sourceName }, update: {}, create: { name: sourceName } });

  // Optional default owner by email (LEAD_INTAKE_OWNER_EMAIL); otherwise the lead lands unassigned for managers to pick up.
  let ownerId: string | null = null;
  const ownerEmail = (process.env.LEAD_INTAKE_OWNER_EMAIL || '').trim().toLowerCase();
  if (ownerEmail) {
    const owner = await prisma.user.findFirst({ where: { email: ownerEmail, deletedAt: null, status: 'ACTIVE' }, select: { id: true } });
    ownerId = owner?.id || null;
  }

  const noteParts = [`Imported from ${sourceName}`];
  if (input.meta?.campaignId) noteParts.push(`campaign ${input.meta.campaignId}`);
  if (input.meta?.adId) noteParts.push(`ad ${input.meta.adId}`);
  if (input.meta?.formId) noteParts.push(`form ${input.meta.formId}`);
  if (mapped.city) noteParts.push(`city ${mapped.city}`);
  const noteLines = [noteParts.join(' · ')];
  if (mapped.message) noteLines.push(mapped.message);
  if (mapped.extras.length) noteLines.push(mapped.extras.map((e) => `${e.key}: ${e.value}`).join(' · '));

  let lead: { id: string };
  try {
    lead = await prisma.lead.create({
      data: {
        personId: person.id,
        sourceId: source.id,
        ownerId,
        vertical: (process.env.LEAD_INTAKE_VERTICAL || 'GENERAL').trim() || 'GENERAL',
        status: 'NEW',
        interestedService: mapped.service || null,
        notes: noteLines.join('\n').slice(0, 4000),
        externalRef,
      },
      select: { id: true },
    });
  } catch (e: any) {
    // Unique externalRef race: another delivery created the lead a moment ago.
    const again = await prisma.lead.findFirst({ where: { externalRef }, select: { id: true } });
    if (again) {
      await recordEvent(provider, externalId, 'DUPLICATE', 'Lead already exists for this provider lead id', input.raw, again.id);
      return { status: 'DUPLICATE', leadId: again.id, detail: 'Lead already exists for this provider lead id' };
    }
    const detail = `Could not create the lead: ${e?.message || 'unknown error'}`.slice(0, 300);
    await recordEvent(provider, externalId, 'FAILED', detail, input.raw, null);
    return { status: 'FAILED', detail };
  }

  await recordEvent(provider, externalId, 'IMPORTED', `Lead created for ${mapped.firstName} ${mapped.lastName || ''}`.trim(), input.raw, lead.id);
  await auditLog({
    action: 'CREATE', entityType: 'Lead', entityId: lead.id,
    summary: `Lead imported from ${sourceName}`,
    after: { leadId: lead.id, provider, externalId, personId: person.id },
  });

  // "Leads aate hi": run the new-lead automations (WhatsApp greeting, AI qualification call).
  try { await onLeadCreated(lead.id); } catch { /* per-rule errors are logged by the automation run */ }

  return { status: 'IMPORTED', leadId: lead.id, detail: `Lead created for ${mapped.firstName} ${mapped.lastName || ''}`.trim() };
}
