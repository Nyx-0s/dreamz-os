import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import crypto from 'crypto';

const prisma = new PrismaClient();
const sessionState: any = { user: null };
vi.mock('next-auth', () => ({ getServerSession: vi.fn(async () => sessionState.user ? { user: sessionState.user } : null) }));

function makeUser(overrides: Partial<{id:string;email:string;name:string;roles:string[];permissions:string[]}> = {}) {
  return { id: 'u-test', email: 't@test.local', name: 'Test', roles: ['Counsellor'], permissions: [], ...overrides };
}

function hashToken(raw:string){ return crypto.createHash('sha256').update(raw).digest('hex'); }

let dbAvailable = true;
let employee:any; let device:any; let rawToken=''; let user:any;

beforeAll(async () => {
  try { await prisma.$queryRaw`SELECT 1`; } catch { dbAvailable = false; return; }
  user = await prisma.user.create({ data: { email: `calls-${Date.now()}@test.local`, name: 'Calls Tester', passwordHash: 'x' } });
  employee = await prisma.employee.create({ data: { employeeCode: `DZ-CALL-${Date.now()}`, firstName: 'Call', lastName: 'Tester', department: 'Sales', designation: 'Counsellor', status: 'ACTIVE', joinDate: new Date('2026-01-01'), userId: user.id } });
  rawToken = 'dpd_' + crypto.randomBytes(32).toString('hex');
  device = await prisma.employeeDevice.create({ data: { employeeId: employee.id, label: 'Test Phone', platform: 'ANDROID', tokenPrefix: rawToken.slice(0,12), tokenHash: hashToken(rawToken), isActive: true, issuedById: user.id } });
});

afterAll(async () => {
  if (!dbAvailable) { await prisma.$disconnect(); return; }
  await prisma.callLog.deleteMany({ where: { deviceId: device.id } });
  await prisma.employeeDevice.deleteMany({ where: { id: device.id } });
  await prisma.employee.deleteMany({ where: { id: employee.id } });
  await prisma.user.deleteMany({ where: { id: user.id } });
  await prisma.$disconnect();
});

describe('Call tracking integration (real DB)', () => {
  it('ingests a call log with valid device token', async () => {
    if (!dbAvailable) return;
    const { POST } = await import('../app/api/calls/ingest/route');
    const req = new Request('http://localhost/api/calls/ingest', { method:'POST', headers: { 'Content-Type':'application/json', 'Authorization': 'Bearer ' + rawToken }, body: JSON.stringify({ externalId:'ext-1', direction:'OUTBOUND', phoneNumber:'+919999000001', contactName:'Prospect A', startedAt: new Date().toISOString(), durationSeconds: 125, status:'CONNECTED' }) });
    const res = await POST(req as any);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.updated).toBe(false);
  });

  it('updates same call log idempotently by externalId', async () => {
    if (!dbAvailable) return;
    const { POST } = await import('../app/api/calls/ingest/route');
    const req = new Request('http://localhost/api/calls/ingest', { method:'POST', headers: { 'Content-Type':'application/json', 'Authorization': 'Bearer ' + rawToken }, body: JSON.stringify({ externalId:'ext-1', direction:'OUTBOUND', phoneNumber:'+919999000001', contactName:'Prospect A', startedAt: new Date().toISOString(), durationSeconds: 200, status:'CONNECTED' }) });
    const res = await POST(req as any);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.updated).toBe(true);
    const count = await prisma.callLog.count({ where: { deviceId: device.id, externalId:'ext-1' } });
    expect(count).toBe(1);
    const log = await prisma.callLog.findFirst({ where: { deviceId: device.id, externalId:'ext-1' } });
    expect(log?.durationSeconds).toBe(200);
  });

  it('rejects ingest with bad token', async () => {
    if (!dbAvailable) return;
    const { POST } = await import('../app/api/calls/ingest/route');
    const req = new Request('http://localhost/api/calls/ingest', { method:'POST', headers: { 'Content-Type':'application/json', 'Authorization': 'Bearer bad' }, body: JSON.stringify({ externalId:'ext-2', direction:'OUTBOUND', phoneNumber:'+919999000002', startedAt: new Date().toISOString(), durationSeconds: 10, status:'CONNECTED' }) });
    const res = await POST(req as any);
    expect(res.status).toBe(401);
  });

  it('lists calls for manager with calls.read', async () => {
    if (!dbAvailable) return;
    sessionState.user = makeUser({ id: user.id, roles: ['HR Manager'], permissions: ['calls.read'] });
    const { GET } = await import('../app/api/calls/route');
    const res = await GET(new Request('http://localhost/api/calls?employeeId=' + employee.id) as any);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.calls.length).toBeGreaterThan(0);
    expect(data.calls[0].employee.firstName).toBe('Call');
  });

  it('blocks calls list without permission', async () => {
    if (!dbAvailable) return;
    sessionState.user = makeUser({ id: 'random', roles: ['Counsellor'], permissions: ['crm.*'] });
    const { GET } = await import('../app/api/calls/route');
    const res = await GET(new Request('http://localhost/api/calls') as any);
    expect(res.status).toBe(403);
  });

  it('returns 404 for missing recording', async () => {
    if (!dbAvailable) return;
    sessionState.user = makeUser({ id: user.id, roles: ['HR Manager'], permissions: ['calls.read'] });
    const log = await prisma.callLog.findFirst({ where: { deviceId: device.id, externalId:'ext-1' } });
    const { GET } = await import('../app/api/calls/[id]/recording/route');
    const res = await GET(new Request('http://localhost/api/calls/'+log!.id+'/recording') as any, { params: Promise.resolve({ id: log!.id }) });
    expect(res.status).toBe(404);
  });
});
