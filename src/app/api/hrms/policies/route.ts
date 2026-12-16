import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ title: z.string().min(1), content: z.string().min(1), version: z.string().optional() });
export async function GET(){ try{ await requirePermission('hrms.*'); const policies=await prisma.policy.findMany({orderBy:{createdAt:'desc'}, include:{_count:{select:{acknowledgements:true}}}}); return ok({policies}); }catch(e){return handleApiError(e);} }
export async function POST(req:NextRequest){ try{ const user=await requirePermission('hrms.*'); if (!isManagerRole(user)) return bad('Only HR managers/admins can create policies', 403); const body=await req.json(); const parsed=schema.safeParse(body); if(!parsed.success) return bad('Validation failed',400,parsed.error.flatten()); const policy=await prisma.policy.create({data:parsed.data}); await auditLog({actorId:user.id,action:'CREATE',entityType:'Policy',entityId:policy.id,summary:`Created policy ${policy.title}`,after:{id:policy.id,title:policy.title}}); return ok({policy},201);}catch(e){return handleApiError(e);} }
