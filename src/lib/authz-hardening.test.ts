import { describe, it, expect, vi, beforeEach } from 'vitest';
import bcrypt from 'bcryptjs';

/**
 * Negative authorization tests for the 2026-12 hardening work — MOCKED (no Postgres).
 * Covers: forced password change, "all finances need MD/CEO approval",
 * secure onboarding/admin user APIs, HRMS team scoping, report/audit scoping.
 */

const sessionState: any = { user: null };
vi.mock('next-auth', () => ({ getServerSession: vi.fn(async () => (sessionState.user ? { user: sessionState.user } : null)) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: vi.fn(async () => ({ ok: true, remaining: 1, resetAt: Date.now() + 60_000 })),
  rateLimitKey: vi.fn(() => 'k'),
}));
vi.mock('@/lib/audit', () => ({ auditLog: vi.fn(async () => null) }));

const prismaMock: any = {};
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

function setDefaults() {
  const fn = (impl: any = async () => null) => vi.fn(impl);
  prismaMock.payment = {
    findMany: fn(async () => []),
    findUnique: fn(async () => null),
    create: fn(async (a: any) => ({ id: 'pay1', ...a.data })),
    update: fn(async (a: any) => ({ id: a.where?.id || 'pay1', ...a.data })),
    aggregate: fn(async () => ({ _sum: { amount: 0 } })),
  };
  prismaMock.paymentAllocation = { findMany: fn(async () => []), create: fn(async () => ({})) };
  prismaMock.charge = { findMany: fn(async () => []), findUnique: fn(async () => null), update: fn(async () => ({})) };
  prismaMock.payrollRun = {
    findUnique: fn(async () => ({ id: 'run1', status: 'DRAFT', notes: null })),
    update: fn(async (a: any) => ({ id: 'run1', status: a.data.status })),
  };
  prismaMock.payrollItem = { findUnique: fn(async () => null), update: fn(async () => ({})) };
  prismaMock.payrollPayment = { create: fn(async (a: any) => ({ id: 'pp1', ...a.data })) };
  prismaMock.employee = {
    findFirst: fn(async () => null),
    findMany: fn(async () => []),
    findUnique: fn(async () => null),
    create: fn(async (a: any) => ({ id: 'emp-new', ...a.data })),
    update: fn(async () => ({})),
    count: fn(async () => 0),
  };
  prismaMock.attendanceRecord = {
    findMany: fn(async () => []),
    create: fn(async (a: any) => ({ id: 'att1', ...a.data })),
    groupBy: fn(async () => []),
  };
  prismaMock.user = {
    findUnique: fn(async () => null),
    findMany: fn(async () => []),
    create: fn(async (a: any) => ({
      id: 'u-new',
      ...a.data,
      roles: (a.data?.roles?.create || []).map((r: any) => ({ role: { name: r.roleId === 'r-emp' ? 'Employee' : r.roleId } })),
    })),
    update: fn(async (a: any) => ({ id: a.where?.id || 'u1', roles: [], permissions: [], ...a.data })),
  };
  prismaMock.role = { findMany: fn(async () => []) };
  prismaMock.userRole = { deleteMany: fn(async () => ({})), create: fn(async () => ({})) };
  prismaMock.permission = { findMany: fn(async () => []) };
  prismaMock.userPermission = { deleteMany: fn(async () => ({})), create: fn(async () => ({})), count: fn(async () => 0) };
  prismaMock.lead = { count: fn(async () => 0), groupBy: fn(async () => []), findMany: fn(async () => []) };
  prismaMock.caseRecord = { count: fn(async () => 0), groupBy: fn(async () => []) };
  prismaMock.task = { count: fn(async () => 0) };
  prismaMock.interaction = { findMany: fn(async () => []) };
  // Lead sheets: no per-person sheet grants unless a test sets them (lead reads then stay on the CRM scope).
  prismaMock.leadSheetAccess = { findMany: fn(async () => []), findFirst: fn(async () => null), count: fn(async () => 0) };
  prismaMock.auditLog = { findMany: fn(async () => []), count: fn(async () => 0) };
  prismaMock.$transaction = fn(async (cb: any) => cb(prismaMock));
}

const user = (overrides: any) => ({ id: 'u1', email: 'u@test.local', name: 'User', roles: ['Employee'], permissions: ['crm.*'], ...overrides });
const financeManager = () => user({ id: 'u-fin', email: 'fin@test.local', name: 'Fin Mgr', roles: ['Finance Manager'], permissions: ['finance.*', 'reports.*'] });
const approver = (role: string) => user({ id: 'u-approver', email: 'approver@test.local', name: role, roles: [role], permissions: ['*'] });

const jsonReq = (url: string, method: string, body: any) =>
  new Request(url, { method, headers: { 'Content-Type': 'application/json' }, ...(method === 'GET' || method === 'HEAD' ? {} : { body: JSON.stringify(body) }) }) as any;

describe('Forced password change', () => {
  beforeEach(() => { sessionState.user = null; vi.clearAllMocks(); setDefaults(); });

  it('blocks a flagged user from any business API with 403 PASSWORD_CHANGE_REQUIRED', async () => {
    sessionState.user = user({ mustChangePassword: true, permissions: ['reports.*'] });
    const { GET } = await import('../app/api/reports/route');
    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(403);
    expect(body.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect(prismaMock.lead.count).not.toHaveBeenCalled();
  });

  it('blocks a flagged user even with Super Admin role and wildcard permissions', async () => {
    sessionState.user = user({ roles: ['Super Admin'], permissions: ['*'], mustChangePassword: true });
    const { GET } = await import('../app/api/finance/payments/route');
    const res = await GET(jsonReq('http://localhost/api/finance/payments', 'GET', null));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('PASSWORD_CHANGE_REQUIRED');
  });
});

describe('Self-service password change', () => {
  beforeEach(() => { sessionState.user = null; vi.clearAllMocks(); setDefaults(); });

  it('rejects a wrong current password and does not update the user', async () => {
    const { auditLog } = await import('@/lib/audit');
    sessionState.user = user({ id: 'u-pw', mustChangePassword: true, permissions: [] });
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u-pw', passwordHash: await bcrypt.hash('OldPassword@123', 4), status: 'ACTIVE', deletedAt: null });
    const { POST } = await import('../app/api/account/password/route');
    const res = await POST(jsonReq('http://localhost/api/account/password', 'POST', { currentPassword: 'WrongPassword@123', newPassword: 'BrandNewPass@456' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Current password is incorrect/i);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('rejects a weak new password before checking the hash', async () => {
    sessionState.user = user({ id: 'u-pw', mustChangePassword: true, permissions: [] });
    const { POST } = await import('../app/api/account/password/route');
    const res = await POST(jsonReq('http://localhost/api/account/password', 'POST', { currentPassword: 'OldPassword@123', newPassword: 'short' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/at least 12 characters/i);
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });

  it('rejects reusing the same password', async () => {
    sessionState.user = user({ id: 'u-pw', mustChangePassword: true, permissions: [] });
    const { POST } = await import('../app/api/account/password/route');
    const res = await POST(jsonReq('http://localhost/api/account/password', 'POST', { currentPassword: 'SamePassword@123', newPassword: 'SamePassword@123' }));
    expect(res.status).toBe(400);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('accepts a policy-compliant change, stores a bcrypt hash, clears the flag and audits', async () => {
    const { auditLog } = await import('@/lib/audit');
    sessionState.user = user({ id: 'u-pw', mustChangePassword: true, permissions: [] });
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u-pw', passwordHash: await bcrypt.hash('OldPassword@123', 4), status: 'ACTIVE', deletedAt: null });
    const { POST } = await import('../app/api/account/password/route');
    const res = await POST(jsonReq('http://localhost/api/account/password', 'POST', { currentPassword: 'OldPassword@123', newPassword: 'BrandNewPass@456' }));
    expect(res.status).toBe(200);
    const upd = prismaMock.user.update.mock.calls[0][0];
    expect(upd.data.mustChangePassword).toBe(false);
    expect(typeof upd.data.passwordHash).toBe('string');
    expect(upd.data.passwordHash.startsWith('$2')).toBe(true);
    expect(upd.data.passwordHash).not.toContain('BrandNewPass@456');
    expect(upd.data.passwordChangedAt).toBeInstanceOf(Date);
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'CHANGE_PASSWORD', entityId: 'u-pw' }));
    expect(JSON.stringify((auditLog as any).mock.calls)).not.toContain('BrandNewPass@456');
  });
});

describe('Finance approval: MD/CEO only (Super Admin break-glass)', () => {
  beforeEach(() => { sessionState.user = null; vi.clearAllMocks(); setDefaults(); });

  it('Finance Manager cannot verify a pending payment (RECEIVED)', async () => {
    sessionState.user = financeManager();
    prismaMock.payment.findUnique.mockResolvedValue({ id: 'p1', status: 'PENDING', allocations: [], reference: null, notes: null });
    const { PATCH } = await import('../app/api/finance/payments/[id]/route');
    const res = await PATCH(jsonReq('http://localhost/api/finance/payments/p1', 'PATCH', { status: 'RECEIVED' }), { params: Promise.resolve({ id: 'p1' }) });
    expect(res.status).toBe(403);
    expect(prismaMock.payment.update).not.toHaveBeenCalled();
  });

  it('Finance Manager cannot approve a refund (REFUNDED)', async () => {
    sessionState.user = financeManager();
    prismaMock.payment.findUnique.mockResolvedValue({ id: 'p1', status: 'PENDING', allocations: [], reference: 'REFUND_REQ:x', notes: null });
    const { PATCH } = await import('../app/api/finance/payments/[id]/route');
    const res = await PATCH(jsonReq('http://localhost/api/finance/payments/p1', 'PATCH', { status: 'REFUNDED' }), { params: Promise.resolve({ id: 'p1' }) });
    expect(res.status).toBe(403);
    expect(prismaMock.payment.update).not.toHaveBeenCalled();
  });

  it('Finance Manager cannot create a payment that is already RECEIVED', async () => {
    sessionState.user = financeManager();
    const { POST } = await import('../app/api/finance/payments/route');
    const res = await POST(jsonReq('http://localhost/api/finance/payments', 'POST', { amount: 500, mode: 'CASH', status: 'RECEIVED' }));
    expect(res.status).toBe(403);
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('Finance Manager CAN record a PENDING payment (request, not approval)', async () => {
    sessionState.user = financeManager();
    const { POST } = await import('../app/api/finance/payments/route');
    const res = await POST(jsonReq('http://localhost/api/finance/payments', 'POST', { amount: 500, mode: 'CASH' }));
    expect(res.status).toBe(201);
    expect(prismaMock.payment.create.mock.calls[0][0].data.status).toBe('PENDING');
  });

  it('Finance Manager cannot record a reconciliation', async () => {
    sessionState.user = financeManager();
    const { POST } = await import('../app/api/finance/reconciliation/route');
    const res = await POST(jsonReq('http://localhost/api/finance/reconciliation', 'POST', { periodStart: '2026-01-01', periodEnd: '2026-01-31' }));
    expect(res.status).toBe(403);
  });

  it('HR Manager cannot approve/process a payroll run even with hrms.* permission', async () => {
    sessionState.user = user({ id: 'u-hr', roles: ['HR Manager'], permissions: ['hrms.*', 'reports.*'] });
    const { PATCH } = await import('../app/api/hrms/payroll-runs/[id]/route');
    const res = await PATCH(jsonReq('http://localhost/api/hrms/payroll-runs/run1', 'PATCH', { status: 'PROCESSED' }), { params: Promise.resolve({ id: 'run1' }) });
    expect(res.status).toBe(403);
    expect(prismaMock.payrollRun.update).not.toHaveBeenCalled();
  });

  it('HR Manager cannot mark a payroll run PAID', async () => {
    sessionState.user = user({ id: 'u-hr', roles: ['HR Manager'], permissions: ['hrms.*'] });
    const { PATCH } = await import('../app/api/hrms/payroll-runs/[id]/route');
    const res = await PATCH(jsonReq('http://localhost/api/hrms/payroll-runs/run1', 'PATCH', { status: 'PAID' }), { params: Promise.resolve({ id: 'run1' }) });
    expect(res.status).toBe(403);
  });

  it('HR Manager cannot record a payroll payment', async () => {
    sessionState.user = user({ id: 'u-hr', roles: ['HR Manager'], permissions: ['hrms.*'] });
    const { POST } = await import('../app/api/hrms/payroll-payments/route');
    const res = await POST(jsonReq('http://localhost/api/hrms/payroll-payments', 'POST', { payrollItemId: 'pi1', amount: 1000, mode: 'BANK' }));
    expect(res.status).toBe(403);
    expect(prismaMock.payrollPayment.create).not.toHaveBeenCalled();
  });

  it('Finance Manager holding hrms.* still cannot record a payroll payment or approve a run', async () => {
    sessionState.user = user({ id: 'u-fin', roles: ['Finance Manager', 'HR Manager'], permissions: ['finance.*', 'hrms.*'] });
    const { POST } = await import('../app/api/hrms/payroll-payments/route');
    const res = await POST(jsonReq('http://localhost/api/hrms/payroll-payments', 'POST', { payrollItemId: 'pi1', amount: 1000, mode: 'BANK' }));
    expect(res.status).toBe(403);
    const { PATCH } = await import('../app/api/hrms/payroll-runs/[id]/route');
    const res2 = await PATCH(jsonReq('http://localhost/api/hrms/payroll-runs/run1', 'PATCH', { status: 'PROCESSED' }), { params: Promise.resolve({ id: 'run1' }) });
    expect(res2.status).toBe(403);
  });

  it('Finance Manager may still edit a DRAFT payroll run (non-financial-approval edit)', async () => {
    sessionState.user = user({ id: 'u-fin', roles: ['Finance'], permissions: ['finance.*', 'hrms.*'] });
    const { PATCH } = await import('../app/api/hrms/payroll-runs/[id]/route');
    const res = await PATCH(jsonReq('http://localhost/api/hrms/payroll-runs/run1', 'PATCH', { status: 'DRAFT', notes: 'draft note' }), { params: Promise.resolve({ id: 'run1' }) });
    expect(res.status).toBe(200);
  });

  it.each(['MD', 'CEO', 'Super Admin'])('%s CAN verify a payment as RECEIVED', async (role) => {
    sessionState.user = approver(role);
    prismaMock.payment.findUnique.mockResolvedValue({ id: 'p1', status: 'PENDING', allocations: [], reference: null, notes: null });
    const { PATCH } = await import('../app/api/finance/payments/[id]/route');
    const res = await PATCH(jsonReq('http://localhost/api/finance/payments/p1', 'PATCH', { status: 'RECEIVED' }), { params: Promise.resolve({ id: 'p1' }) });
    expect(res.status).toBe(200);
    expect(prismaMock.payment.update).toHaveBeenCalled();
  });

  it.each(['MD', 'CEO', 'Super Admin'])('%s CAN approve a refund', async (role) => {
    sessionState.user = approver(role);
    prismaMock.payment.findUnique.mockResolvedValue({ id: 'p1', status: 'PENDING', allocations: [], reference: 'REFUND_REQ:x', notes: null });
    const { PATCH } = await import('../app/api/finance/payments/[id]/route');
    const res = await PATCH(jsonReq('http://localhost/api/finance/payments/p1', 'PATCH', { status: 'REFUNDED' }), { params: Promise.resolve({ id: 'p1' }) });
    expect(res.status).toBe(200);
  });

  it.each(['MD', 'CEO'])('%s CAN record a reconciliation', async (role) => {
    sessionState.user = approver(role);
    const { POST } = await import('../app/api/finance/reconciliation/route');
    const res = await POST(jsonReq('http://localhost/api/finance/reconciliation', 'POST', { periodStart: '2026-01-01', periodEnd: '2026-01-31' }));
    expect(res.status).toBe(201);
  });

  it.each(['MD', 'CEO'])('%s CAN approve/process a payroll run and mark it paid', async (role) => {
    sessionState.user = approver(role);
    const { PATCH } = await import('../app/api/hrms/payroll-runs/[id]/route');
    const res = await PATCH(jsonReq('http://localhost/api/hrms/payroll-runs/run1', 'PATCH', { status: 'PROCESSED' }), { params: Promise.resolve({ id: 'run1' }) });
    expect(res.status).toBe(200);
    const res2 = await PATCH(jsonReq('http://localhost/api/hrms/payroll-runs/run1', 'PATCH', { status: 'PAID' }), { params: Promise.resolve({ id: 'run1' }) });
    expect(res2.status).toBe(200);
  });

  it.each(['MD', 'CEO'])('%s CAN record a payroll payment', async (role) => {
    sessionState.user = approver(role);
    const { POST } = await import('../app/api/hrms/payroll-payments/route');
    const res = await POST(jsonReq('http://localhost/api/hrms/payroll-payments', 'POST', { payrollItemId: 'pi1', amount: 1000, mode: 'BANK' }));
    expect(res.status).toBe(201);
    expect(prismaMock.payrollItem.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'pi1' }, data: { status: 'PAID' } }));
  });
});

describe('Admin user & role management APIs', () => {
  beforeEach(() => { sessionState.user = null; vi.clearAllMocks(); setDefaults(); });

  it('blocks Finance Manager and HR Manager from listing users', async () => {
    const { GET } = await import('../app/api/admin/users/route');
    sessionState.user = financeManager();
    expect((await GET()).status).toBe(403);
    sessionState.user = user({ roles: ['HR Manager'], permissions: ['hrms.*', 'reports.*'] });
    expect((await GET()).status).toBe(403);
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
  });

  it('blocks non-admins from creating users, updating users and resetting passwords', async () => {
    sessionState.user = user({ roles: ['Team Leader'], permissions: ['crm.*', 'hrms.*'] });
    const users = await import('../app/api/admin/users/route');
    const byId = await import('../app/api/admin/users/[id]/route');
    const reset = await import('../app/api/admin/users/[id]/reset-password/route');
    expect((await users.POST(jsonReq('http://localhost/api/admin/users', 'POST', { name: 'X', email: 'x@test.local', roles: ['Employee'] }))).status).toBe(403);
    expect((await byId.PATCH(jsonReq('http://localhost/api/admin/users/u2', 'PATCH', { roles: ['MD'] }), { params: Promise.resolve({ id: 'u2' }) })).status).toBe(403);
    expect((await reset.POST(jsonReq('http://localhost/api/admin/users/u2/reset-password', 'POST', {}), { params: Promise.resolve({ id: 'u2' }) })).status).toBe(403);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('directory never returns password hashes or credential fields', async () => {
    sessionState.user = approver('Super Admin');
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'u1', name: 'A', email: 'a@test.local', status: 'ACTIVE', mustChangePassword: false, passwordChangedAt: null, createdAt: new Date(), orgUnit: null, roles: [{ role: { name: 'Employee' } }], employee: { id: 'e1', department: 'Finance', designation: 'Exec', employeeCode: 'DP-1' }, passwordHash: '$2a$12$SHOULD_NOT_LEAK' },
    ]);
    const { GET } = await import('../app/api/admin/users/route');
    const res = await GET();
    expect(res.status).toBe(200);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain('passwordHash');
    expect(text).not.toContain('$2a$');
    expect(text).not.toContain('SHOULD_NOT_LEAK');
  });

  it('create user rejects roles that do not exist in the database (never trusts client role names)', async () => {
    sessionState.user = approver('Super Admin');
    prismaMock.role.findMany.mockResolvedValue([]);
    const { POST } = await import('../app/api/admin/users/route');
    const res = await POST(jsonReq('http://localhost/api/admin/users', 'POST', { name: 'New Person', email: 'new@test.local', roles: ['Grand Poobah'] }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Unknown role/i);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it('create user rejects departments outside the approved list', async () => {
    sessionState.user = approver('Super Admin');
    const { POST } = await import('../app/api/admin/users/route');
    const res = await POST(jsonReq('http://localhost/api/admin/users', 'POST', { name: 'New Person', email: 'new@test.local', roles: ['Employee'], department: 'Shadow Dept' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Unknown department/i);
  });

  it('create user returns 409 for an existing email', async () => {
    sessionState.user = approver('Super Admin');
    prismaMock.role.findMany.mockResolvedValue([{ id: 'r-emp', name: 'Employee' }]);
    prismaMock.user.findUnique.mockResolvedValue({ id: 'existing', email: 'dup@test.local' });
    const { POST } = await import('../app/api/admin/users/route');
    const res = await POST(jsonReq('http://localhost/api/admin/users', 'POST', { name: 'Dup', email: 'dup@test.local', roles: ['Employee'] }));
    expect(res.status).toBe(409);
  });

  it('create user issues a one-time policy-compliant temporary password, stores only a bcrypt hash, and forces change', async () => {
    const { auditLog } = await import('@/lib/audit');
    const { passwordPolicyError } = await import('@/lib/password');
    sessionState.user = approver('MD');
    prismaMock.role.findMany.mockResolvedValue([{ id: 'r-emp', name: 'Employee' }]);
    const { POST } = await import('../app/api/admin/users/route');
    const res = await POST(jsonReq('http://localhost/api/admin/users', 'POST', { name: 'New Person', email: 'New@Test.local', roles: ['Employee'], department: 'Finance' }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(typeof body.temporaryPassword).toBe('string');
    expect(passwordPolicyError(body.temporaryPassword)).toBeNull();
    expect(body.user.mustChangePassword).toBe(true);
    expect(JSON.stringify(body)).not.toContain('passwordHash');
    expect(JSON.stringify(body)).not.toContain('$2');

    const createArg = prismaMock.user.create.mock.calls[0][0].data;
    expect(createArg.mustChangePassword).toBe(true);
    expect(createArg.email).toBe('new@test.local');
    expect(createArg.passwordHash.startsWith('$2')).toBe(true);
    expect(await bcrypt.compare(body.temporaryPassword, createArg.passwordHash)).toBe(true);
    expect(createArg.roles.create).toEqual([{ roleId: 'r-emp' }]);
    expect(prismaMock.employee.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ department: 'Finance', email: 'new@test.local' }) }));
    // temp password must never be written to the audit trail
    expect(JSON.stringify((auditLog as any).mock.calls)).not.toContain(body.temporaryPassword);
  });

  it('cannot deactivate your own admin account', async () => {
    sessionState.user = user({ id: 'admin1', roles: ['Super Admin'], permissions: ['*'] });
    prismaMock.user.findUnique.mockResolvedValue({ id: 'admin1', email: 'owner@test.local', name: 'Owner', status: 'ACTIVE', deletedAt: null, roles: [{ role: { id: 'r-sa', name: 'Super Admin' } }], employee: null });
    const { PATCH } = await import('../app/api/admin/users/[id]/route');
    const res = await PATCH(jsonReq('http://localhost/api/admin/users/admin1', 'PATCH', { status: 'INACTIVE' }), { params: Promise.resolve({ id: 'admin1' }) });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/cannot deactivate your own account/i);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('cannot remove your own Super Admin role', async () => {
    sessionState.user = user({ id: 'admin1', roles: ['Super Admin'], permissions: ['*'] });
    prismaMock.user.findUnique.mockResolvedValue({ id: 'admin1', email: 'owner@test.local', name: 'Owner', status: 'ACTIVE', deletedAt: null, roles: [{ role: { id: 'r-sa', name: 'Super Admin' } }], employee: null });
    const { PATCH } = await import('../app/api/admin/users/[id]/route');
    const res = await PATCH(jsonReq('http://localhost/api/admin/users/admin1', 'PATCH', { roles: ['Employee'] }), { params: Promise.resolve({ id: 'admin1' }) });
    expect(res.status).toBe(400);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('rejects unknown role assignments when updating another user', async () => {
    sessionState.user = approver('CEO');
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u2', email: 'u2@test.local', name: 'U2', status: 'ACTIVE', deletedAt: null, roles: [], employee: null });
    prismaMock.role.findMany.mockResolvedValue([]);
    const { PATCH } = await import('../app/api/admin/users/[id]/route');
    const res = await PATCH(jsonReq('http://localhost/api/admin/users/u2', 'PATCH', { roles: ['Imaginary Admin'] }), { params: Promise.resolve({ id: 'u2' }) });
    expect(res.status).toBe(400);
    expect(prismaMock.userRole.deleteMany).not.toHaveBeenCalled();
  });

  it('rejects unknown department when updating a user', async () => {
    sessionState.user = approver('CEO');
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u2', email: 'u2@test.local', name: 'U2', status: 'ACTIVE', deletedAt: null, roles: [], employee: null });
    const { PATCH } = await import('../app/api/admin/users/[id]/route');
    const res = await PATCH(jsonReq('http://localhost/api/admin/users/u2', 'PATCH', { department: 'Made Up' }), { params: Promise.resolve({ id: 'u2' }) });
    expect(res.status).toBe(400);
  });

  it('admin can change another user\'s roles and department (roles replaced from DB ids only)', async () => {
    sessionState.user = approver('CEO');
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u2', email: 'u2@test.local', name: 'U2', status: 'ACTIVE', deletedAt: null, roles: [{ role: { id: 'r-old', name: 'Employee' } }], employee: { id: 'e2', department: 'Finance', designation: null } });
    prismaMock.role.findMany.mockResolvedValue([{ id: 'r-tl', name: 'Team Leader' }]);
    prismaMock.user.update.mockResolvedValue({ id: 'u2', name: 'U2', email: 'u2@test.local', status: 'ACTIVE', roles: [{ role: { name: 'Team Leader' } }], permissions: [] });
    const { PATCH } = await import('../app/api/admin/users/[id]/route');
    const res = await PATCH(jsonReq('http://localhost/api/admin/users/u2', 'PATCH', { roles: ['Team Leader'], department: 'Sales & Counselling' }), { params: Promise.resolve({ id: 'u2' }) });
    expect(res.status).toBe(200);
    expect(prismaMock.userRole.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u2' } });
    expect(prismaMock.userRole.create).toHaveBeenCalledWith({ data: { userId: 'u2', roleId: 'r-tl' } });
    expect(prismaMock.employee.update).toHaveBeenCalledWith({ where: { id: 'e2' }, data: { department: 'Sales & Counselling', designation: null } });
    expect((await res.json()).user.roles).toEqual(['Team Leader']);
  });

  it('reset password issues a one-time temp password, stores a bcrypt hash, forces change, and audits without the secret', async () => {
    const { auditLog } = await import('@/lib/audit');
    const { passwordPolicyError } = await import('@/lib/password');
    sessionState.user = approver('Super Admin');
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u2', email: 'u2@test.local', deletedAt: null });
    const { POST } = await import('../app/api/admin/users/[id]/reset-password/route');
    const res = await POST(jsonReq('http://localhost/api/admin/users/u2/reset-password', 'POST', {}), { params: Promise.resolve({ id: 'u2' }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(passwordPolicyError(body.temporaryPassword)).toBeNull();
    const upd = prismaMock.user.update.mock.calls[0][0];
    expect(upd.data.mustChangePassword).toBe(true);
    expect(upd.data.passwordHash.startsWith('$2')).toBe(true);
    expect(await bcrypt.compare(body.temporaryPassword, upd.data.passwordHash)).toBe(true);
    expect(JSON.stringify(body)).not.toContain('passwordHash');
    expect(JSON.stringify((auditLog as any).mock.calls)).not.toContain(body.temporaryPassword);
  });

  it('reset password returns 404 for a missing/deleted user', async () => {
    sessionState.user = approver('Super Admin');
    prismaMock.user.findUnique.mockResolvedValue(null);
    const { POST } = await import('../app/api/admin/users/[id]/reset-password/route');
    const res = await POST(jsonReq('http://localhost/api/admin/users/ghost/reset-password', 'POST', {}), { params: Promise.resolve({ id: 'ghost' }) });
    expect(res.status).toBe(404);
  });
});

describe('HRMS scoping (self / team / org)', () => {
  beforeEach(() => { sessionState.user = null; vi.clearAllMocks(); setDefaults(); });

  it('Team Leader can mark attendance for a team member but not for an employee outside the team', async () => {
    sessionState.user = user({ id: 'u-lead', roles: ['Team Leader'], permissions: ['crm.*', 'hrms.*', 'reports.*'] });
    prismaMock.employee.findFirst.mockResolvedValue({ id: 'emp-lead', department: 'Sales & Counselling', managerId: null });
    prismaMock.employee.findMany.mockResolvedValue([{ id: 'emp-team' }]);
    const { POST } = await import('../app/api/hrms/attendance/route');

    const ok = await POST(jsonReq('http://localhost/api/hrms/attendance', 'POST', { employeeId: 'emp-team', date: '2026-12-17', status: 'PRESENT' }));
    expect(ok.status).toBe(201);
    expect(prismaMock.attendanceRecord.create).toHaveBeenCalledTimes(1);

    const denied = await POST(jsonReq('http://localhost/api/hrms/attendance', 'POST', { employeeId: 'emp-outside', date: '2026-12-17', status: 'PRESENT' }));
    expect(denied.status).toBe(403);
    expect(prismaMock.attendanceRecord.create).toHaveBeenCalledTimes(1);
  });

  it('Team Leader cannot mark their own attendance through the HRMS endpoint (must self check-in)', async () => {
    sessionState.user = user({ id: 'u-lead', roles: ['Team Leader'], permissions: ['crm.*', 'hrms.*'] });
    prismaMock.employee.findFirst.mockResolvedValue({ id: 'emp-lead', department: 'Sales & Counselling', managerId: null });
    prismaMock.employee.findMany.mockResolvedValue([{ id: 'emp-team' }]);
    const { POST } = await import('../app/api/hrms/attendance/route');
    const res = await POST(jsonReq('http://localhost/api/hrms/attendance', 'POST', { employeeId: 'emp-lead', date: '2026-12-17', status: 'PRESENT' }));
    expect(res.status).toBe(403);
    expect(prismaMock.attendanceRecord.create).not.toHaveBeenCalled();
  });

  it('Team Leader attendance list is filtered to their scope, not the whole organisation', async () => {
    sessionState.user = user({ id: 'u-lead', roles: ['Team Leader'], permissions: ['crm.*', 'hrms.*'] });
    prismaMock.employee.findFirst.mockResolvedValue({ id: 'emp-lead', department: 'Sales & Counselling', managerId: null });
    prismaMock.employee.findMany.mockResolvedValue([{ id: 'emp-team' }]);
    const { GET } = await import('../app/api/hrms/attendance/route');
    const res = await GET(new Request('http://localhost/api/hrms/attendance') as any);
    expect(res.status).toBe(200);
    const where = prismaMock.attendanceRecord.findMany.mock.calls[0][0].where;
    expect(where.employeeId).toEqual({ in: ['emp-lead', 'emp-team'] });
  });

  it('HR Manager sees all employees\' attendance (unrestricted scope)', async () => {
    sessionState.user = user({ id: 'u-hr', roles: ['HR Manager'], permissions: ['hrms.*'] });
    const { GET } = await import('../app/api/hrms/attendance/route');
    const res = await GET(new Request('http://localhost/api/hrms/attendance') as any);
    expect(res.status).toBe(200);
    const where = prismaMock.attendanceRecord.findMany.mock.calls[0][0].where;
    expect(where.employeeId).toEqual({ not: null });
    expect(prismaMock.employee.findFirst).not.toHaveBeenCalled();
  });

  it('an Employee without hrms.* permission cannot mark attendance at all', async () => {
    sessionState.user = user({ id: 'u-emp', roles: ['Employee'], permissions: ['crm.*', 'documents.*'] });
    const { POST } = await import('../app/api/hrms/attendance/route');
    const res = await POST(jsonReq('http://localhost/api/hrms/attendance', 'POST', { employeeId: 'emp-lead', date: '2026-12-17', status: 'PRESENT' }));
    expect(res.status).toBe(403);
    expect(prismaMock.attendanceRecord.create).not.toHaveBeenCalled();
  });
});

describe('Reports & audit scoping', () => {
  beforeEach(() => { sessionState.user = null; vi.clearAllMocks(); setDefaults(); });

  it('Team Leader report: finance + HR restricted, own-row productivity only, team lead scope', async () => {
    sessionState.user = user({ id: 'u-lead', roles: ['Team Leader'], permissions: ['crm.*', 'reports.*'] });
    prismaMock.employee.findFirst.mockResolvedValue(null);
    const { GET } = await import('../app/api/reports/route');
    const res = await GET();
    expect(res.status).toBe(200);
    const { report } = await res.json();
    expect(report.scope).toBe('team');
    expect(report.finance).toEqual({ restricted: true });
    expect(report.hr).toEqual({ restricted: true });
    expect(prismaMock.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'u-lead' } }));
    const leadWhere = prismaMock.lead.count.mock.calls[0][0].where;
    expect(JSON.stringify(leadWhere)).toContain('u-lead');
    expect(report.counsellors).toEqual([]);
  });

  it('Team Leader report: org-wide productivity list is never queried', async () => {
    sessionState.user = user({ id: 'u-lead', roles: ['Team Leader'], permissions: ['crm.*', 'reports.*'] });
    prismaMock.employee.findFirst.mockResolvedValue({ id: 'emp-lead', department: 'Immigration', managerId: null });
    prismaMock.employee.findMany.mockResolvedValue([{ userId: 'u-team' }]);
    const { GET } = await import('../app/api/reports/route');
    await GET();
    expect(prismaMock.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'u-lead' } }));
    const scopeJson = JSON.stringify(prismaMock.lead.count.mock.calls[0][0].where);
    expect(scopeJson).toContain('u-team');
    expect(scopeJson).not.toContain('"deletedAt":null}}]}');
  });

  it('HR Manager report: HR visible, finance restricted, organisation scope', async () => {
    sessionState.user = user({ id: 'u-hr', roles: ['HR Manager'], permissions: ['hrms.*', 'reports.*'] });
    const { GET } = await import('../app/api/reports/route');
    const res = await GET();
    const { report } = await res.json();
    expect(report.scope).toBe('organisation');
    expect(report.finance).toEqual({ restricted: true });
    expect(report.hr).not.toHaveProperty('restricted');
    expect(prismaMock.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { deletedAt: null } }));
  });

  it('Finance Manager report: finance visible, HR restricted', async () => {
    sessionState.user = financeManager();
    const { GET } = await import('../app/api/reports/route');
    const res = await GET();
    const { report } = await res.json();
    expect(report.hr).toEqual({ restricted: true });
    expect(report.finance).not.toHaveProperty('restricted');
  });

  it('audit logs: Finance Manager is forbidden, HR Manager is allowed', async () => {
    const { GET } = await import('../app/api/audit-logs/route');
    sessionState.user = financeManager();
    const denied = await GET(jsonReq('http://localhost/api/audit-logs', 'GET', null));
    expect(denied.status).toBe(403);
    expect(prismaMock.auditLog.findMany).not.toHaveBeenCalled();

    sessionState.user = user({ id: 'u-hr', roles: ['HR Manager'], permissions: ['hrms.*', 'reports.*'] });
    const allowed = await GET(jsonReq('http://localhost/api/audit-logs', 'GET', null));
    expect(allowed.status).toBe(200);
    expect(prismaMock.auditLog.findMany).toHaveBeenCalled();
  });

  it('audit logs: plain Employee is forbidden', async () => {
    sessionState.user = user({ id: 'u-emp', roles: ['Employee'], permissions: ['crm.*', 'documents.*'] });
    const { GET } = await import('../app/api/audit-logs/route');
    const res = await GET(jsonReq('http://localhost/api/audit-logs', 'GET', null));
    expect(res.status).toBe(403);
    expect(prismaMock.auditLog.findMany).not.toHaveBeenCalled();
  });
});
