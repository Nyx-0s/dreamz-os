/**
 * Archive every staff account except Super Admin, MD and CEO.
 *
 *   npm run staff:purge            # dry run — prints who would be kept / removed
 *   npm run staff:purge -- --apply # actually archive them
 *
 * Soft archive only (User/Employee get deletedAt + INACTIVE, role grants cleared), so
 * leads, audit logs and history remain intact. The same action is available to the
 * Super Admin in Settings → People & access.
 */
import { prisma } from '../src/lib/prisma';
import { purgeNonExecutives } from '../src/lib/employee-cleanup';

async function main() {
  const apply = process.argv.includes('--apply');
  const admin = await prisma.user.findFirst({
    where: { deletedAt: null, roles: { some: { role: { name: 'Super Admin' } } } },
    select: { id: true, email: true },
  });
  const summary = await purgeNonExecutives(admin?.id ?? null, { dryRun: !apply });
  console.log(apply ? 'Applied.' : 'DRY RUN — pass --apply to archive.');
  console.log(`Kept (${summary.kept.length}):`);
  for (const k of summary.kept) console.log(`  ✓ ${k.email} — ${k.roles.join(', ')}`);
  console.log(`Archived (${summary.removed.length}):`);
  for (const r of summary.removed) console.log(`  ✗ ${r.email} — ${r.roles.join(', ') || 'no role'}`);
  if (apply) console.log(`Users archived: ${summary.usersArchived}, employee records archived: ${summary.employeesArchived}`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
