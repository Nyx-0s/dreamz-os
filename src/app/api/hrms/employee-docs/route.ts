import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ employeeId: z.string().min(1), type: z.string().min(1), title: z.string().min(1), fileName: z.string().optional(), storageKey: z.string().optional() });
export async function GET(){ try{ await requirePermission('hrms.*'); const docs=await prisma.employeeDocument.findMany({orderBy:{createdAt:'desc'}, include:{employee:true}, take:200}); return ok({documents:docs}); }catch(e){return handleApiError(e);} }
export async function POST(req:NextRequest){ try{ const user=await requirePermission('hrms.*'); const body=await req.json(); const parsed=schema.safeParse(body); if(!parsed.success) return bad('Validation failed',400,parsed.error.flatten()); const doc=await prisma.employeeDocument.create({data:{...parsed.data, sensitivity:'SENSITIVE'}}); await auditLog({actorId:user.id,action:'CREATE',entityType:'EmployeeDocument',entityId:doc.id,summary:`Added employee document ${doc.title}`,after:doc}); return ok({document:doc},201);}catch(e){return handleApiError(e);} }
