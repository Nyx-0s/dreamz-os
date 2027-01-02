/**
 * Pre-migration check for migration 20261216090000_lead_external_ref_unique.
 *
 *   npm run db:precheck-external-ref
 *
 * The migration replaces the non-unique Lead.externalRef index with a UNIQUE index.
 * Postgres allows many NULLs in a unique index, so only non-null duplicates block it.
 * This script is READ-ONLY, exits 1 when duplicates exist, and prints the offending
 * refs/ids so they can be fixed before `prisma migrate deploy`.
 */
import { loadEnvFile } from './lib/env';
loadEnvFile();

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const leads = await prisma.lead.findMany({
    where: { externalRef: { not: null } },
    select: { id: true, externalRef: true, deletedAt: true },
    orderBy: { externalRef: 'asc' },
  });
  const total = await prisma.lead.count();
  const nullRefs = await prisma.lead.count({ where: { externalRef: null } });

  const byRef = new Map<string, { id: string; deletedAt: Date | null }[]>();
  for (const l of leads) {
    const ref = l.externalRef as string;
    const list = byRef.get(ref) || [];
    list.push({ id: l.id, deletedAt: l.deletedAt });
    byRef.set(ref, list);
  }
  const duplicates = Array.from(byRef.entries()).filter(([, rows]) => rows.length > 1);

  console.log('Lead.externalRef pre-check (read-only)');
  console.log(`  Total leads:              ${total}`);
  console.log(`  Leads with NULL ref:      ${nullRefs}  (safe: multiple NULLs are allowed by a unique index)`);
  console.log(`  Leads with non-null ref:  ${leads.length}  (${byRef.size} distinct refs)`);
  console.log(`  Duplicate ref values:     ${duplicates.length}`);

  if (duplicates.length > 0) {
    console.error('\nBLOCKED: duplicate non-null Lead.externalRef values must be resolved before applying the unique index.');
    for (const [ref, rows] of duplicates.slice(0, 50)) {
      console.error(`  "${ref}" → ${rows.length} leads: ${rows.map((r) => `${r.id}${r.deletedAt ? ' (soft-deleted)' : ''}`).join(', ')}`);
    }
    if (duplicates.length > 50) console.error(`  … and ${duplicates.length - 50} more duplicate values`);
    console.error('\nFix: keep one lead per externalRef (re-point or blank the others), then re-run this check.');
    process.exitCode = 1;
    return;
  }

  console.log('\nOK: no duplicate non-null Lead.externalRef values. Safe to apply 20261216090000_lead_external_ref_unique after a backup.');
}

main()
  .catch((e) => {
    console.error('Pre-check failed (is DATABASE_URL reachable?):', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
