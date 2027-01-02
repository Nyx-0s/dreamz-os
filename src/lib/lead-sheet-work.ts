// Shared helpers for working a lead sheet inside the CRM (the Google-Sheets-style calling grid).
// Pure functions only — imported by both the browser component and the server routes.

export const LEAD_STATUS_VALUES = ['NEW', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST', 'ARCHIVED'] as const;
export type LeadStatusValue = (typeof LEAD_STATUS_VALUES)[number];

/** Statuses a telecaller can pick while calling (ARCHIVED is kept out of the list — it is the archive action). */
export const LEAD_STATUS_OPTIONS: { value: LeadStatusValue; label: string }[] = [
  { value: 'NEW', label: 'New' },
  { value: 'CONTACTED', label: 'Contacted' },
  { value: 'QUALIFIED', label: 'Qualified' },
  { value: 'CONVERTED', label: 'Converted' },
  { value: 'LOST', label: 'Lost' },
];

/** Status badge colours used by the grid (Tailwind classes). */
export const LEAD_STATUS_TONE: Record<string, string> = {
  NEW: 'bg-sky-50 text-sky-800 border-sky-200',
  CONTACTED: 'bg-amber-50 text-amber-800 border-amber-200',
  QUALIFIED: 'bg-violet-50 text-violet-800 border-violet-200',
  CONVERTED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  LOST: 'bg-slate-100 text-slate-600 border-slate-200',
  ARCHIVED: 'bg-slate-100 text-slate-500 border-slate-200',
};

/** Digits-only dial string for a phone value (keeps a leading + for international numbers); '' when not callable. */
export function dialablePhone(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const digits = s.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return '';
  return s.startsWith('+') ? `+${digits}` : digits;
}

/**
 * Find the phone number to dial for a sheet row: prefers columns whose name says phone / mobile /
 * whatsapp / contact / cell / number, then the longest valid number (a 10-digit mobile wins over
 * a shorter landline). Falls back to any callable value when no column name looks like a phone.
 */
export function pickPhone(data: Record<string, unknown> | null | undefined): { value: string; column: string | null; dial: string } {
  const entries = Object.entries(data || {});
  const looksPhone = (k: string) => /phone|mobile|whatsapp|contact|cell|number/i.test(k);
  const candidates = entries
    .map(([column, raw]) => ({ column, value: String(raw ?? '').trim(), dial: dialablePhone(raw), key: looksPhone(column) }))
    .filter((c) => !!c.dial);
  if (candidates.length === 0) return { value: '', column: null, dial: '' };
  const keyed = candidates.filter((c) => c.key);
  const pool = keyed.length ? keyed : candidates;
  pool.sort((a, b) => b.dial.replace(/\D/g, '').length - a.dial.replace(/\D/g, '').length);
  return { value: pool[0].value, column: pool[0].column, dial: pool[0].dial };
}

/** IST calendar day (YYYY-MM-DD) of an instant. */
export function istDateKey(iso?: string | null): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  return new Date(t + 330 * 60000).toISOString().slice(0, 10);
}

/** Today's IST calendar day (YYYY-MM-DD). */
export function todayIstKey(nowMs: number = Date.now()): string {
  return new Date(nowMs + 330 * 60000).toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" from a date input -> ISO instant at 10:00 AM IST, so the follow-up sits inside that IST day. */
export function followUpInputToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T04:30:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** ISO instant -> "YYYY-MM-DD" for a date input (IST day); '' when empty. */
export function followUpIsoToInput(iso?: string | null): string {
  return istDateKey(iso);
}

export type SheetWorkLead = {
  id: string;
  status: string;
  vertical: string;
  archived: boolean;
  nextFollowUpAt?: string | null;
  owner?: { id: string; name: string } | null;
  person?: { name: string; phone: string | null; email: string | null } | null;
};

export type SheetWorkRow = {
  id: string;
  rowIndex: number;
  data: Record<string, string>;
  format?: { bg?: Record<string, string>; fg?: Record<string, string> } | null;
  leadId?: string | null;
  lead: SheetWorkLead | null;
  remark?: string | null;
  remarkAt?: string | null;
  remarkById?: string | null;
  remarkBy?: { id: string; name: string } | null;
  calledAt?: string | null;
  callCount?: number;
};

/** Shape of the row work fields returned by the sheet GET / PATCH / call endpoints. */
export function rowWorkPayload(row: any, remarkBy?: { id: string; name: string } | null) {
  const lead = row.lead;
  return {
    id: row.id as string,
    rowIndex: row.rowIndex as number,
    data: (row.data || {}) as Record<string, string>,
    format: row.format ?? null,
    leadId: (row.leadId ?? null) as string | null,
    remark: (row.remark ?? null) as string | null,
    remarkAt: row.remarkAt ? new Date(row.remarkAt).toISOString() : null,
    remarkById: (row.remarkById ?? null) as string | null,
    remarkBy: remarkBy || null,
    calledAt: row.calledAt ? new Date(row.calledAt).toISOString() : null,
    callCount: Number(row.callCount) || 0,
    lead: lead
      ? {
          id: lead.id as string,
          status: lead.status as string,
          vertical: lead.vertical as string,
          archived: !!lead.deletedAt,
          nextFollowUpAt: lead.nextFollowUpAt ? new Date(lead.nextFollowUpAt).toISOString() : null,
          owner: lead.owner || null,
          person: lead.person
            ? {
                name: `${lead.person.firstName || ''} ${lead.person.lastName || ''}`.trim(),
                phone: lead.person.phone || null,
                email: lead.person.email || null,
              }
            : null,
        }
      : null,
  };
}

/** Prisma select/include for the lead part of a sheet row (used by every sheet row endpoint). */
export const SHEET_ROW_LEAD_SELECT = {
  id: true,
  status: true,
  vertical: true,
  deletedAt: true,
  nextFollowUpAt: true,
  owner: { select: { id: true, name: true } },
  person: { select: { firstName: true, lastName: true, phone: true, email: true } },
} as const;

/** Resolve `remarkBy` user names for a list of rows in one query (shared by the sheet GET). */
export function remarkUserIds(rows: { remarkById?: string | null }[]): string[] {
  return Array.from(new Set(rows.map((r) => r.remarkById).filter((x): x is string => !!x)));
}
