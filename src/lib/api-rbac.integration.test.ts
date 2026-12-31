import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const sessionState: any = { user: null };
vi.mock('next-auth', () => ({ getServerSession: vi.fn(async () => sessionState.user ? { user: sessionState.user } : null) }));

function makeUser(overrides: Partial<{id:string;email:string;name:string;roles:string[];permissions:string[]}> = {}) {
  return { id: 'u-test', email: 't@test.local', name: 'Test', roles: ['Counsellor'], permissions: ['crm.*','documents.*','finance.*','hrms.*','academy.*','immigration.*','mbbs.*','education.*','foundation.*','reports.*'], ...overrides };
}

let dbAvailable = true;
beforeAll(async () => { try { await prisma.$queryRaw`SELECT 1`; } catch { dbAvailable = false; } });
describe('API RBAC/IDOR integration (real DB)', () => {
  let owner: any; let other: any; let person: any; let lead: any; let caseRec: any; let pipeline: any; let stage: any;
  beforeAll(async () => {
    if (!dbAvailable) return;
    owner = await prisma.user.create({ data: { email: `owner-${Date.now()}@test.local`, name: 'Owner', passwordHash: 'x' } });
    other = await prisma.user.create({ data: { email: `other-${Date.now()}@test.local`, name: 'Other', passwordHash: 'x' } });
    person = await prisma.person.create({ data: { firstName: 'RBAC', lastName: 'Test', phone: `9${Date.now().toString().slice(-9)}` } });
    pipeline = await prisma.pipeline.findFirst({ where: { vertical: 'IMMIGRATION' }, include: { stages: { orderBy: { order: 'asc' } } } });
    stage = pipeline!.stages[0];
    lead = await prisma.lead.create({ data: { personId: person.id, ownerId: owner.id, vertical: 'IMMIGRATION', status: 'NEW' } });
    caseRec = await prisma.caseRecord.create({ data: { pipelineId: pipeline!.id, currentStageId: stage.id, personId: person.id, leadId: lead.id, ownerId: owner.id, vertical: 'IMMIGRATION', title: 'RBAC Case', status: 'OPEN' } });
  });
  afterAll(async () => {
    if (!dbAvailable) { await prisma.$disconnect(); return; }
    await prisma.caseStageHistory.deleteMany({ where: { caseId: caseRec.id } });
    await prisma.caseRecord.deleteMany({ where: { id: caseRec.id } });
    await prisma.lead.deleteMany({ where: { id: lead.id } });
    await prisma.person.deleteMany({ where: { id: person.id } });
    await prisma.user.deleteMany({ where: { id: { in: [owner.id, other.id] } } });
    await prisma.$disconnect();
  });

  it('rejects unauthenticated lead list', async () => { if (!dbAvailable) return;
    sessionState.user = null;
    const { GET } = await import('../app/api/leads/route');
    const res = await GET(new Request('http://localhost/api/leads') as any);
    expect(res.status).toBe(401);
  });

  it('blocks cross-owner lead detail read (IDOR)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'] });
    const { GET } = await import('../app/api/leads/[id]/route');
    const res = await GET(new Request(`http://localhost/api/leads/${lead.id}`) as any, { params: Promise.resolve({ id: lead.id }) });
    expect(res.status).toBe(403);
  });

  it('allows owner lead detail read', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: owner.id, roles: ['Counsellor'] });
    const { GET } = await import('../app/api/leads/[id]/route');
    const res = await GET(new Request(`http://localhost/api/leads/${lead.id}`) as any, { params: Promise.resolve({ id: lead.id }) });
    expect(res.status).toBe(200);
  });

  it('allows manager cross-owner lead detail read', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Department Head'] });
    const { GET } = await import('../app/api/leads/[id]/route');
    const res = await GET(new Request(`http://localhost/api/leads/${lead.id}`) as any, { params: Promise.resolve({ id: lead.id }) });
    expect(res.status).toBe(200);
  });

  it('blocks cross-owner case detail read (IDOR)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'] });
    const { GET } = await import('../app/api/cases/[id]/route');
    const res = await GET(new Request(`http://localhost/api/cases/${caseRec.id}`) as any, { params: Promise.resolve({ id: caseRec.id }) });
    expect(res.status).toBe(403);
  });

  it('blocks cross-owner lead PATCH', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'] });
    const { PATCH } = await import('../app/api/leads/[id]/route');
    const res = await PATCH(new Request(`http://localhost/api/leads/${lead.id}`, { method:'PATCH', body: JSON.stringify({ notes: 'hack' }) }) as any, { params: Promise.resolve({ id: lead.id }) });
    expect(res.status).toBe(403);
  });

  it('blocks unauthenticated document list', async () => { if (!dbAvailable) return;
    sessionState.user = null;
    const { GET } = await import('../app/api/documents/route');
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it('blocks cross-owner case PATCH (IDOR)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'] });
    const { PATCH } = await import('../app/api/cases/[id]/route');
    const res = await PATCH(new Request('http://localhost/api/cases/'+caseRec.id, { method:'PATCH', body: JSON.stringify({ title: 'Hacked' }) }) as any, { params: Promise.resolve({ id: caseRec.id }) });
    expect(res.status).toBe(403);
  });

  it('allows manager case PATCH', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Department Head'] });
    const { PATCH } = await import('../app/api/cases/[id]/route');
    const res = await PATCH(new Request('http://localhost/api/cases/'+caseRec.id, { method:'PATCH', body: JSON.stringify({ notes: 'manager ok' }) }) as any, { params: Promise.resolve({ id: caseRec.id }) });
    expect(res.status).toBe(200);
  });

  it('blocks cross-owner task PATCH via linked case ownership', async () => { if (!dbAvailable) return;
    const task = await prisma.task.create({ data: { title: 'RBAC Task', caseId: caseRec.id, createdById: owner.id, assigneeId: owner.id } });
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'] });
    const { PATCH } = await import('../app/api/tasks/[id]/route');
    const res = await PATCH(new Request('http://localhost/api/tasks/'+task.id, { method:'PATCH', body: JSON.stringify({ status: 'DONE' }) }) as any, { params: Promise.resolve({ id: task.id }) });
    expect(res.status).toBe(403);
    await prisma.task.delete({ where: { id: task.id } });
  });

  it('rejects unauthenticated finance report', async () => { if (!dbAvailable) return;
    sessionState.user = null;
    const { GET } = await import('../app/api/finance/reports/route');
    const res = await GET(new Request('http://localhost/api/finance/reports') as any);
    expect(res.status).toBe(401);
  });

  it('rejects role without permission on HRMS employees', async () => { if (!dbAvailable) return;
    sessionState.user = { id: other.id, email: 'x@test.local', name: 'NoPerm', roles: ['Counsellor'], permissions: [] };
    const { GET } = await import('../app/api/hrms/employees/route');
    const res = await GET();
    // hrms employees GET allows hrms.* or academy.*; counsellor with no perms should be forbidden
    expect([401,403]).toContain(res.status);
  });

  it('allows finance role to read finance report', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Finance'], permissions: ['finance.*'] });
    const { GET } = await import('../app/api/finance/reports/route');
    const res = await GET(new Request('http://localhost/api/finance/reports') as any);
    expect(res.status).toBe(200);
  });

  it('blocks cross-owner document download when linked to owned case (IDOR)', async () => { if (!dbAvailable) return;
    const { savePrivateFile } = await import('../lib/storage');
    const saved = savePrivateFile(Buffer.from('secret'), 'secret.txt');
    const doc = await prisma.document.create({ data: { title: 'RBAC Doc', fileName: 'secret.txt', mimeType: 'text/plain', sizeBytes: 6, storageKey: saved.storageKey, sensitivity: 'NORMAL', uploadedById: owner.id, links: { create: [{ caseId: caseRec.id, entityType: 'CaseRecord', entityId: caseRec.id }] } } });
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['documents.*'] });
    const { GET } = await import('../app/api/documents/[id]/download/route');
    const res = await GET(new Request('http://localhost/api/documents/'+doc.id+'/download') as any, { params: Promise.resolve({ id: doc.id }) });
    expect(res.status).toBe(403);
    await prisma.documentLink.deleteMany({ where: { documentId: doc.id } });
    await prisma.documentAccessLog.deleteMany({ where: { documentId: doc.id } });
    await prisma.document.delete({ where: { id: doc.id } });
    await (await import('fs')).unlinkSync(saved.fullPath);
  });

  it('allows owner document download for linked case', async () => { if (!dbAvailable) return;
    const { savePrivateFile } = await import('../lib/storage');
    const saved = savePrivateFile(Buffer.from('secret2'), 'secret2.txt');
    const doc = await prisma.document.create({ data: { title: 'RBAC Doc2', fileName: 'secret2.txt', mimeType: 'text/plain', sizeBytes: 7, storageKey: saved.storageKey, sensitivity: 'NORMAL', uploadedById: owner.id, links: { create: [{ caseId: caseRec.id, entityType: 'CaseRecord', entityId: caseRec.id }] } } });
    sessionState.user = makeUser({ id: owner.id, roles: ['Counsellor'], permissions: ['documents.*'] });
    const { GET } = await import('../app/api/documents/[id]/download/route');
    const res = await GET(new Request('http://localhost/api/documents/'+doc.id+'/download') as any, { params: Promise.resolve({ id: doc.id }) });
    expect(res.status).toBe(200);
    await prisma.documentLink.deleteMany({ where: { documentId: doc.id } });
    await prisma.documentAccessLog.deleteMany({ where: { documentId: doc.id } });
    await prisma.document.delete({ where: { id: doc.id } });
    await (await import('fs')).unlinkSync(saved.fullPath);
  });

  it('blocks finance charge creation without finance permission', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { POST } = await import('../app/api/finance/charges/route');
    const res = await POST(new Request('http://localhost/api/finance/charges', { method:'POST', body: JSON.stringify({ description:'x', amount:100 }) }) as any);
    expect(res.status).toBe(403);
  });

  it('allows finance charge creation with finance permission and audits (DB-backed)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: owner.id, roles: ['Finance'], permissions: ['finance.*'] });
    const { POST } = await import('../app/api/finance/charges/route');
    const res = await POST(new Request('http://localhost/api/finance/charges', { method:'POST', body: JSON.stringify({ description:'RBAC Test Charge', amount:1234 }) }) as any);
    expect(res.status).toBe(201);
    const body = await res.json();
    const created = body.charge;
    expect(created.description).toBe('RBAC Test Charge');
    // cleanup
    await prisma.charge.delete({ where: { id: created.id } });
  });

  it('blocks HRMS leave creation without hrms permission', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { POST } = await import('../app/api/hrms/leaves/route');
    const res = await POST(new Request('http://localhost/api/hrms/leaves', { method:'POST', body: JSON.stringify({ employeeId: owner.id, type:'CASUAL', startDate:'2026-12-20', endDate:'2026-12-21' }) }) as any);
    expect(res.status).toBe(403);
  });

  it('blocks cross-owner immigration case PATCH (IDOR)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['immigration.*','crm.*'] });
    const { PATCH } = await import('../app/api/immigration/cases/[id]/route');
    const res = await PATCH(new Request('http://localhost/api/immigration/cases/'+caseRec.id, { method:'PATCH', body: JSON.stringify({ preferredCountry:'Canada' }) }) as any, { params: Promise.resolve({ id: caseRec.id }) });
    expect(res.status).toBe(403);
  });

  it('allows owner immigration case PATCH', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: owner.id, roles: ['Counsellor'], permissions: ['immigration.*','crm.*'] });
    const { PATCH } = await import('../app/api/immigration/cases/[id]/route');
    const res = await PATCH(new Request('http://localhost/api/immigration/cases/'+caseRec.id, { method:'PATCH', body: JSON.stringify({ preferredCountry:'Canada' }) }) as any, { params: Promise.resolve({ id: caseRec.id }) });
    expect(res.status).toBe(200);
  });

  it('blocks people merge for non-manager', async () => { if (!dbAvailable) return;
    const p2 = await prisma.person.create({ data: { firstName:'Merge', lastName:'B', phone:`8${Date.now().toString().slice(-9)}` } });
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { POST } = await import('../app/api/people/merge/route');
    const res = await POST(new Request('http://localhost/api/people/merge', { method:'POST', body: JSON.stringify({ primaryId: person.id, duplicateId: p2.id }) }) as any);
    expect(res.status).toBe(403);
    await prisma.person.delete({ where: { id: p2.id } });
  });

  it('blocks document upload linked to case owned by another user (IDOR)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['documents.*'] });
    const fd = new FormData();
    fd.append('title', 'bad link');
    fd.append('caseId', caseRec.id);
    fd.append('file', new Blob(['hello'], { type: 'text/plain' }), 'hello.txt');
    const { POST } = await import('../app/api/documents/upload/route');
    const res = await POST(new Request('http://localhost/api/documents/upload', { method:'POST', body: fd }) as any);
    expect(res.status).toBe(403);
  });

  it('blocks finance payment refund without finance permission', async () => { if (!dbAvailable) return;
    const payment = await prisma.payment.create({ data: { amount: 1000, mode: 'CASH', status: 'RECEIVED', reference: 'RBAC-REF' } });
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { POST } = await import('../app/api/finance/payments/[id]/refund/route');
    const res = await POST(new Request('http://localhost/api/finance/payments/'+payment.id+'/refund', { method:'POST', body: JSON.stringify({ amount: 100, reason: 'x' }) }) as any, { params: Promise.resolve({ id: payment.id }) });
    expect(res.status).toBe(403);
    await prisma.payment.delete({ where: { id: payment.id } });
  });

  it('allows finance refund request with permission and creates PENDING refund request (DB-backed)', async () => { if (!dbAvailable) return;
    const payment = await prisma.payment.create({ data: { amount: 500, mode: 'CASH', status: 'RECEIVED', reference: 'RBAC-RFND' } });
    sessionState.user = makeUser({ id: owner.id, roles: ['Finance'], permissions: ['finance.*'] });
    const { POST } = await import('../app/api/finance/payments/[id]/refund/route');
    const res = await POST(new Request('http://localhost/api/finance/payments/'+payment.id+'/refund', { method:'POST', body: JSON.stringify({ amount: 100, reason: 'test' }) }) as any, { params: Promise.resolve({ id: payment.id }) });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.refund.status).toBe('PENDING');
    expect(String(body.refund.reference)).toContain('REFUND_REQ:');
    await prisma.payment.deleteMany({ where: { id: { in: [payment.id, body.refund.id] } } });
  });

  it('blocks HRMS payroll run create without hrms permission', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { POST } = await import('../app/api/hrms/payroll-runs/route');
    const res = await POST(new Request('http://localhost/api/hrms/payroll-runs', { method:'POST', body: JSON.stringify({ periodStart:'2026-12-01', periodEnd:'2026-12-31' }) }) as any);
    expect(res.status).toBe(403);
  });

  it('rejects unauthenticated reports access', async () => { if (!dbAvailable) return;
    sessionState.user = null;
    const { GET } = await import('../app/api/reports/route');
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it('rejects reports access without permission', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { GET } = await import('../app/api/reports/route');
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it('rejects unauthenticated users list', async () => { if (!dbAvailable) return;
    sessionState.user = null;
    const { GET } = await import('../app/api/users/route');
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it('blocks finance payment create without finance permission', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { POST } = await import('../app/api/finance/payments/route');
    const res = await POST(new Request('http://localhost/api/finance/payments', { method:'POST', body: JSON.stringify({ amount: 100, mode: 'CASH' }) }) as any);
    expect(res.status).toBe(403);
  });

  it('creates finance payment as PENDING by default (DB-backed)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: owner.id, roles: ['Finance'], permissions: ['finance.*'] });
    const { POST } = await import('../app/api/finance/payments/route');
    const res = await POST(new Request('http://localhost/api/finance/payments', { method:'POST', body: JSON.stringify({ amount: 999, mode: 'CASH', reference: 'RBAC-PENDING' }) }) as any);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.payment.status).toBe('PENDING');
    await prisma.payment.delete({ where: { id: body.payment.id } });
  });

  it('blocks cross-owner education case PATCH (IDOR)', async () => { if (!dbAvailable) return;
    const eduPipeline = await prisma.pipeline.findFirst({ where: { vertical: 'EDUCATION' }, include: { stages: { orderBy: { order: 'asc' } } } });
    const eduCase = await prisma.caseRecord.create({ data: { pipelineId: eduPipeline!.id, currentStageId: eduPipeline!.stages[0].id, personId: person.id, ownerId: owner.id, vertical: 'EDUCATION', title: 'RBAC EDU', status: 'OPEN' } });
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['education.*','crm.*'] });
    const { PATCH } = await import('../app/api/education/cases/[id]/route');
    const res = await PATCH(new Request('http://localhost/api/education/cases/'+eduCase.id, { method:'PATCH', body: JSON.stringify({ preferredCountry:'UK' }) }) as any, { params: Promise.resolve({ id: eduCase.id }) });
    expect(res.status).toBe(403);
    await prisma.caseRecord.delete({ where: { id: eduCase.id } });
  });

  it('blocks HRMS payroll payment without hrms permission', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { POST } = await import('../app/api/hrms/payroll-payments/route');
    const res = await POST(new Request('http://localhost/api/hrms/payroll-payments', { method:'POST', body: JSON.stringify({ payrollItemId: 'x', amount: 100, mode:'CASH' }) }) as any);
    expect(res.status).toBe(403);
  });

  it('blocks foundation donation create without foundation permission', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { POST } = await import('../app/api/foundation/donations/route');
    const res = await POST(new Request('http://localhost/api/foundation/donations', { method:'POST', body: JSON.stringify({ donorName:'X', amount:100 }) }) as any);
    expect(res.status).toBe(403);
  });

  it('finance roles cannot finalize a payment; an MD/CEO approver marks it RECEIVED and updates the charge (DB-backed)', async () => { if (!dbAvailable) return;
    const charge = await prisma.charge.create({ data: { description:'RBAC Status Charge', amount: 700, currency:'INR', status:'PENDING' } });
    const payment = await prisma.payment.create({ data: { amount: 700, mode:'CASH', status:'PENDING', reference:'RBAC-STAT' } });
    await prisma.paymentAllocation.create({ data: { paymentId: payment.id, chargeId: charge.id, amount: 700 } });
    const { PATCH } = await import('../app/api/finance/payments/[id]/route');

    // Owner policy (2026-12-17): the finance desk records/requests; only MD / CEO / Super Admin approve.
    for (const roles of [['Finance'], ['Finance Manager']]) {
      sessionState.user = makeUser({ id: owner.id, roles, permissions: ['finance.*'] });
      const denied = await PATCH(new Request('http://localhost/api/finance/payments/'+payment.id, { method:'PATCH', body: JSON.stringify({ status:'RECEIVED' }) }) as any, { params: Promise.resolve({ id: payment.id }) });
      expect(denied.status).toBe(403);
    }
    expect((await prisma.payment.findUnique({ where:{ id: payment.id } }))?.status).toBe('PENDING');
    expect((await prisma.charge.findUnique({ where:{ id: charge.id } }))?.status).toBe('PENDING');

    sessionState.user = makeUser({ id: owner.id, roles: ['MD'], permissions: ['finance.*'] });
    const res = await PATCH(new Request('http://localhost/api/finance/payments/'+payment.id, { method:'PATCH', body: JSON.stringify({ status:'RECEIVED' }) }) as any, { params: Promise.resolve({ id: payment.id }) });
    expect(res.status).toBe(200);
    const chargeAfter = await prisma.charge.findUnique({ where:{ id: charge.id } });
    expect(chargeAfter?.status).toBe('PAID');
    await prisma.paymentAllocation.deleteMany({ where:{ paymentId: payment.id } });
    await prisma.payment.delete({ where:{ id: payment.id } });
    await prisma.charge.delete({ where:{ id: charge.id } });
  });

  it('blocks cross-owner lead convert (IDOR)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { POST } = await import('../app/api/leads/[id]/convert/route');
    const res = await POST(new Request('http://localhost/api/leads/'+lead.id+'/convert', { method:'POST', body: JSON.stringify({}) }) as any, { params: Promise.resolve({ id: lead.id }) });
    expect(res.status).toBe(403);
  });

  it('allows owner lead convert and creates case (DB-backed)', async () => { if (!dbAvailable) return;
    const person2 = await prisma.person.create({ data: { firstName:'Conv', lastName:'Test', phone:`7${Date.now().toString().slice(-9)}` } });
    const lead2 = await prisma.lead.create({ data: { personId: person2.id, ownerId: owner.id, vertical: 'IMMIGRATION', status: 'QUALIFIED' } });
    sessionState.user = makeUser({ id: owner.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { POST } = await import('../app/api/leads/[id]/convert/route');
    const res = await POST(new Request('http://localhost/api/leads/'+lead2.id+'/convert', { method:'POST', body: JSON.stringify({}) }) as any, { params: Promise.resolve({ id: lead2.id }) });
    expect([200,201]).toContain(res.status);
    const body = await res.json();
    expect(body.case).toBeTruthy();
    expect(body.case.leadId).toBe(lead2.id);
    // cleanup
    await prisma.caseStageHistory.deleteMany({ where: { caseId: body.case.id } });
    await prisma.immigrationCase.deleteMany({ where: { caseRecordId: body.case.id } });
    await prisma.caseRecord.deleteMany({ where: { id: body.case.id } });
    await prisma.lead.deleteMany({ where: { id: lead2.id } });
    await prisma.person.deleteMany({ where: { id: person2.id } });
  });

  it('blocks cross-owner task creation on someone else case', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { POST } = await import('../app/api/tasks/route');
    const res = await POST(new Request('http://localhost/api/tasks', { method:'POST', body: JSON.stringify({ title:'bad', caseId: caseRec.id }) }) as any);
    expect(res.status).toBe(403);
  });

  it('blocks sensitive document download for non-manager role (DB-backed)', async () => { if (!dbAvailable) return;
    const { savePrivateFile } = await import('../lib/storage');
    const saved = savePrivateFile(Buffer.from('sensitive'), 'sens.txt');
    const doc = await prisma.document.create({ data: { title: 'Sensitive RBAC', fileName: 'sens.txt', mimeType: 'text/plain', sizeBytes: 9, storageKey: saved.storageKey, sensitivity: 'SENSITIVE', uploadedById: owner.id } });
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['documents.*'] });
    const { GET } = await import('../app/api/documents/[id]/download/route');
    const res = await GET(new Request('http://localhost/api/documents/'+doc.id+'/download') as any, { params: Promise.resolve({ id: doc.id }) });
    expect(res.status).toBe(403);
    await prisma.documentAccessLog.deleteMany({ where: { documentId: doc.id } });
    await prisma.document.delete({ where: { id: doc.id } });
    (await import('fs')).unlinkSync(saved.fullPath);
  });

  it('blocks HRMS attendance create without hrms permission', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { POST } = await import('../app/api/hrms/attendance/route');
    const res = await POST(new Request('http://localhost/api/hrms/attendance', { method:'POST', body: JSON.stringify({ employeeId: owner.id, date:'2026-12-12', status:'PRESENT' }) }) as any);
    expect(res.status).toBe(403);
  });

  it('blocks academy course create without academy permission', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { POST } = await import('../app/api/academy/courses/route');
    const res = await POST(new Request('http://localhost/api/academy/courses', { method:'POST', body: JSON.stringify({ name:'X', category:'IELTS' }) }) as any);
    expect(res.status).toBe(403);
  });

  it('scopes leads list to own/unassigned for non-manager (DB-backed)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { GET } = await import('../app/api/leads/route');
    const res = await GET(new Request('http://localhost/api/leads?limit=100') as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    const ids = (body.leads||[]).map((l:any)=>l.id);
    expect(ids).not.toContain(lead.id); // lead is owned by owner
  });

  it('allows manager to see leads list including others (DB-backed)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Department Head'], permissions: ['crm.*'] });
    const { GET } = await import('../app/api/leads/route');
    const res = await GET(new Request('http://localhost/api/leads?limit=100') as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    const ids = (body.leads||[]).map((l:any)=>l.id);
    expect(ids).toContain(lead.id);
  });

  it('returns paginated/filtered leads response (DB-backed)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: owner.id, roles: ['Department Head'], permissions: ['crm.*'] });
    const { GET } = await import('../app/api/leads/route');
    const res = await GET(new Request('http://localhost/api/leads?page=1&limit=1&status=NEW&vertical=IMMIGRATION') as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pagination.page).toBe(1);
    expect(body.pagination.limit).toBe(1);
    expect(Array.isArray(body.leads)).toBe(true);
    expect(body.leads.length).toBeLessThanOrEqual(1);
  });
  it('HR Manager can prepare a payroll run but only an MD/CEO approver can move it DRAFT->PROCESSED (DB-backed)', async () => { if (!dbAvailable) return;
    const run = await prisma.payrollRun.create({ data:{ periodStart:new Date('2026-10-01'), periodEnd:new Date('2026-10-31'), status:'DRAFT', notes:'rbac' } });
    const { PATCH } = await import('../app/api/hrms/payroll-runs/[id]/route');

    // Owner policy (2026-12-17): payroll approval (PROCESSED/PAID) is reserved for MD / CEO / Super Admin.
    sessionState.user = makeUser({ id: owner.id, roles: ['HR Manager'], permissions: ['hrms.*'] });
    const denied = await PATCH(new Request('http://localhost/api/hrms/payroll-runs/'+run.id, { method:'PATCH', body: JSON.stringify({ status:'PROCESSED' }) }) as any, { params: Promise.resolve({ id: run.id }) });
    expect(denied.status).toBe(403);
    expect((await prisma.payrollRun.findUnique({ where:{ id: run.id } }))?.status).toBe('DRAFT');

    sessionState.user = makeUser({ id: owner.id, roles: ['MD'], permissions: ['hrms.*'] });
    const res = await PATCH(new Request('http://localhost/api/hrms/payroll-runs/'+run.id, { method:'PATCH', body: JSON.stringify({ status:'PROCESSED' }) }) as any, { params: Promise.resolve({ id: run.id }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.run.status).toBe('PROCESSED');
    const dbRun = await prisma.payrollRun.findUnique({ where:{ id: run.id } });
    expect(dbRun?.status).toBe('PROCESSED');
    await prisma.payrollRun.delete({ where:{ id: run.id } });
  });

  it('blocks payroll run status PATCH without hrms permission', async () => { if (!dbAvailable) return;
    const run = await prisma.payrollRun.create({ data:{ periodStart:new Date('2026-09-01'), periodEnd:new Date('2026-09-30'), status:'DRAFT' } });
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { PATCH } = await import('../app/api/hrms/payroll-runs/[id]/route');
    const res = await PATCH(new Request('http://localhost/api/hrms/payroll-runs/'+run.id, { method:'PATCH', body: JSON.stringify({ status:'PROCESSED' }) }) as any, { params: Promise.resolve({ id: run.id }) });
    expect(res.status).toBe(403);
    await prisma.payrollRun.delete({ where:{ id: run.id } });
  });

  it('allows HRMS attendance correction (DB-backed)', async () => { if (!dbAvailable) return;
    const emp = await prisma.employee.create({ data:{ firstName:'Att', lastName:'RBAC', status:'ACTIVE' } });
    const att = await prisma.attendanceRecord.create({ data:{ employeeId: emp.id, date:new Date('2026-10-05'), status:'ABSENT' } });
    sessionState.user = makeUser({ id: owner.id, roles: ['HR Manager'], permissions: ['hrms.*'] });
    const { PATCH } = await import('../app/api/hrms/attendance/[id]/route');
    const res = await PATCH(new Request('http://localhost/api/hrms/attendance/'+att.id, { method:'PATCH', body: JSON.stringify({ status:'PRESENT', remarks:'corrected' }) }) as any, { params: Promise.resolve({ id: att.id }) });
    expect(res.status).toBe(200);
    const after = await prisma.attendanceRecord.findUnique({ where:{ id: att.id } });
    expect(after?.status).toBe('PRESENT');
    expect(after?.remarks).toBe('corrected');
    await prisma.attendanceRecord.delete({ where:{ id: att.id } });
    await prisma.employee.delete({ where:{ id: emp.id } });
  });

  it('returns leave balances for employee (DB-backed)', async () => { if (!dbAvailable) return;
    const emp = await prisma.employee.create({ data:{ firstName:'Bal', lastName:'Test', status:'ACTIVE' } });
    sessionState.user = makeUser({ id: owner.id, roles: ['HR Manager'], permissions: ['hrms.*'] });
    const { GET } = await import('../app/api/hrms/leaves/balances/route');
    const res = await GET(new Request('http://localhost/api/hrms/leaves/balances?employeeId='+emp.id+'&year=2026') as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    // Owner-set policy: a single paid-leave bucket (1/month accrual, 12/year, carry-forward capped at 3).
    expect(body.balances.length).toBe(1);
    const paid = body.balances[0];
    expect(paid.code).toBe('PAID');
    expect(body.policy).toMatchObject({ perMonth: 1, maxPerYear: 12, carryForwardCap: 3 });
    expect(paid.carryForward).toBeGreaterThanOrEqual(0);
    expect(paid.carryForward).toBeLessThanOrEqual(3);
    expect(paid.accruedThisYear).toBeLessThanOrEqual(12);
    expect(paid.allowance).toBe(paid.accruedThisYear + paid.carryForward);
    await prisma.leaveBalance.deleteMany({ where:{ employeeId: emp.id } });
    await prisma.employee.delete({ where:{ id: emp.id } });
  });

  it('refuses any leave type other than PAID and leaves above the paid balance (DB-backed)', async () => { if (!dbAvailable) return;
    const emp = await prisma.employee.create({ data:{ firstName:'Policy', lastName:'Test', status:'ACTIVE' } });
    sessionState.user = makeUser({ id: owner.id, roles: ['HR Manager'], permissions: ['hrms.*'] });
    const { POST } = await import('../app/api/hrms/leaves/route');
    const post = (body: any) => POST(new Request('http://localhost/api/hrms/leaves', { method:'POST', body: JSON.stringify(body) }) as any);
    const casual = await post({ employeeId: emp.id, type: 'CASUAL', startDate: '2026-12-22', endDate: '2026-12-22' });
    expect(casual.status).toBe(400);
    const year = new Date().getFullYear() + 2;
    const tooMany = await post({ employeeId: emp.id, startDate: `${year}-02-01`, endDate: `${year}-02-20` });
    expect(tooMany.status).toBe(400);
    const okOne = await post({ employeeId: emp.id, type: 'PAID', startDate: `${year}-01-05`, endDate: `${year}-01-05`, reason: 'test' });
    expect(okOne.status).toBe(201);
    const created = await okOne.json();
    expect(created.leave.type).toBe('PAID');
    await prisma.leaveRequest.deleteMany({ where:{ employeeId: emp.id } });
    await prisma.employee.delete({ where:{ id: emp.id } });
  });

  it('blocks leave approval by non-manager from other department (DB-backed)', async () => { if (!dbAvailable) return;
    const emp = await prisma.employee.create({ data:{ firstName:'Leave', lastName:'Emp', department:'Sales', status:'ACTIVE' } });
    const leave = await prisma.leaveRequest.create({ data:{ employeeId: emp.id, type:'CASUAL', startDate:new Date('2026-12-10'), endDate:new Date('2026-12-11'), reason:'test' } });
    // other user is counsellor with hrms permission but no manager role and no employee record in same dept
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['hrms.*'] });
    const { PATCH } = await import('../app/api/hrms/leaves/[id]/route');
    const res = await PATCH(new Request('http://localhost/api/hrms/leaves/'+leave.id, { method:'PATCH', body: JSON.stringify({ status:'APPROVED' }) }) as any, { params: Promise.resolve({ id: leave.id }) });
    expect(res.status).toBe(403);
    await prisma.leaveRequest.delete({ where:{ id: leave.id } });
    await prisma.employee.delete({ where:{ id: emp.id } });
  });

  it('allows HR Manager to approve leave and creates notification (DB-backed)', async () => { if (!dbAvailable) return;
    const empUser = await prisma.user.create({ data:{ email: 'leave-emp-'+Date.now()+'@test.local', name:'Leave Emp', passwordHash:'x' } });
    const emp = await prisma.employee.create({ data:{ firstName:'Leave', lastName:'Ok', department:'Ops', status:'ACTIVE', userId: empUser.id } });
    const leave = await prisma.leaveRequest.create({ data:{ employeeId: emp.id, type:'SICK', startDate:new Date('2026-12-10'), endDate:new Date('2026-12-10'), reason:'test' } });
    sessionState.user = makeUser({ id: owner.id, roles: ['HR Manager'], permissions: ['hrms.*'] });
    const { PATCH } = await import('../app/api/hrms/leaves/[id]/route');
    const res = await PATCH(new Request('http://localhost/api/hrms/leaves/'+leave.id, { method:'PATCH', body: JSON.stringify({ status:'APPROVED', decisionNote:'ok' }) }) as any, { params: Promise.resolve({ id: leave.id }) });
    expect(res.status).toBe(200);
    const updated = await prisma.leaveRequest.findUnique({ where:{ id: leave.id } });
    expect(updated?.status).toBe('APPROVED');
    const notif = await prisma.notification.findFirst({ where:{ userId: empUser.id, title: { contains: 'Leave' } } });
    expect(notif).toBeTruthy();
    await prisma.notification.deleteMany({ where:{ userId: empUser.id } });
    await prisma.leaveBalance.deleteMany({ where:{ employeeId: emp.id } });
    await prisma.leaveRequest.delete({ where:{ id: leave.id } });
    await prisma.employee.delete({ where:{ id: emp.id } });
    await prisma.user.delete({ where:{ id: empUser.id } });
  });

  it('rejects a finance-desk refund approval; an MD/CEO approver approves the pending refund request (DB-backed)', async () => { if (!dbAvailable) return;
    const original = await prisma.payment.create({ data: { amount: 1000, mode: 'BANK', status: 'RECEIVED', reference: 'ORIG' } });
    const refundReq = await prisma.payment.create({ data: { amount: 200, mode: 'BANK', status: 'PENDING', reference: 'REFUND_REQ:'+original.id.slice(0,8), notes: 'test' } });
    const { PATCH } = await import('../app/api/finance/payments/[id]/route');

    sessionState.user = makeUser({ id: owner.id, roles: ['Finance'], permissions: ['finance.*'] });
    const denied = await PATCH(new Request('http://localhost/api/finance/payments/'+refundReq.id, { method:'PATCH', body: JSON.stringify({ status:'REFUNDED' }) }) as any, { params: Promise.resolve({ id: refundReq.id }) });
    expect(denied.status).toBe(403);
    expect((await prisma.payment.findUnique({ where:{ id: refundReq.id } }))?.status).toBe('PENDING');

    sessionState.user = makeUser({ id: owner.id, roles: ['CEO'], permissions: ['finance.*'] });
    const res = await PATCH(new Request('http://localhost/api/finance/payments/'+refundReq.id, { method:'PATCH', body: JSON.stringify({ status:'REFUNDED' }) }) as any, { params: Promise.resolve({ id: refundReq.id }) });
    expect(res.status).toBe(200);
    const updated = await prisma.payment.findUnique({ where:{ id: refundReq.id } });
    expect(updated?.status).toBe('REFUNDED');
    await prisma.payment.deleteMany({ where:{ id: { in: [original.id, refundReq.id] } } });
  });

  it('returns finance reconciliation summary (DB-backed)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: owner.id, roles: ['Finance'], permissions: ['finance.*'] });
    const { GET } = await import('../app/api/finance/reconciliation/route');
    const res = await GET(new Request('http://localhost/api/finance/reconciliation') as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.totals).toBeTruthy();
    expect(typeof body.totals.received).toBe('number');
  });

  it('blocks finance reconciliation without finance permission', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { GET } = await import('../app/api/finance/reconciliation/route');
    const res = await GET(new Request('http://localhost/api/finance/reconciliation') as any);
    expect(res.status).toBe(403);
  });

  it('downloads receipt as HTML (DB-backed)', async () => { if (!dbAvailable) return;
    const payment = await prisma.payment.create({ data: { amount: 300, mode: 'CASH', status: 'RECEIVED', reference: 'RCPT-DL' } });
    sessionState.user = makeUser({ id: owner.id, roles: ['Finance'], permissions: ['finance.*'] });
    const { GET } = await import('../app/api/finance/payments/[id]/receipt/route');
    const res = await GET(new Request('http://localhost/api/finance/payments/'+payment.id+'/receipt?download=1') as any, { params: Promise.resolve({ id: payment.id }) });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const text = await res.text();
    expect(text).toContain('Dreamz Receipt');
    expect(text).toContain('RCPT-DL');
    await prisma.auditLog.deleteMany({ where: { entityId: payment.id, action: 'DOWNLOAD_RECEIPT' } });
    await prisma.payment.delete({ where:{ id: payment.id } });
  });

  it('downloads payslip HTML for HR user (DB-backed)', async () => { if (!dbAvailable) return;
    const emp = await prisma.employee.create({ data:{ firstName:'Pay', lastName:'Slip', department:'HR', status:'ACTIVE' } });
    const run = await prisma.payrollRun.create({ data:{ periodStart:new Date('2026-08-01'), periodEnd:new Date('2026-08-31'), status:'PROCESSED' } });
    const item = await prisma.payrollItem.create({ data:{ payrollRunId: run.id, employeeId: emp.id, grossAmount:1000, deductions:100, netAmount:900, status:'PROCESSED' } });
    sessionState.user = makeUser({ id: owner.id, roles: ['HR Manager'], permissions: ['hrms.*'] });
    const { GET } = await import('../app/api/hrms/payslips/[id]/download/route');
    const res = await GET(new Request('http://localhost/api/hrms/payslips/'+item.id+'/download') as any, { params: Promise.resolve({ id: item.id }) });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const text = await res.text();
    expect(text).toContain('Dreamz Payslip');
    expect(text).toContain('Pay Slip');
    await prisma.auditLog.deleteMany({ where: { entityId: item.id, action: 'DOWNLOAD_PAYSLIP' } });
    await prisma.payrollItem.delete({ where:{ id: item.id } });
    await prisma.payrollRun.delete({ where:{ id: run.id } });
    await prisma.employee.delete({ where:{ id: emp.id } });
  });

  it('uploads and downloads employee document (DB-backed, private storage)', async () => { if (!dbAvailable) return;
    const emp = await prisma.employee.create({ data:{ firstName:'Doc', lastName:'Emp', status:'ACTIVE' } });
    sessionState.user = makeUser({ id: owner.id, roles: ['HR Manager'], permissions: ['hrms.*'] });
    const { POST } = await import('../app/api/hrms/employee-docs/upload/route');
    const fd = new FormData();
    fd.append('employeeId', emp.id);
    fd.append('type', 'NDA');
    fd.append('title', 'NDA Doc');
    fd.append('file', new Blob(['nda-content'], { type: 'text/plain' }), 'nda.txt');
    const up = await POST(new Request('http://localhost/api/hrms/employee-docs/upload', { method:'POST', body: fd }) as any);
    expect(up.status).toBe(201);
    const upBody = await up.json();
    expect(upBody.document.storageKey).toBeTruthy();
    const { GET } = await import('../app/api/hrms/employee-docs/[id]/download/route');
    const dl = await GET(new Request('http://localhost/api/hrms/employee-docs/'+upBody.document.id+'/download') as any, { params: Promise.resolve({ id: upBody.document.id }) });
    expect(dl.status).toBe(200);
    const buf = Buffer.from(await dl.arrayBuffer());
    expect(buf.toString('utf8')).toBe('nda-content');
    // cleanup
    const { readPrivateFile } = await import('../lib/storage');
    const { fullPath } = readPrivateFile(upBody.document.storageKey);
    await prisma.auditLog.deleteMany({ where: { entityId: upBody.document.id } });
    await prisma.employeeDocument.delete({ where:{ id: upBody.document.id } });
    await prisma.employee.delete({ where:{ id: emp.id } });
    await (await import('fs')).promises.unlink(fullPath).catch(()=>{});
  });

  it('self-service returns own linked employee record (DB-backed)', async () => { if (!dbAvailable) return;
    const emp = await prisma.employee.create({ data:{ firstName:'Self', lastName:'Svc', status:'ACTIVE', userId: owner.id } });
    sessionState.user = makeUser({ id: owner.id, roles: ['Employee'], permissions: [] });
    const { GET } = await import('../app/api/hrms/self-service/route');
    const res = await GET(new Request('http://localhost/api/hrms/self-service') as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.employee.id).toBe(emp.id);
    expect(body.employee.name).toContain('Self');
    await prisma.employee.delete({ where:{ id: emp.id } });
  });

  it('blocks self-service access to another employeeId without HR permission (IDOR)', async () => { if (!dbAvailable) return;
    const emp = await prisma.employee.create({ data:{ firstName:'Other', lastName:'Emp', status:'ACTIVE' } });
    sessionState.user = makeUser({ id: other.id, roles: ['Employee'], permissions: [] });
    const { GET } = await import('../app/api/hrms/self-service/route');
    const res = await GET(new Request('http://localhost/api/hrms/self-service?employeeId='+emp.id) as any);
    expect(res.status).toBe(403);
    await prisma.employee.delete({ where:{ id: emp.id } });
  });

  it('blocks self-service leave creation for another employee (IDOR)', async () => { if (!dbAvailable) return;
    const emp = await prisma.employee.create({ data:{ firstName:'Leave', lastName:'Other', status:'ACTIVE' } });
    sessionState.user = makeUser({ id: other.id, roles: ['Employee'], permissions: [] });
    const { POST } = await import('../app/api/hrms/leaves/route');
    const res = await POST(new Request('http://localhost/api/hrms/leaves', { method:'POST', body: JSON.stringify({ employeeId: emp.id, type:'CASUAL', startDate:'2026-12-01', endDate:'2026-12-01' }) }) as any);
    expect(res.status).toBe(403);
    await prisma.leaveRequest.deleteMany({ where:{ employeeId: emp.id } });
    await prisma.employee.delete({ where:{ id: emp.id } });
  });

  it('blocks self-service policy ack for another employee (IDOR)', async () => { if (!dbAvailable) return;
    const emp = await prisma.employee.create({ data:{ firstName:'Ack', lastName:'Other', status:'ACTIVE' } });
    const policy = await prisma.policy.create({ data:{ title:'Test Policy', content:'x', version:'1' } });
    sessionState.user = makeUser({ id: other.id, roles: ['Employee'], permissions: [] });
    const { POST } = await import('../app/api/hrms/policies/[id]/ack/route');
    const res = await POST(new Request('http://localhost/api/hrms/policies/'+policy.id+'/ack', { method:'POST', body: JSON.stringify({ employeeId: emp.id }) }) as any, { params: Promise.resolve({ id: policy.id }) });
    expect(res.status).toBe(403);
    await prisma.policyAcknowledgement.deleteMany({ where:{ policyId: policy.id } });
    await prisma.policy.delete({ where:{ id: policy.id } });
    await prisma.employee.delete({ where:{ id: emp.id } });
  });

  it('exports payments CSV for finance user (DB-backed)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: owner.id, roles: ['Finance'], permissions: ['finance.*'] });
    const { GET } = await import('../app/api/finance/exports/payments/route');
    const res = await GET(new Request('http://localhost/api/finance/exports/payments') as any);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    const text = await res.text();
    expect(text).toContain('paymentId');
  });

  it('blocks payments export without finance permission', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Counsellor'], permissions: ['crm.*'] });
    const { GET } = await import('../app/api/finance/exports/payments/route');
    const res = await GET(new Request('http://localhost/api/finance/exports/payments') as any);
    expect(res.status).toBe(403);
  });

  it('calculates payroll preview with configurable components (DB-backed auth)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: owner.id, roles: ['HR Manager'], permissions: ['hrms.*'] });
    const { POST } = await import('../app/api/hrms/payroll-preview/route');
    const res = await POST(new Request('http://localhost/api/hrms/payroll-preview', { method:'POST', body: JSON.stringify({ basicSalary: 30000, components:[{name:'HRA',type:'EARNING',amount:5000},{name:'Meal Deduction',type:'DEDUCTION',amount:500}] }) }) as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.preview.grossAmount).toBe(35000);
    expect(body.preview.deductions).toBe(500);
    expect(body.preview.netAmount).toBe(34500);
    expect(body.preview.statutoryDeductionsEnabled).toBe(false);
  });

  it('creates payroll item from basic+components and stores computed amounts (DB-backed)', async () => { if (!dbAvailable) return;
    const emp = await prisma.employee.create({ data:{ firstName:'Pay', lastName:'Calc', status:'ACTIVE' } });
    const run = await prisma.payrollRun.create({ data:{ periodStart:new Date('2026-07-01'), periodEnd:new Date('2026-07-31'), status:'DRAFT' } });
    sessionState.user = makeUser({ id: owner.id, roles: ['HR Manager'], permissions: ['hrms.*'] });
    const { POST } = await import('../app/api/hrms/payroll-runs/[id]/items/route');
    const res = await POST(new Request('http://localhost/api/hrms/payroll-runs/'+run.id+'/items', { method:'POST', body: JSON.stringify({ employeeId: emp.id, basicSalary: 20000, components:[{name:'Allowance',type:'EARNING',amount:2000},{name:'Advance',type:'DEDUCTION',amount:1000}] }) }) as any, { params: Promise.resolve({ id: run.id }) });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(Number(body.item.grossAmount)).toBe(22000);
    expect(Number(body.item.deductions)).toBe(1000);
    expect(Number(body.item.netAmount)).toBe(21000);
    await prisma.payrollItem.delete({ where:{ id: body.item.id } });
    await prisma.payrollRun.delete({ where:{ id: run.id } });
    await prisma.employee.delete({ where:{ id: emp.id } });
  });

  it('blocks automation run without manager/admin role', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: other.id, roles: ['Employee'], permissions: [] });
    const { POST } = await import('../app/api/automations/run/route');
    const res = await POST(new Request('http://localhost/api/automations/run', { method:'POST', body: JSON.stringify({ dryRun:true }) }) as any);
    expect(res.status).toBe(403);
  });

  it('runs automation dry-run for admin (DB-backed, no side effects)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: owner.id, roles: ['Super Admin'], permissions: ['*'] });
    const { POST } = await import('../app/api/automations/run/route');
    const res = await POST(new Request('http://localhost/api/automations/run', { method:'POST', body: JSON.stringify({ dryRun:true }) }) as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.results)).toBe(true);
    expect(body.results.length).toBeGreaterThan(0);
  });

  it('lists automation rules for manager (DB-backed auth)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: owner.id, roles: ['Operations Manager'], permissions: [] });
    const { GET } = await import('../app/api/automations/rules/route');
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.rules.some((r:any)=>r.id==='overdue_followup_reminder')).toBe(true);
  });

  it('per-user permissions: Super Admin grants a direct permission, effective access merges it, revoke removes it (DB-backed)', async () => { if (!dbAvailable) return;
    const stamp = Date.now();
    const staff = await prisma.user.create({ data: { email: `permperson-${stamp}@test.local`, name: 'Perm Person', passwordHash: 'x' } });
    const employeeRole = await prisma.role.findUniqueOrThrow({ where: { name: 'Employee' } });
    await prisma.userRole.create({ data: { userId: staff.id, roleId: employeeRole.id } });
    const { PATCH } = await import('../app/api/admin/users/[id]/route');
    const { getUserWithAccess } = await import('./rbac');

    const before = await getUserWithAccess(staff.id);
    expect(before?.roles).toEqual(['Employee']);
    expect(before?.permissions).toContain('crm.*');
    expect(before?.permissions).not.toContain('reports.*');

    // MD/CEO may hand out ordinary permissions, but never admin-level ones.
    sessionState.user = makeUser({ id: owner.id, roles: ['MD'], permissions: ['admin.*'] });
    for (const key of ['admin.*', '*']) {
      const denied = await PATCH(new Request('http://localhost/api/admin/users/' + staff.id, { method:'PATCH', body: JSON.stringify({ permissions: [key] }) }) as any, { params: Promise.resolve({ id: staff.id }) });
      expect(denied.status).toBe(403);
    }
    expect((await getUserWithAccess(staff.id))?.permissions).not.toContain('admin.*');
    const mdGrant = await PATCH(new Request('http://localhost/api/admin/users/' + staff.id, { method:'PATCH', body: JSON.stringify({ permissions: ['reports.*'] }) }) as any, { params: Promise.resolve({ id: staff.id }) });
    expect(mdGrant.status).toBe(200);
    const after = await getUserWithAccess(staff.id);
    expect(after?.directPermissions).toEqual(['reports.*']);
    expect(after?.permissions).toContain('reports.*');
    expect(after?.permissions).toContain('crm.*'); // role bundle is preserved
    expect(after?.roles).toEqual(['Employee']);
    expect(await prisma.userPermission.count({ where: { userId: staff.id } })).toBe(1);

    // Unknown permission keys are rejected, not silently stored.
    const bogus = await PATCH(new Request('http://localhost/api/admin/users/' + staff.id, { method:'PATCH', body: JSON.stringify({ permissions: ['does.not.exist'] }) }) as any, { params: Promise.resolve({ id: staff.id }) });
    expect(bogus.status).toBe(400);

    // Super Admin can grant admin.* directly; revoking removes only the direct grant.
    sessionState.user = makeUser({ id: owner.id, roles: ['Super Admin'], permissions: ['*'] });
    const saGrant = await PATCH(new Request('http://localhost/api/admin/users/' + staff.id, { method:'PATCH', body: JSON.stringify({ permissions: ['admin.*'] }) }) as any, { params: Promise.resolve({ id: staff.id }) });
    expect(saGrant.status).toBe(200);
    expect((await getUserWithAccess(staff.id))?.permissions).toContain('admin.*');
    const revoke = await PATCH(new Request('http://localhost/api/admin/users/' + staff.id, { method:'PATCH', body: JSON.stringify({ permissions: [] }) }) as any, { params: Promise.resolve({ id: staff.id }) });
    expect(revoke.status).toBe(200);
    const revoked = await getUserWithAccess(staff.id);
    expect(revoked?.directPermissions).toEqual([]);
    expect(revoked?.permissions).not.toContain('reports.*');
    expect(revoked?.permissions).not.toContain('admin.*');
    expect(revoked?.permissions).toContain('crm.*');

    await prisma.user.delete({ where: { id: staff.id } });
  });

  it('Super Admin is strictly above MD/CEO: MD cannot edit a Super Admin account or assign the Super Admin role (DB-backed)', async () => { if (!dbAvailable) return;
    const stamp = Date.now();
    const saRole = await prisma.role.findUniqueOrThrow({ where: { name: 'Super Admin' } });
    const empRole = await prisma.role.findUniqueOrThrow({ where: { name: 'Employee' } });
    const saUser = await prisma.user.create({ data: { email: `sa-${stamp}@test.local`, name: 'SA Test', passwordHash: 'x' } });
    await prisma.userRole.create({ data: { userId: saUser.id, roleId: saRole.id } });
    const staff = await prisma.user.create({ data: { email: `staffx-${stamp}@test.local`, name: 'Staff X', passwordHash: 'x' } });
    await prisma.userRole.create({ data: { userId: staff.id, roleId: empRole.id } });
    const { PATCH } = await import('../app/api/admin/users/[id]/route');
    const { POST } = await import('../app/api/admin/users/route');

    sessionState.user = makeUser({ id: owner.id, roles: ['MD'], permissions: ['admin.*'] });
    const editSa = await PATCH(new Request('http://localhost/api/admin/users/' + saUser.id, { method:'PATCH', body: JSON.stringify({ name: 'Renamed by MD' }) }) as any, { params: Promise.resolve({ id: saUser.id }) });
    expect(editSa.status).toBe(403);
    expect((await prisma.user.findUnique({ where: { id: saUser.id } }))?.name).toBe('SA Test');
    const promote = await PATCH(new Request('http://localhost/api/admin/users/' + staff.id, { method:'PATCH', body: JSON.stringify({ roles: ['Super Admin'] }) }) as any, { params: Promise.resolve({ id: staff.id }) });
    expect(promote.status).toBe(403);
    const createSa = await POST(new Request('http://localhost/api/admin/users', { method:'POST', body: JSON.stringify({ name: 'New Owner', roles: ['Super Admin'] }) }) as any);
    expect(createSa.status).toBe(403);
    const resetSa = await import('../app/api/admin/users/[id]/reset-password/route');
    const resetRes = await resetSa.POST(new Request('http://localhost/api/admin/users/' + saUser.id + '/reset-password', { method:'POST' }) as any, { params: Promise.resolve({ id: saUser.id }) });
    expect(resetRes.status).toBe(403);

    // The Super Admin can do all of it.
    sessionState.user = makeUser({ id: owner.id, roles: ['Super Admin'], permissions: ['*'] });
    const saEdit = await PATCH(new Request('http://localhost/api/admin/users/' + saUser.id, { method:'PATCH', body: JSON.stringify({ name: 'SA Test' }) }) as any, { params: Promise.resolve({ id: saUser.id }) });
    expect(saEdit.status).toBe(200);

    await prisma.user.deleteMany({ where: { id: { in: [saUser.id, staff.id] } } });
  });

  it('new users get a firstname@dreamz.local staff email when no email is typed (DB-backed)', async () => { if (!dbAvailable) return;
    sessionState.user = makeUser({ id: owner.id, roles: ['Super Admin'], permissions: ['*'] });
    const { POST } = await import('../app/api/admin/users/route');
    const res = await POST(new Request('http://localhost/api/admin/users', { method:'POST', body: JSON.stringify({ name: 'Meera Nair', roles: ['Employee'] }) }) as any);
    const body = await res.json();
    let created: { id: string; email: string | null; employee: { id: string; email: string | null } | null } | null = null;
    try {
      expect(res.status).toBe(201);
      // First name only at dreamz.local; a different person with the same first name gets a number (meera2@…).
      expect(body.user.email).toMatch(/^meera\d*@dreamz\.local$/);
      expect(body.temporaryPassword).toBeTruthy();
      created = await prisma.user.findUnique({ where: { id: body.user.id }, include: { employee: true } });
      expect(created?.email).toBe(body.user.email);
      expect(created?.employee?.email).toBe(body.user.email);
    } finally {
      // Always clean up, even when an assertion above fails, so no stray test user is left behind.
      if (body.user?.id) {
        const emp = created?.employee || await prisma.employee.findFirst({ where: { userId: body.user.id }, select: { id: true } });
        if (emp) await prisma.employee.delete({ where: { id: emp.id } }).catch(() => null);
        await prisma.user.delete({ where: { id: body.user.id } }).catch(() => null);
      }
    }
  });

  it('MD/CEO can assign a task to anyone and link it to any lead; an employee cannot assign to someone else (DB-backed)', async () => { if (!dbAvailable) return;
    const { POST } = await import('../app/api/tasks/route');
    const lead = await prisma.lead.findFirst({ where: { deletedAt: null }, select: { id: true } });

    sessionState.user = makeUser({ id: owner.id, roles: ['MD'], permissions: ['crm.*'] });
    const res = await POST(new Request('http://localhost/api/tasks', { method:'POST', body: JSON.stringify({ title: 'Leadership assignment', assigneeId: other.id, ...(lead ? { leadId: lead.id } : {}) }) }) as any);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.task.assigneeId).toBe(other.id);
    expect(body.task.createdById).toBe(owner.id);
    await prisma.task.delete({ where: { id: body.task.id } });

    sessionState.user = makeUser({ id: owner.id, roles: ['Employee'], permissions: ['crm.*'] });
    const denied = await POST(new Request('http://localhost/api/tasks', { method:'POST', body: JSON.stringify({ title: 'Not allowed', assigneeId: other.id }) }) as any);
    expect(denied.status).toBe(403);
  });

});
