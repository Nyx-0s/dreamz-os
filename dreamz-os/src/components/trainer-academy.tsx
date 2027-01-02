'use client';
import { useEffect, useState } from 'react';
import { BulkAttendanceGrid } from '@/components/bulk-attendance';

/**
 * Simplified Academy view for Trainers and Reception:
 * - Enter a student (name, phone, course, enrolment date; fee received for reception)
 * - Student attendance (bulk per batch, or one student at a time)
 * - Assessments / mock exams
 * No course/batch setup, no fee ledgers.
 */
export function TrainerAcademy({ canRecordFees = false }: { canRecordFees?: boolean }) {
  const today = new Date().toISOString().slice(0, 10);
  const [courses, setCourses] = useState<any[]>([]);
  const [enrollments, setEnrollments] = useState<any[]>([]);
  const [assessments, setAssessments] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [student, setStudent] = useState({ firstName: '', lastName: '', phone: '', email: '', courseId: '', enrolledAt: today, feeReceived: '' });
  const [att, setAtt] = useState({ enrollmentId: '', date: today, status: 'PRESENT', remarks: '' });
  const [exam, setExam] = useState({ enrollmentId: '', type: 'MOCK', subject: 'Overall', score: '', maxScore: '' });

  const [bulkBatchId, setBulkBatchId] = useState('');
  const [bulkDate, setBulkDate] = useState(today);
  const [bulkExisting, setBulkExisting] = useState<Record<string, string>>({});
  const [bulkTick, setBulkTick] = useState(0);

  async function load() {
    const [c, e, a, b] = await Promise.all([
      fetch('/api/academy/courses').then((r) => (r.ok ? r.json() : { courses: [] })),
      fetch('/api/academy/enrollments').then((r) => (r.ok ? r.json() : { enrollments: [] })),
      fetch('/api/academy/assessments').then((r) => (r.ok ? r.json() : { results: [] })),
      fetch('/api/academy/batches').then((r) => (r.ok ? r.json() : { batches: [] })),
    ]);
    setCourses(c.courses || []);
    setEnrollments(e.enrollments || []);
    setAssessments(a.results || []);
    setBatches(b.batches || []);
    setStudent((f) => ({ ...f, courseId: f.courseId || c.courses?.[0]?.id || '' }));
    setAtt((f) => ({ ...f, enrollmentId: f.enrollmentId || e.enrollments?.[0]?.id || '' }));
    setExam((f) => ({ ...f, enrollmentId: f.enrollmentId || e.enrollments?.[0]?.id || '' }));
    setBulkBatchId((id) => id || b.batches?.[0]?.id || '');
  }
  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!bulkBatchId || !bulkDate) { setBulkExisting({}); return; }
    let cancelled = false;
    fetch('/api/academy/attendance?batchId=' + encodeURIComponent(bulkBatchId) + '&date=' + encodeURIComponent(bulkDate))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d) return;
        const map: Record<string, string> = {};
        for (const rec of d.records || []) if (rec.enrollmentId) map[rec.enrollmentId] = rec.status;
        setBulkExisting(map);
      }).catch(() => {});
    return () => { cancelled = true; };
  }, [bulkBatchId, bulkDate, bulkTick, enrollments.length]);

  async function post(url: string, body: any, okMsg: string) {
    setErr(''); setMsg('');
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(data.error || 'Failed'); return false; }
    setMsg(okMsg);
    await load();
    return true;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Dreamz Language Academy</h1>
        <p className="text-sm text-slate-500">Enter a student, mark attendance and record mock exams.</p>
      </div>
      {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2">{err}</div>}
      {msg && <div className="text-sm text-green-700 bg-green-50 border border-green-100 rounded p-2">{msg}</div>}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-1">Create a student</h2>
          <p className="text-xs text-slate-500 mb-4">Enter the student, pick the course and the enrolment date.</p>
          <form className="grid grid-cols-2 gap-3" onSubmit={async (e) => {
            e.preventDefault();
            const okDone = await post('/api/academy/students', {
              firstName: student.firstName, lastName: student.lastName || undefined, phone: student.phone,
              email: student.email || undefined, courseId: student.courseId, enrolledAt: student.enrolledAt || undefined,
              feeReceived: canRecordFees && student.feeReceived !== '' ? Number(student.feeReceived) : undefined,
            }, 'Student entered');
            if (okDone) setStudent({ firstName: '', lastName: '', phone: '', email: '', courseId: student.courseId, enrolledAt: today, feeReceived: '' });
          }}>
            <input className="input" placeholder="First name *" value={student.firstName} onChange={(e) => setStudent({ ...student, firstName: e.target.value })} required />
            <input className="input" placeholder="Last name" value={student.lastName} onChange={(e) => setStudent({ ...student, lastName: e.target.value })} />
            <input className="input" placeholder="Phone *" value={student.phone} onChange={(e) => setStudent({ ...student, phone: e.target.value })} required />
            <input className="input" type="email" placeholder="Email" value={student.email} onChange={(e) => setStudent({ ...student, email: e.target.value })} />
            <select className="input col-span-2" value={student.courseId} onChange={(e) => setStudent({ ...student, courseId: e.target.value })} required>
              <option value="">Select course *</option>
              {courses.map((c: any) => <option key={c.id} value={c.id}>{c.name} ({c.category})</option>)}
            </select>
            <label className="block"><span className="block text-xs text-slate-500 mb-1">Enrolled on</span>
              <input className="input w-full" type="date" value={student.enrolledAt} onChange={(e) => setStudent({ ...student, enrolledAt: e.target.value })} required />
            </label>
            {canRecordFees && (
              <label className="block"><span className="block text-xs text-slate-500 mb-1">Fee received (INR)</span>
                <input className="input w-full" type="number" min="0" value={student.feeReceived} onChange={(e) => setStudent({ ...student, feeReceived: e.target.value })} />
              </label>
            )}
            <button className="btn-primary col-span-2" disabled={courses.length === 0}>{courses.length === 0 ? 'No courses yet — ask admin to add courses' : 'Create student'}</button>
          </form>
        </div>

        <div className="card p-5">
          <h2 className="font-semibold mb-3">Students ({enrollments.length})</h2>
          <div className="overflow-x-auto max-h-[420px] overflow-y-auto"><table className="table"><thead><tr><th>Student</th><th>Course</th><th>Enrolled</th>{canRecordFees && <th>Fee received</th>}</tr></thead><tbody>
            {enrollments.map((en: any) => (
              <tr key={en.id}>
                <td>{en.person?.firstName} {en.person?.lastName || ''}<div className="text-xs text-slate-500">{en.person?.phone}</div></td>
                <td>{en.batch?.course?.name || en.batch?.name}</td>
                <td>{en.enrolledAt ? new Date(en.enrolledAt).toLocaleDateString() : '-'}</td>
                {canRecordFees && <td>{en.feeAmount != null ? `₹${Number(en.feeAmount).toLocaleString('en-IN')}` : '—'}</td>}
              </tr>
            ))}
            {enrollments.length === 0 && <tr><td colSpan={4} className="py-4 text-slate-500">No students entered yet.</td></tr>}
          </tbody></table></div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-1">Student attendance <span className="text-xs font-normal text-slate-500">— whole batch, one save</span></h2>
          <p className="text-xs text-slate-500 mb-4">Pick a batch and date; tap Present / Absent / Late for each student and save once.</p>
          <label className="block mb-3">
            <div className="text-xs text-slate-500 mb-1">Batch</div>
            <select className="input w-full" value={bulkBatchId} onChange={(e) => setBulkBatchId(e.target.value)}>
              {batches.length === 0 && <option value="">No batches yet</option>}
              {batches.map((b: any) => <option key={b.id} value={b.id}>{b.name}{b.course?.name ? ` — ${b.course.name}` : ''}</option>)}
            </select>
          </label>
          <BulkAttendanceGrid
            rows={enrollments.filter((en: any) => en.batchId === bulkBatchId).map((en: any) => ({ id: en.id, name: `${en.person?.firstName || ''} ${en.person?.lastName || ''}`.trim() || 'Student' }))}
            date={bulkDate}
            onDateChange={setBulkDate}
            existing={bulkExisting}
            saveUrl="/api/academy/attendance/bulk"
            buildBody={(date, marks) => ({ batchId: bulkBatchId, date, rows: marks.map((m) => ({ enrollmentId: m.id, status: m.status })) })}
            onSaved={(m) => { setMsg(m); setErr(''); setBulkTick((t) => t + 1); load(); }}
            emptyText={bulkBatchId ? 'No students are enrolled in this batch yet.' : 'Enter a student first.'}
          />
        </div>

        <div className="card p-5">
          <h2 className="font-semibold mb-3">Attendance for one student</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async (e) => { e.preventDefault(); await post('/api/academy/attendance', att, 'Attendance marked'); }}>
            <select className="input col-span-2" value={att.enrollmentId} onChange={(e) => setAtt({ ...att, enrollmentId: e.target.value })} required>
              <option value="">Select student</option>
              {enrollments.map((en: any) => <option key={en.id} value={en.id}>{en.person?.firstName} {en.person?.lastName || ''} — {en.batch?.course?.name || en.batch?.name}</option>)}
            </select>
            <input className="input" type="date" value={att.date} onChange={(e) => setAtt({ ...att, date: e.target.value })} required />
            <select className="input" value={att.status} onChange={(e) => setAtt({ ...att, status: e.target.value })}>{['PRESENT','ABSENT','LATE','HALF_DAY','LEAVE'].map((s) => <option key={s}>{s}</option>)}</select>
            <input className="input col-span-2" placeholder="Remarks" value={att.remarks} onChange={(e) => setAtt({ ...att, remarks: e.target.value })} />
            <button className="btn-primary col-span-2">Mark attendance</button>
          </form>
        </div>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Assessments / mock exams</h2>
        <form className="grid grid-cols-2 md:grid-cols-6 gap-3 mb-4" onSubmit={async (e) => {
          e.preventDefault();
          await post('/api/academy/assessments', { ...exam, score: exam.score ? Number(exam.score) : undefined, maxScore: exam.maxScore ? Number(exam.maxScore) : undefined }, 'Assessment saved');
        }}>
          <select className="input md:col-span-2" value={exam.enrollmentId} onChange={(e) => setExam({ ...exam, enrollmentId: e.target.value })} required>
            <option value="">Select student</option>
            {enrollments.map((en: any) => <option key={en.id} value={en.id}>{en.person?.firstName} {en.person?.lastName || ''} — {en.batch?.course?.name || en.batch?.name}</option>)}
          </select>
          <select className="input" value={exam.type} onChange={(e) => setExam({ ...exam, type: e.target.value })}>{['MOCK','QUIZ','FINAL'].map((t) => <option key={t}>{t}</option>)}</select>
          <input className="input" placeholder="Subject" value={exam.subject} onChange={(e) => setExam({ ...exam, subject: e.target.value })} />
          <input className="input" placeholder="Score" type="number" value={exam.score} onChange={(e) => setExam({ ...exam, score: e.target.value })} />
          <input className="input" placeholder="Max score" type="number" value={exam.maxScore} onChange={(e) => setExam({ ...exam, maxScore: e.target.value })} />
          <button className="btn-primary md:col-span-6">Save assessment</button>
        </form>
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Date</th><th>Student</th><th>Type</th><th>Subject</th><th>Score</th></tr></thead><tbody>
          {assessments.slice(0, 15).map((a: any) => <tr key={a.id}><td>{new Date(a.assessedAt).toLocaleDateString()}</td><td>{a.enrollment?.person?.firstName} {a.enrollment?.person?.lastName || ''}</td><td>{a.type}</td><td>{a.subject || '-'}</td><td>{a.score ?? '-'} / {a.maxScore ?? '-'}</td></tr>)}
          {assessments.length === 0 && <tr><td colSpan={5} className="py-4 text-slate-500">No assessments yet.</td></tr>}
        </tbody></table></div>
      </div>
    </div>
  );
}
