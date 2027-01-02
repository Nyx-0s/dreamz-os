'use client';
import { useEffect, useState } from 'react';
import { VerticalCases } from '@/components/vertical-cases';
import { BulkAttendanceGrid } from '@/components/bulk-attendance';
import { TrainerAcademy } from '@/components/trainer-academy';

// Roles that manage the full academy (courses, batches, fee structures, finance).
const FULL_ACADEMY_ROLES = ['Super Admin', 'MD', 'CEO', 'Team Leader', 'Ops Manager', 'HR Manager', 'Finance Manager'];

export default function AcademyPage() {
  const [roles, setRoles] = useState<string[] | null>(null);
  const [courses, setCourses] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [enrollments, setEnrollments] = useState<any[]>([]);
  const [people, setPeople] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [assessments, setAssessments] = useState<any[]>([]);
  const [charges, setCharges] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [courseForm, setCourseForm] = useState({ name:'', category:'IELTS', description:'', durationWeeks:'8', feeAmount:'15000' });
  const [batchForm, setBatchForm] = useState({ courseId:'', name:'', teacherId:'', startDate:'', capacity:'20', scheduleNotes:'' });
  const [enrollForm, setEnrollForm] = useState({ personId:'', batchId:'', feeAmount:'' });
  const [attForm, setAttForm] = useState({ enrollmentId:'', date:new Date().toISOString().slice(0,10), status:'PRESENT', remarks:'' });
  const [assessForm, setAssessForm] = useState({ enrollmentId:'', type:'MOCK', subject:'Overall', score:'', maxScore:'9' });
  const [chargeForm, setChargeForm] = useState({ enrollmentId:'', description:'', amount:'', dueDate:'' });
  const [bulkBatchId, setBulkBatchId] = useState('');
  const [bulkDate, setBulkDate] = useState(new Date().toISOString().slice(0, 10));
  const [bulkExisting, setBulkExisting] = useState<Record<string, string>>({});
  const [bulkTick, setBulkTick] = useState(0);

  async function load() {
    const [c,b,e,p,emp,a,as,ch] = await Promise.all([
      fetch('/api/academy/courses').then(r=>r.json()),
      fetch('/api/academy/batches').then(r=>r.json()),
      fetch('/api/academy/enrollments').then(r=>r.json()),
      fetch('/api/people').then(r=>r.json()),
      fetch('/api/hrms/employees').then(r=>r.json()).catch(()=>({employees:[]})),
      fetch('/api/academy/attendance').then(r=>r.json()),
      fetch('/api/academy/assessments').then(r=>r.json()),
      fetch('/api/finance/charges').then(r=>r.json()).catch(()=>({charges:[]})),
    ]);
    setCourses(c.courses||[]); setBatches(b.batches||[]); setEnrollments(e.enrollments||[]); setPeople(p.people||[]); setEmployees(emp.employees||[]); setAttendance(a.records||[]); setAssessments(as.results||[]); setCharges(ch.charges||[]);
    setBatchForm(f=>({ ...f, courseId: f.courseId || c.courses?.[0]?.id || '' }));
    setEnrollForm(f=>({ ...f, personId: f.personId || p.people?.[0]?.id || '', batchId: f.batchId || b.batches?.[0]?.id || '' }));
    setAttForm(f=>({ ...f, enrollmentId: f.enrollmentId || e.enrollments?.[0]?.id || '' }));
    setAssessForm(f=>({ ...f, enrollmentId: f.enrollmentId || e.enrollments?.[0]?.id || '' }));
  }
  useEffect(() => {
    fetch('/api/auth/session').then((r) => (r.ok ? r.json() : null)).then((j) => setRoles(j?.user?.roles || [])).catch(() => setRoles([]));
  }, []);
  // Trainers and Reception get the simplified view: enter student, attendance, mock exams.
  const trainerOnly = !!roles && (roles.includes('Trainer') || roles.includes('Reception')) && !roles.some((r) => FULL_ACADEMY_ROLES.includes(r));
  useEffect(()=>{ if (roles && !trainerOnly) load(); }, [roles, trainerOnly]);
  useEffect(() => { setBulkBatchId((b) => b || batches[0]?.id || ''); }, [batches]);
  useEffect(() => {
    if (!bulkBatchId || !bulkDate) { setBulkExisting({}); return; }
    let cancelled = false;
    fetch('/api/academy/attendance?batchId=' + encodeURIComponent(bulkBatchId) + '&date=' + encodeURIComponent(bulkDate)).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (cancelled || !d) return;
      const map: Record<string, string> = {};
      for (const rec of d.records || []) if (rec.enrollmentId) map[rec.enrollmentId] = rec.status;
      setBulkExisting(map);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [bulkBatchId, bulkDate, bulkTick, enrollments.length]);

  async function post(url:string, body:any, okMsg:string) {
    setErr(''); setMsg('');
    const res = await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const data = await res.json();
    if(!res.ok){ setErr(data.error || 'Failed'); return false; }
    setMsg(okMsg); await load(); return true;
  }

  if (roles === null) return <div className="text-sm text-slate-500">Loading…</div>;
  if (trainerOnly) return <TrainerAcademy canRecordFees={!!roles?.includes('Reception')} />;

  return (
    <div className="space-y-8">
      <VerticalCases vertical="ACADEMY" title="Dreamz Language Academy" description="Manage IELTS, PTE, English, German, French, Spanish and Japanese cases plus operational batches, enrollment, attendance, assessments and fees." />

      {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2">{err}</div>}
      {msg && <div className="text-sm text-green-700 bg-green-50 border border-green-100 rounded p-2">{msg}</div>}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Courses & fee structures</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post('/api/academy/courses',{...courseForm, durationWeeks:Number(courseForm.durationWeeks), feeAmount:Number(courseForm.feeAmount)},'Course created')) setCourseForm({name:'',category:'IELTS',description:'',durationWeeks:'8',feeAmount:'15000'});}}>
            <input className="input" placeholder="Course name" value={courseForm.name} onChange={e=>setCourseForm({...courseForm,name:e.target.value})} required />
            <select className="input" value={courseForm.category} onChange={e=>setCourseForm({...courseForm,category:e.target.value})}>{['IELTS','PTE','ENGLISH','GERMAN','FRENCH','SPANISH','JAPANESE','OTHER'].map(x=><option key={x}>{x}</option>)}</select>
            <input className="input" placeholder="Duration (weeks)" type="number" value={courseForm.durationWeeks} onChange={e=>setCourseForm({...courseForm,durationWeeks:e.target.value})} />
            <input className="input" placeholder="Fee (INR)" type="number" value={courseForm.feeAmount} onChange={e=>setCourseForm({...courseForm,feeAmount:e.target.value})} />
            <input className="input col-span-2" placeholder="Description" value={courseForm.description} onChange={e=>setCourseForm({...courseForm,description:e.target.value})} />
            <button className="btn-primary col-span-2">Add course</button>
          </form>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Name</th><th>Category</th><th>Duration</th><th>Fee</th><th>Batches</th></tr></thead><tbody>
            {courses.map((c:any)=><tr key={c.id}><td>{c.name}</td><td>{c.category}</td><td>{c.durationWeeks||'-'} wks</td><td>₹{Number(c.feeAmount||0).toLocaleString('en-IN')}</td><td>{c._count?.batches||0}</td></tr>)}
            {courses.length===0 && <tr><td colSpan={5} className="py-4 text-slate-500">No courses yet.</td></tr>}
          </tbody></table></div>
        </div>

        <div className="card p-5">
          <h2 className="font-semibold mb-3">Batches & teacher assignment</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post('/api/academy/batches',{...batchForm, capacity:Number(batchForm.capacity||0)},'Batch created')) setBatchForm(f=>({...f,name:'',startDate:'',scheduleNotes:''}));}}>
            <select className="input" value={batchForm.courseId} onChange={e=>setBatchForm({...batchForm,courseId:e.target.value})} required><option value="">Select course</option>{courses.map((c:any)=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <input className="input" placeholder="Batch name" value={batchForm.name} onChange={e=>setBatchForm({...batchForm,name:e.target.value})} required />
            <select className="input" value={batchForm.teacherId} onChange={e=>setBatchForm({...batchForm,teacherId:e.target.value})}><option value="">Teacher (optional)</option>{employees.map((em:any)=><option key={em.id} value={em.id}>{em.firstName} {em.lastName||''}</option>)}</select>
            <input className="input" type="date" value={batchForm.startDate} onChange={e=>setBatchForm({...batchForm,startDate:e.target.value})} />
            <input className="input" placeholder="Capacity" type="number" value={batchForm.capacity} onChange={e=>setBatchForm({...batchForm,capacity:e.target.value})} />
            <input className="input" placeholder="Schedule notes" value={batchForm.scheduleNotes} onChange={e=>setBatchForm({...batchForm,scheduleNotes:e.target.value})} />
            <button className="btn-primary col-span-2">Add batch</button>
          </form>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Batch</th><th>Course</th><th>Teacher</th><th>Start</th><th>Enrolled</th></tr></thead><tbody>
            {batches.map((b:any)=><tr key={b.id}><td>{b.name}</td><td>{b.course?.name}</td><td>{b.teacher ? `${b.teacher.firstName} ${b.teacher.lastName||''}` : '-'}</td><td>{b.startDate?new Date(b.startDate).toLocaleDateString():'-'}</td><td>{b._count?.enrollments||0}</td></tr>)}
            {batches.length===0 && <tr><td colSpan={5} className="py-4 text-slate-500">No batches yet.</td></tr>}
          </tbody></table></div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Student enrollment</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); await post('/api/academy/enrollments',{...enrollForm, feeAmount: enrollForm.feeAmount?Number(enrollForm.feeAmount):undefined},'Student enrolled');}}>
            <select className="input" value={enrollForm.personId} onChange={e=>setEnrollForm({...enrollForm,personId:e.target.value})} required><option value="">Select student</option>{people.map((p:any)=><option key={p.id} value={p.id}>{p.firstName} {p.lastName||''}</option>)}</select>
            <select className="input" value={enrollForm.batchId} onChange={e=>setEnrollForm({...enrollForm,batchId:e.target.value})} required><option value="">Select batch</option>{batches.map((b:any)=><option key={b.id} value={b.id}>{b.name} ({b.course?.name})</option>)}</select>
            <input className="input col-span-2" placeholder="Fee amount (INR)" type="number" value={enrollForm.feeAmount} onChange={e=>setEnrollForm({...enrollForm,feeAmount:e.target.value})} />
            <button className="btn-primary col-span-2">Enroll student</button>
          </form>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Student</th><th>Batch</th><th>Status</th><th>Fee</th></tr></thead><tbody>
            {enrollments.map((en:any)=><tr key={en.id}><td>{en.person?.firstName} {en.person?.lastName||''}</td><td>{en.batch?.name}</td><td>{en.status}</td><td>₹{Number(en.feeAmount||0).toLocaleString('en-IN')}</td></tr>)}
            {enrollments.length===0 && <tr><td colSpan={4} className="py-4 text-slate-500">No enrollments yet.</td></tr>}
          </tbody></table></div>
        </div>

        <div className="card p-5">
          <h2 className="font-semibold mb-1">Bulk attendance <span className="text-xs font-normal text-slate-500">— whole batch, one save</span></h2>
          <p className="text-xs text-slate-500 mb-4">Pick a batch and date: every enrolled student is listed, tap Present / Absent / Late and save once. Saved picks for that day are pre-filled.</p>
          <label className="block mb-3">
            <div className="text-xs text-slate-500 mb-1">Batch</div>
            <select className="input w-full" value={bulkBatchId} onChange={e=>setBulkBatchId(e.target.value)}>
              {batches.length === 0 && <option value="">No batches yet</option>}
              {batches.map((b:any)=><option key={b.id} value={b.id}>{b.name}{b.course?.name ? ` — ${b.course.name}` : ''}</option>)}
            </select>
          </label>
          <BulkAttendanceGrid
            rows={enrollments.filter((en:any)=>en.batchId === bulkBatchId).map((en:any)=>({ id: en.id, name: `${en.person?.firstName || ''} ${en.person?.lastName || ''}`.trim() || 'Student', meta: en.status && en.status !== 'ACTIVE' ? en.status : undefined }))}
            date={bulkDate}
            onDateChange={setBulkDate}
            existing={bulkExisting}
            saveUrl="/api/academy/attendance/bulk"
            buildBody={(date, marks) => ({ batchId: bulkBatchId, date, rows: marks.map((m) => ({ enrollmentId: m.id, status: m.status })) })}
            onSaved={(m) => { setMsg(m); setErr(''); setBulkTick((t) => t + 1); load(); }}
            emptyText={bulkBatchId ? 'No students are enrolled in this batch yet.' : 'Create a batch and enrol students first.'}
          />
        </div>

        <div className="card p-5">
          <h2 className="font-semibold mb-3">Attendance</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); await post('/api/academy/attendance',attForm,'Attendance marked');}}>
            <select className="input col-span-2" value={attForm.enrollmentId} onChange={e=>setAttForm({...attForm,enrollmentId:e.target.value})} required><option value="">Select enrollment</option>{enrollments.map((en:any)=><option key={en.id} value={en.id}>{en.person?.firstName} {en.person?.lastName||''} — {en.batch?.name}</option>)}</select>
            <input className="input" type="date" value={attForm.date} onChange={e=>setAttForm({...attForm,date:e.target.value})} required />
            <select className="input" value={attForm.status} onChange={e=>setAttForm({...attForm,status:e.target.value})}>{['PRESENT','ABSENT','LATE','HALF_DAY','LEAVE'].map(s=><option key={s}>{s}</option>)}</select>
            <input className="input col-span-2" placeholder="Remarks" value={attForm.remarks} onChange={e=>setAttForm({...attForm,remarks:e.target.value})} />
            <button className="btn-primary col-span-2">Mark attendance</button>
          </form>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Date</th><th>Student</th><th>Batch</th><th>Status</th></tr></thead><tbody>
            {attendance.slice(0,10).map((a:any)=><tr key={a.id}><td>{new Date(a.date).toLocaleDateString()}</td><td>{a.enrollment?.person?.firstName} {a.enrollment?.person?.lastName||''}</td><td>{a.enrollment?.batch?.name}</td><td>{a.status}</td></tr>)}
            {attendance.length===0 && <tr><td colSpan={4} className="py-4 text-slate-500">No attendance records yet.</td></tr>}
          </tbody></table></div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Assessments / mock exams</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); await post('/api/academy/assessments',{...assessForm, score:assessForm.score?Number(assessForm.score):undefined, maxScore:assessForm.maxScore?Number(assessForm.maxScore):undefined},'Assessment saved');}}>
            <select className="input col-span-2" value={assessForm.enrollmentId} onChange={e=>setAssessForm({...assessForm,enrollmentId:e.target.value})} required><option value="">Select enrollment</option>{enrollments.map((en:any)=><option key={en.id} value={en.id}>{en.person?.firstName} {en.person?.lastName||''} — {en.batch?.name}</option>)}</select>
            <select className="input" value={assessForm.type} onChange={e=>setAssessForm({...assessForm,type:e.target.value})}>{['MOCK','QUIZ','FINAL'].map(t=><option key={t}>{t}</option>)}</select>
            <input className="input" placeholder="Subject" value={assessForm.subject} onChange={e=>setAssessForm({...assessForm,subject:e.target.value})} />
            <input className="input" placeholder="Score" type="number" value={assessForm.score} onChange={e=>setAssessForm({...assessForm,score:e.target.value})} />
            <input className="input" placeholder="Max score" type="number" value={assessForm.maxScore} onChange={e=>setAssessForm({...assessForm,maxScore:e.target.value})} />
            <button className="btn-primary col-span-2">Save assessment</button>
          </form>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Date</th><th>Student</th><th>Type</th><th>Score</th></tr></thead><tbody>
            {assessments.slice(0,10).map((a:any)=><tr key={a.id}><td>{new Date(a.assessedAt).toLocaleDateString()}</td><td>{a.enrollment?.person?.firstName} {a.enrollment?.person?.lastName||''}</td><td>{a.type}</td><td>{a.score ?? '-'} / {a.maxScore ?? '-'}</td></tr>)}
            {assessments.length===0 && <tr><td colSpan={4} className="py-4 text-slate-500">No assessments yet.</td></tr>}
          </tbody></table></div>
        </div>

        <div className="card p-5">
          <h2 className="font-semibold mb-3">Fee collection / outstanding balances</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); await post('/api/finance/charges',{...chargeForm, amount:Number(chargeForm.amount)},'Charge created'); setChargeForm(f=>({...f,description:'',amount:''}));}}>
            <select className="input col-span-2" value={chargeForm.enrollmentId} onChange={e=>setChargeForm({...chargeForm,enrollmentId:e.target.value})}><option value="">Link to enrollment (optional)</option>{enrollments.map((en:any)=><option key={en.id} value={en.id}>{en.person?.firstName} {en.person?.lastName||''} — {en.batch?.name}</option>)}</select>
            <input className="input col-span-2" placeholder="Description" value={chargeForm.description} onChange={e=>setChargeForm({...chargeForm,description:e.target.value})} required />
            <input className="input" placeholder="Amount" type="number" value={chargeForm.amount} onChange={e=>setChargeForm({...chargeForm,amount:e.target.value})} required />
            <input className="input" type="date" value={chargeForm.dueDate} onChange={e=>setChargeForm({...chargeForm,dueDate:e.target.value})} />
            <button className="btn-primary col-span-2">Create charge</button>
          </form>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Description</th><th>Amount</th><th>Status</th><th>Student</th></tr></thead><tbody>
            {charges.slice(0,10).map((c:any)=><tr key={c.id}><td>{c.description}</td><td>₹{Number(c.amount).toLocaleString('en-IN')}</td><td>{c.status}</td><td>{c.enrollment?.person?.firstName || '-'}</td></tr>)}
            {charges.length===0 && <tr><td colSpan={4} className="py-4 text-slate-500">No charges yet.</td></tr>}
          </tbody></table></div>
        </div>
      </div>
    </div>
  );
}
