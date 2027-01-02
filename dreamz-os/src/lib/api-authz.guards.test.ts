import { describe, it, expect, vi, beforeEach } from 'vitest';

const sessionState: any = { user: null };
vi.mock('next-auth', () => ({ getServerSession: vi.fn(async () => sessionState.user ? { user: sessionState.user } : null) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: vi.fn(async () => ({ ok: true, remaining: 1, resetAt: Date.now() + 60000 })), rateLimitKey: vi.fn(() => 'k') }));
vi.mock('@/lib/audit', () => ({ auditLog: vi.fn(async () => null) }));

const prismaMock: any = {
  payment: { findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), create: vi.fn(async () => ({ id: 'p1', amount: 100, mode: 'CASH', status: 'PENDING' })), update: vi.fn(async () => ({ id: 'p1' })) },
  charge: { findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), update: vi.fn(async () => ({})) },
  paymentAllocation: { findMany: vi.fn(async () => []), create: vi.fn(async () => ({})) },
  employee: { findFirst: vi.fn(async () => null), findUnique: vi.fn(async () => null) },
  employeeDocument: { findUnique: vi.fn(async () => null) },
  payrollItem: { findUnique: vi.fn(async () => null) },
  lead: { findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), update: vi.fn(async () => ({})) },
  caseRecord: { findUnique: vi.fn(async () => null) },
  user: { findUnique: vi.fn(async () => null) },
  auditLog: { create: vi.fn(async () => ({})) },
  notification: { create: vi.fn(async () => ({})) },
  $transaction: vi.fn(async (fn: any) => fn(prismaMock)),
};
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

function makeUser(overrides: any = {}) {
  return { id: 'u1', email: 'u@test.local', name: 'User', roles: ['Counsellor'], permissions: ['crm.*'], ...overrides };
}

describe('API authz guards (mocked, no DB)', () => {
  beforeEach(() => { sessionState.user = null; vi.clearAllMocks(); });

  it('blocks unauthenticated finance export', async () => {
    const { GET } = await import('../app/api/finance/exports/payments/route');
    const res = await GET(new Request('http://localhost/api/finance/exports/payments') as any);
    expect(res.status).toBe(401);
  });

  it('blocks unauthorized user (no finance permission) from finance export', async () => {
    sessionState.user = makeUser({ roles: ['Counsellor'], permissions: ['crm.*'] });
    const { GET } = await import('../app/api/finance/exports/payments/route');
    const res = await GET(new Request('http://localhost/api/finance/exports/payments') as any);
    expect(res.status).toBe(403);
  });

  it('blocks non-manager from approving/refunding payment status', async () => {
    sessionState.user = makeUser({ roles: ['Counsellor'], permissions: ['finance.*','crm.*'] });
    prismaMock.payment.findUnique.mockResolvedValueOnce({ id: 'p1', status: 'PENDING', allocations: [] });
    const { PATCH } = await import('../app/api/finance/payments/[id]/route');
    const req = new Request('http://localhost/api/finance/payments/p1', { method: 'PATCH', body: JSON.stringify({ status: 'REFUNDED' }) }) as any;
    const res = await PATCH(req, { params: Promise.resolve({ id: 'p1' }) });
    expect(res.status).toBe(403);
  });

  it('blocks employee from downloading another employee private HR document', async () => {
    sessionState.user = makeUser({ id: 'u-emp-a', roles: ['Employee'], permissions: [] });
    prismaMock.employeeDocument.findUnique.mockResolvedValueOnce({ id: 'doc1', employeeId: 'emp-b', storageKey: 'k', title: 'x', fileName: 'a.pdf' });
    prismaMock.employee.findFirst.mockResolvedValueOnce({ id: 'emp-a', userId: 'u-emp-a' });
    const { GET } = await import('../app/api/hrms/employee-docs/[id]/download/route');
    const res = await GET(new Request('http://localhost/api/hrms/employee-docs/doc1/download') as any, { params: Promise.resolve({ id: 'doc1' }) });
    expect(res.status).toBe(403);
  });

  it('blocks employee from downloading another employee payslip', async () => {
    sessionState.user = makeUser({ id: 'u-emp-a', roles: ['Employee'], permissions: [] });
    prismaMock.payrollItem.findUnique.mockResolvedValueOnce({ id: 'ps1', employeeId: 'emp-b', employee: { firstName:'B', lastName:'', department:'X' }, payrollRun: { periodStart: new Date(), periodEnd: new Date() }, payments: [] });
    prismaMock.employee.findFirst.mockResolvedValueOnce({ id: 'emp-a', userId: 'u-emp-a' });
    const { GET } = await import('../app/api/hrms/payslips/[id]/download/route');
    const res = await GET(new Request('http://localhost/api/hrms/payslips/ps1/download') as any, { params: Promise.resolve({ id: 'ps1' }) });
    expect(res.status).toBe(403);
  });

  it('blocks non-manager from bulk-updating out-of-scope lead (IDOR)', async () => {
    sessionState.user = makeUser({ id: 'u-other', roles: ['Counsellor'], permissions: ['crm.*'] });
    prismaMock.lead.findMany.mockResolvedValueOnce([{ id: 'l1', ownerId: 'owner-a' }]);
    const { POST } = await import('../app/api/leads/bulk/route');
    const req = new Request('http://localhost/api/leads/bulk', { method:'POST', body: JSON.stringify({ action:'status', leadIds:['l1'], status:'CONTACTED' }) }) as any;
    const res = await POST(req);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.failed).toBe(1);
    expect(body.success).toBe(0);
    expect(body.results[0].ok).toBe(false);
  });

  it('blocks manipulated case id read for non-owner (IDOR)', async () => {
    sessionState.user = makeUser({ id: 'u-other', roles: ['Counsellor'], permissions: ['crm.*'] });
    prismaMock.caseRecord.findUnique.mockResolvedValueOnce({ id: 'c1', ownerId: 'owner-a', deletedAt: null, title:'x' });
    const { GET } = await import('../app/api/cases/[id]/route');
    const res = await GET(new Request('http://localhost/api/cases/c1') as any, { params: Promise.resolve({ id: 'c1' }) });
    expect(res.status).toBe(403);
  });

  it('blocks non-admin from listing users', async () => {
    sessionState.user = makeUser({ roles: ['Counsellor'], permissions: ['crm.*'] });
    const { GET } = await import('../app/api/users/route');
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it('blocks non-manager from correcting attendance (IDOR/privilege)', async () => {
    sessionState.user = makeUser({ id: 'u-emp', roles: ['Employee'], permissions: ['hrms.*'] });
    prismaMock.attendanceRecord = { findUnique: vi.fn(async () => ({ id: 'a1', employeeId: 'emp-b', status: 'PRESENT' })), update: vi.fn(async () => ({})) };
    const { PATCH } = await import('../app/api/hrms/attendance/[id]/route');
    const req = new Request('http://localhost/api/hrms/attendance/a1', { method:'PATCH', body: JSON.stringify({ status: 'ABSENT' }) }) as any;
    const res = await PATCH(req, { params: Promise.resolve({ id: 'a1' }) });
    expect(res.status).toBe(403);
  });

  it('blocks non-manager from uploading employee HR document', async () => {
    sessionState.user = makeUser({ id: 'u-emp', roles: ['Employee'], permissions: ['hrms.*'] });
    const { POST } = await import('../app/api/hrms/employee-docs/upload/route');
    const fd = new FormData();
    fd.set('employeeId', 'emp-b');
    fd.set('title', 'x');
    fd.set('file', new File(['hi'], 'a.txt', { type: 'text/plain' }));
    const req = new Request('http://localhost/api/hrms/employee-docs/upload', { method:'POST', body: fd }) as any;
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it('blocks non-uploader/non-manager from downloading unlinked normal document (IDOR)', async () => {
    sessionState.user = makeUser({ id: 'u-other', roles: ['Counsellor'], permissions: ['documents.*'] });
    (prismaMock as any).document = { findUnique: vi.fn(async () => ({ id:'d1', deletedAt:null, sensitivity:'NORMAL', uploadedById:'u-owner', storageKey:'k', fileName:'a.txt', mimeType:'text/plain', links: [] })) };
    const { GET } = await import('../app/api/documents/[id]/download/route');
    const res = await GET(new Request('http://localhost/api/documents/d1/download') as any, { params: Promise.resolve({ id: 'd1' }) });
    expect(res.status).toBe(403);
  });

  it('blocks non-manager from creating employee-doc metadata record', async () => {
    sessionState.user = makeUser({ id: 'u-emp', roles: ['Employee'], permissions: ['hrms.*'] });
    const { POST } = await import('../app/api/hrms/employee-docs/route');
    const req = new Request('http://localhost/api/hrms/employee-docs', { method:'POST', body: JSON.stringify({ employeeId:'emp-b', type:'ID', title:'X' }) }) as any;
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it('blocks non-manager from viewing payroll runs (salary data)', async () => {
    sessionState.user = makeUser({ id: 'u-emp', roles: ['Employee'], permissions: ['hrms.*'] });
    const { GET } = await import('../app/api/hrms/payroll-runs/route');
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it('blocks non-manager from creating payroll run', async () => {
    sessionState.user = makeUser({ id: 'u-emp', roles: ['Employee'], permissions: ['hrms.*'] });
    const { POST } = await import('../app/api/hrms/payroll-runs/route');
    const req = new Request('http://localhost/api/hrms/payroll-runs', { method:'POST', body: JSON.stringify({ periodStart:'2026-01-01', periodEnd:'2026-01-31' }) }) as any;
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it('blocks employee from viewing another employee leave balances (IDOR)', async () => {
    sessionState.user = makeUser({ id: 'u-emp-a', roles: ['Employee'], permissions: ['hrms.*'] });
    prismaMock.employee.findFirst.mockResolvedValueOnce({ id: 'emp-a', userId: 'u-emp-a' });
    const { GET } = await import('../app/api/hrms/leaves/balances/route');
    const res = await GET(new Request('http://localhost/api/hrms/leaves/balances?employeeId=emp-b') as any);
    expect(res.status).toBe(403);
  });

  it('blocks non-manager from marking attendance', async () => {
    sessionState.user = makeUser({ id: 'u-emp', roles: ['Employee'], permissions: ['hrms.*'] });
    const { POST } = await import('../app/api/hrms/attendance/route');
    const req = new Request('http://localhost/api/hrms/attendance', { method:'POST', body: JSON.stringify({ employeeId:'emp-b', date:'2026-01-01', status:'PRESENT' }) }) as any;
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it('blocks employee without finance permission from creating refund request', async () => {
    sessionState.user = makeUser({ id: 'u-emp', roles: ['Employee'], permissions: [] });
    const { POST } = await import('../app/api/finance/payments/[id]/refund/route');
    const req = new Request('http://localhost/api/finance/payments/p1/refund', { method:'POST', body: JSON.stringify({ amount: 100, reason: 'x' }) }) as any;
    const res = await POST(req, { params: Promise.resolve({ id: 'p1' }) });
    expect(res.status).toBe(403);
  });

  it('blocks non-manager from creating HR policy', async () => {
    sessionState.user = makeUser({ id: 'u-emp', roles: ['Employee'], permissions: ['hrms.*'] });
    const { POST } = await import('../app/api/hrms/policies/route');
    const req = new Request('http://localhost/api/hrms/policies', { method:'POST', body: JSON.stringify({ title:'T', content:'C' }) }) as any;
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it('blocks non-manager from creating call log for another employee (IDOR)', async () => {
    sessionState.user = makeUser({ id: 'u-emp', roles: ['Employee'], permissions: ['calls.*'] });
    prismaMock.employee.findFirst.mockResolvedValueOnce({ id: 'emp-a', userId: 'u-emp' });
    const { POST } = await import('../app/api/calls/route');
    const req = new Request('http://localhost/api/calls', { method:'POST', body: JSON.stringify({ employeeId:'emp-b', direction:'OUTBOUND', phoneNumber:'9999999999', startedAt:'2026-01-01T10:00:00Z', durationSeconds:10 }) }) as any;
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it('blocks no-finance-permission user from charges export', async () => {
    sessionState.user = makeUser({ roles: ['Counsellor'], permissions: ['crm.*'] });
    const { GET } = await import('../app/api/finance/exports/charges/route');
    const res = await GET(new Request('http://localhost/api/finance/exports/charges') as any);
    expect(res.status).toBe(403);
  });
});
