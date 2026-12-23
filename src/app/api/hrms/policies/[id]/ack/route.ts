import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, hasPermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

const schema = z.object({ employeeId: z.string().min(1) });
export async function POST(req:NextRequest,{params}:{params:Promise<{id:string}>}){ try{
  const { id } = await params;
  const user = await requireUser();
  const { assertSameOrigin } = await import('@/lib/csrf');
  assertSameOrigin(req);
  const rl = await checkRateLimit({ key: rateLimitKey(req, `policy-ack:${user.id}`), limit: 30, windowMs: 60_000 });
  if (!rl.ok) return bad('Too many requests', 429);
  const body=await req.json(); const parsed=schema.safeParse(body); if(!parsed.success) return bad('Validation failed',400,parsed.error.flatten());
  const isHr = hasPermission(user, 'hrms.*');
  if (!isHr) {
    const selfEmp = await prisma.employee.findFirst({ where: { userId: user.id } });
    if (!selfEmp || selfEmp.id !== parsed.data.employeeId) return bad('Forbidden', 403);
  }
  const ack=await prisma.policyAcknowledgement.upsert({ where:{policyId_employeeId:{policyId:id,employeeId:parsed.data.employeeId}}, update:{acknowledgedAt:new Date()}, create:{policyId:id,employeeId:parsed.data.employeeId}});
  await auditLog({actorId:user.id,action:'ACK_POLICY',entityType:'PolicyAcknowledgement',entityId:ack.id,summary:'Policy acknowledged',after:{policyId:id,employeeId:parsed.data.employeeId}});
  return ok({ack},201);
}catch(e){return handleApiError(e);} }
