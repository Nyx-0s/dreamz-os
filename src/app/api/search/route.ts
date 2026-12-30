import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, hasPermission, isManagerRole, isHrAdmin, crmScopeWhere, leadScopeWhere, scopedEmployeeIds } from '@/lib/rbac';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const rl = await checkRateLimit({ key: rateLimitKey(req, `search:${user.id}`), limit: 60, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const q = (new URL(req.url).searchParams.get('q') || '').trim();
    if (q.length < 2) return ok({ results: [], q });
    if (q.length > 80) return bad('Query too long', 400);

    const take = 5;
    const groups: any[] = [];
    const leadScope = (await leadScopeWhere(user)) as any;
    const caseScope = (await crmScopeWhere(user)) as any;

    if (hasPermission(user, 'crm.*')) {
      const leads = await prisma.lead.findMany({
        where: { AND: [{ deletedAt: null }, leadScope, { OR: [
          { person: { firstName: { contains: q, mode: 'insensitive' } } },
          { person: { lastName: { contains: q, mode: 'insensitive' } } },
          { person: { phone: { contains: q, mode: 'insensitive' } } },
          { person: { email: { contains: q, mode: 'insensitive' } } },
          { interestedService: { contains: q, mode: 'insensitive' } },
        ] }] },
        include: { person: { select: { firstName: true, lastName: true } } },
        take, orderBy: { updatedAt: 'desc' },
      });
      groups.push({ type: 'Leads', items: leads.map(l => ({ id: l.id, title: `${l.person.firstName} ${l.person.lastName || ''}`.trim(), subtitle: `${l.vertical} · ${l.status}`, href: `/leads/${l.id}` })) });
    }

    if (hasPermission(user, 'crm.*') || hasPermission(user, 'pipelines.*')) {
      const caseWhere: any = { AND: [{ deletedAt: null }, caseScope, { OR: [
        { title: { contains: q, mode: 'insensitive' } },
        { person: { firstName: { contains: q, mode: 'insensitive' } } },
        { person: { lastName: { contains: q, mode: 'insensitive' } } },
      ] }] };
      const cases = await prisma.caseRecord.findMany({ where: caseWhere, include: { person: { select: { firstName: true, lastName: true } } }, take, orderBy: { updatedAt: 'desc' } });
      groups.push({ type: 'Cases', items: cases.map(c => ({ id: c.id, title: c.title, subtitle: `${c.vertical} · ${c.status}`, href: `/cases/${c.id}` })) });
    }

    if (hasPermission(user, 'crm.*')) {
      const taskScope = isManagerRole(user) ? {} : { OR: [{ assigneeId: user.id }, { createdById: user.id }] };
      const tasks = await prisma.task.findMany({ where: { AND: [taskScope, { OR: [{ title: { contains: q, mode: 'insensitive' } }, { description: { contains: q, mode: 'insensitive' } }] }] }, take, orderBy: { updatedAt: 'desc' } });
      groups.push({ type: 'Tasks', items: tasks.map(t => ({ id: t.id, title: t.title, subtitle: `${t.status}${t.priority ? ' · '+t.priority : ''}`, href: `/dashboard` })) });
    }

    if (hasPermission(user, 'hrms.*') || isHrAdmin(user)) {
      // Only HR admins search the whole directory; everyone else is limited to their own scoped employee records.
      const ids = isHrAdmin(user) ? null : await scopedEmployeeIds(user);
      if (ids === null || ids.length > 0) {
        const employees = await prisma.employee.findMany({ where: { deletedAt: null, ...(ids !== null ? { id: { in: ids } } : {}), OR: [{ firstName: { contains: q, mode: 'insensitive' } }, { lastName: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }, { employeeCode: { contains: q, mode: 'insensitive' } }] }, take, orderBy: { createdAt: 'desc' } });
        groups.push({ type: 'Employees', items: employees.map(e => ({ id: e.id, title: `${e.firstName} ${e.lastName || ''}`.trim(), subtitle: `${e.department || ''} ${e.designation || ''}`.trim() || 'Employee', href: `/hrms` })) });
      }
    }

    if (hasPermission(user, 'documents.*')) {
      const docWhere: any = { deletedAt: null, title: { contains: q, mode: 'insensitive' } };
      if (!isManagerRole(user)) {
        docWhere.AND = [{ OR: [{ uploadedById: user.id }, { links: { some: { case: { ownerId: user.id } } } }, { links: { some: { case: { ownerId: null } } } }] }];
      }
      const docs = await prisma.document.findMany({ where: docWhere, take, orderBy: { createdAt: 'desc' } });
      groups.push({ type: 'Documents', items: docs.map(d => ({ id: d.id, title: d.title, subtitle: `${d.sensitivity} · ${d.fileName}`, href: `/documents` })) });
    }

    const results = groups.filter(g => g.items.length > 0);
    return ok({ results, q });
  } catch (e) { return handleApiError(e); }
}
