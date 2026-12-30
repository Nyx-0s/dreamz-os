import { loadEnvFile } from '../scripts/lib/env';
import { employeeEmailFromName } from '../src/lib/employee-email';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

// `tsx prisma/seed.ts` does not read .env on its own (the Prisma CLI does); load it the same
// way the other scripts do, without overriding variables that are already set.
loadEnvFile();

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Dreamz OS synthetic data...');

  const permissions = [
    'crm.*','pipelines.*','immigration.*','academy.*','mbbs.*','education.*','infra.*','foundation.*',
    'hrms.*','finance.*','documents.*','reports.*','settings.*','admin.*','calls.*','calls.read','calls.manage','legal.*'
  ];
  for (const key of permissions) {
    await prisma.permission.upsert({ where: { key }, update: {}, create: { key, description: key } });
  }
  const allPerms = await prisma.permission.findMany();

  const roleDefs = [
    { name: 'Super Admin', perms: allPerms.map(p => p.key) },
    { name: 'MD', perms: ['reports.*','crm.*','pipelines.*','immigration.*','academy.*','mbbs.*','education.*','infra.*','foundation.*','finance.*','hrms.*','calls.*'] },
    { name: 'Counsellor', perms: ['crm.*','pipelines.*','immigration.*','academy.*','mbbs.*','education.*','documents.*'] },
    { name: 'HR Manager', perms: ['hrms.*','documents.*','reports.*','calls.*'] },
    { name: 'Finance', perms: ['finance.*','reports.*','crm.*'] },
    { name: 'Faculty', perms: ['academy.*','documents.*'] },
    { name: 'Front Desk', perms: ['crm.*','documents.*'] },
    { name: 'Trainer', perms: ['crm.*','academy.*','documents.*','legal.*','reports.*'] },
    { name: 'Reception', perms: ['crm.*','academy.*','documents.*','legal.*','reports.*','immigration.*'] },
  ];

  const roles: Record<string, string> = {};
  for (const r of roleDefs) {
    const role = await prisma.role.upsert({ where: { name: r.name }, update: {}, create: { name: r.name, isSystem: true } });
    roles[r.name] = role.id;
    for (const key of r.perms) {
      const p = allPerms.find(x => x.key === key);
      if (p) await prisma.rolePermission.upsert({ where: { roleId_permissionId: { roleId: role.id, permissionId: p.id } }, update: {}, create: { roleId: role.id, permissionId: p.id } });
    }
  }

  const pwd = await bcrypt.hash('Password@123', 10);
  // Employee email policy: each login is the person's own name — firstname.lastname@dreams.local.
  const users = [
    { email: employeeEmailFromName('System Admin'), name: 'System Admin', role: 'Super Admin' },
    { email: employeeEmailFromName('Rakesh Sharma'), name: 'Rakesh Sharma', role: 'MD' },
    { email: employeeEmailFromName('Priya Sharma'), name: 'Priya Sharma', role: 'Counsellor' },
    { email: employeeEmailFromName('Neha Gupta'), name: 'Neha Gupta', role: 'HR Manager' },
    { email: employeeEmailFromName('Sanjay Bansal'), name: 'Sanjay Bansal', role: 'Finance' },
  ];
  for (const u of users) {
    const user = await prisma.user.upsert({ where: { email: u.email }, update: { name: u.name, passwordHash: pwd, status: 'ACTIVE' }, create: { email: u.email, name: u.name, passwordHash: pwd, status: 'ACTIVE' } });
    await prisma.userRole.upsert({ where: { userId_roleId: { userId: user.id, roleId: roles[u.role] } }, update: {}, create: { userId: user.id, roleId: roles[u.role] } });
  }

  const org = await prisma.organizationUnit.upsert({ where: { id: 'org-main' }, update: {}, create: { id: 'org-main', name: 'Dreamz Power Rohtak', type: 'BRANCH' } });

  const sources = ['Website','Walk-in','WhatsApp','Referral','Instagram','Google Sheets Import'];
  for (const name of sources) await prisma.leadSource.upsert({ where: { name }, update: {}, create: { name } });
  const webSource = await prisma.leadSource.findUnique({ where: { name: 'Website' } });

  const pipelines = [
    { name: 'Immigration Pipeline', vertical: 'IMMIGRATION', stages: ['New Inquiry','Counselling','Eligibility','Docs Collection','Application Submitted','Decision','Closed Won','Closed Lost'] },
    { name: 'Language Academy Pipeline', vertical: 'ACADEMY', stages: ['Inquiry','Assessment','Enrolled','Active Batch','Completed','Dropped'] },
    { name: 'MBBS Abroad Pipeline', vertical: 'MBBS', stages: ['Inquiry','Profile Evaluation','Shortlist','Application','Offer Letter','Visa Processing','Enrolled','Closed Lost'] },
    { name: 'Education Pipeline', vertical: 'EDUCATION', stages: ['Inquiry','Counselling','Application','Offer/Admission','Enrolled','Closed Lost'] },
    { name: 'Infra Solutions Pipeline', vertical: 'INFRA', stages: ['Inquiry','Requirement','Proposal','Negotiation','In Progress','Closed Won','Closed Lost'] },
    { name: 'Foundation Pipeline', vertical: 'FOUNDATION', stages: ['Identified','Verified','Active Support','Closed'] },
  ];
  for (const p of pipelines) {
    const pipe = await prisma.pipeline.upsert({ where: { name_vertical: { name: p.name, vertical: p.vertical } }, update: {}, create: { name: p.name, vertical: p.vertical, description: `${p.vertical} configurable pipeline` } });
    for (let i = 0; i < p.stages.length; i++) {
      const name = p.stages[i];
      await prisma.pipelineStage.upsert({ where: { pipelineId_order: { pipelineId: pipe.id, order: i + 1 } }, update: { name }, create: { pipelineId: pipe.id, name, order: i + 1, isTerminal: i >= p.stages.length - 2, isWon: name.toLowerCase().includes('won') || name.toLowerCase().includes('enrolled') || name.toLowerCase().includes('completed'), isLost: name.toLowerCase().includes('lost') || name.toLowerCase().includes('dropped') } });
    }
  }

  const admin = await prisma.user.findUnique({ where: { email: employeeEmailFromName('System Admin') } });
  const counsellor = await prisma.user.findUnique({ where: { email: employeeEmailFromName('Priya Sharma') } });

  const person = await prisma.person.upsert({ where: { id: 'person-demo-1' }, update: {}, create: { id: 'person-demo-1', firstName: 'Aman', lastName: 'Sharma', email: 'aman.student@example.com', phone: '9999900001', city: 'Rohtak', state: 'Haryana', country: 'India' } });
  const person2 = await prisma.person.upsert({ where: { id: 'person-demo-2' }, update: {}, create: { id: 'person-demo-2', firstName: 'Neha', lastName: 'Verma', email: 'neha.student@example.com', phone: '9999900002', city: 'Rohtak', state: 'Haryana', country: 'India' } });

  const lead = await prisma.lead.upsert({ where: { id: 'lead-demo-1' }, update: {}, create: { id: 'lead-demo-1', personId: person.id, sourceId: webSource?.id, ownerId: counsellor?.id, orgUnitId: org.id, vertical: 'IMMIGRATION', status: 'QUALIFIED', score: 78, interestedService: 'Canada Study Visa', notes: 'Synthetic demo lead' } });
  await prisma.lead.upsert({ where: { id: 'lead-demo-2' }, update: {}, create: { id: 'lead-demo-2', personId: person2.id, sourceId: webSource?.id, ownerId: counsellor?.id, orgUnitId: org.id, vertical: 'ACADEMY', status: 'NEW', score: 60, interestedService: 'IELTS', notes: 'Synthetic demo lead' } });

  const immPipe = await prisma.pipeline.findFirst({ where: { vertical: 'IMMIGRATION' }, include: { stages: { orderBy: { order: 'asc' } } } });
  if (immPipe?.stages[1]) {
    const c = await prisma.caseRecord.upsert({ where: { id: 'case-demo-imm-1' }, update: {}, create: { id: 'case-demo-imm-1', pipelineId: immPipe.id, currentStageId: immPipe.stages[1].id, personId: person.id, leadId: lead.id, ownerId: counsellor?.id, orgUnitId: org.id, vertical: 'IMMIGRATION', title: 'Aman Sharma - Canada Study Visa', status: 'IN_PROGRESS' } });
    await prisma.immigrationCase.upsert({ where: { caseRecordId: c.id }, update: {}, create: { caseRecordId: c.id, country: 'Canada', visaCategory: 'Study Visa', eligibilityStatus: 'PENDING', applicationStatus: 'NOT_SUBMITTED' } });
    await prisma.caseStageHistory.create({ data: { caseId: c.id, toStageId: immPipe.stages[1].id, changedById: admin?.id, reason: 'Seeded demo case' } }).catch(() => {});
  }

  const course = await prisma.course.upsert({ where: { id: 'course-ielts' }, update: {}, create: { id: 'course-ielts', name: 'IELTS General', category: 'IELTS', description: 'IELTS preparation', durationWeeks: 8, feeAmount: 15000, isActive: true } });
  const emp = await prisma.employee.upsert({ where: { id: 'emp-teacher-1' }, update: {}, create: { id: 'emp-teacher-1', employeeCode: 'DZ-EMP-001', firstName: 'Rohit', lastName: 'Trainer', email: 'rohit.trainer@dreams.local', department: 'Language Academy', designation: 'IELTS Trainer', status: 'ACTIVE', joinDate: new Date('2025-01-10') } });
  const batch = await prisma.batch.upsert({ where: { id: 'batch-ielts-1' }, update: {}, create: { id: 'batch-ielts-1', courseId: course.id, name: 'IELTS Morning Batch A', teacherId: emp.id, startDate: new Date('2026-04-01'), capacity: 20, status: 'ACTIVE' } });
  await prisma.enrollment.upsert({ where: { personId_batchId: { personId: person2.id, batchId: batch.id } }, update: {}, create: { personId: person2.id, batchId: batch.id, status: 'ACTIVE', feeAmount: 15000 } });

  await prisma.employee.upsert({ where: { id: 'emp-hr-1' }, update: {}, create: { id: 'emp-hr-1', employeeCode: 'DZ-EMP-002', firstName: 'Neha', lastName: 'Gupta', email: 'neha.gupta@dreams.local', department: 'HR', designation: 'HR Manager', status: 'ACTIVE', joinDate: new Date('2024-06-01') } });

  await prisma.charge.upsert({ where: { id: 'charge-demo-1' }, update: {}, create: { id: 'charge-demo-1', description: 'IELTS Course Fee - Neha Verma', amount: 15000, currency: 'INR', status: 'PARTIAL' } });
  const pay = await prisma.payment.upsert({ where: { id: 'pay-demo-1' }, update: {}, create: { id: 'pay-demo-1', personId: person2.id, amount: 5000, currency: 'INR', mode: 'CASH', status: 'RECEIVED', reference: 'RCPT-001', notes: 'Synthetic payment' } });
  await prisma.paymentAllocation.upsert({ where: { id: 'alloc-demo-1' }, update: {}, create: { id: 'alloc-demo-1', paymentId: pay.id, chargeId: 'charge-demo-1', amount: 5000 } });

  console.log('Seed complete.');
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(async () => { await prisma.$disconnect(); });
