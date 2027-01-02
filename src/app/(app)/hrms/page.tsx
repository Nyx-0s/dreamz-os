'use client';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { BulkAttendanceGrid } from '@/components/bulk-attendance';
import { TeamAttendanceNow } from '@/components/team-attendance-now';
import { formatMinutes, formatOfficeMinute, formatOfficeTime, shiftRules } from '@/lib/attendance-policy';

const HR_ADMIN = ['Super Admin', 'MD', 'CEO', 'HR Manager'];
const FINANCE_APPROVERS = ['Super Admin', 'MD', 'CEO'];
const STATUS_TONE: Record<string, string> = {
  PRESENT: 'badge-success', APPROVED: 'badge-success', PAID: 'badge-success', ACTIVE: 'badge-success',
  LATE: 'badge-warn', HALF_DAY: 'badge-warn', PENDING: 'badge-warn', DRAFT: 'badge-warn',
  ABSENT: 'badge-danger', REJECTED: 'badge-danger', CANCELLED: 'badge-danger',
  LEAVE: 'badge-info', PROCESSED: 'badge-info',
};

function Badge({ value }: { value: string }) {
  return <span className={`badge ${STATUS_TONE[String(value || '').toUpperCase()] || 'badge-muted'}`}>{value}</span>;
}

export default function HrmsPage() {
  const { data: session } = useSession();
  const roles: string[] = ((session?.user as any)?.roles || []) as string[];
  const permissions: string[] = ((session?.user as any)?.permissions || []) as string[];
  const canAdminHr = roles.some((r) => HR_ADMIN.includes(r));
  const canEditEmployees = canAdminHr || roles.includes('Operations Manager');
  const canMarkAttendance = canAdminHr || roles.includes('Team Leader');
  const canApprovePayroll = roles.some((r) => FINANCE_APPROVERS.includes(r));
  const canApproveLeave = canAdminHr || roles.includes('Operations Manager') || roles.includes('Team Leader');
  const canUseHrms = canAdminHr || roles.some((r) => ['Operations Manager', 'Team Leader'].includes(r)) || permissions.includes('hrms.*') || permissions.includes('*');

  const [employees, setEmployees] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [leaves, setLeaves] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [empForm, setEmpForm] = useState({ firstName: '', lastName: '', email: '', department: '', designation: '', phone: '', managerId: '', shiftStart: '' });
  const [attForm, setAttForm] = useState({ employeeId: '', date: new Date().toISOString().slice(0, 10), status: 'PRESENT', remarks: '' });
  const [leaveForm, setLeaveForm] = useState({ employeeId: '', type: 'PAID', startDate: '', endDate: '', reason: '' });
  const [runForm, setRunForm] = useState({ periodStart: '', periodEnd: '', notes: '' });
  const [itemForm, setItemForm] = useState({ payrollRunId: '', employeeId: '', grossAmount: '', deductions: '0', netAmount: '' });
  const [payForm, setPayForm] = useState({ payrollItemId: '', amount: '', mode: 'BANK', reference: '', notes: '' });
  const [calcForm, setCalcForm] = useState({ basicSalary: '', earningName: 'Allowance', earningAmount: '', deductionName: 'Deduction', deductionAmount: '' });
  const [calcPreview, setCalcPreview] = useState<any>(null);
  const [policies, setPolicies] = useState<any[]>([]); const [payslips, setPayslips] = useState<any[]>([]); const [empDocs, setEmpDocs] = useState<any[]>([]);
  const [policyForm, setPolicyForm] = useState({ title: '', content: '', version: '1.0' });
  const [docForm, setDocForm] = useState({ employeeId: '', type: 'NDA', title: '', fileName: '' });
  const [docFile, setDocFile] = useState<File | null>(null);
  const [balanceEmployeeId, setBalanceEmployeeId] = useState('');
  const [balances, setBalances] = useState<any[]>([]);
  const [balanceYear, setBalanceYear] = useState(String(new Date().getFullYear()));
  const [leaveHistory, setLeaveHistory] = useState<any[]>([]);
  const [bulkDate, setBulkDate] = useState(new Date().toISOString().slice(0, 10));
  const [bulkExisting, setBulkExisting] = useState<Record<string, string>>({});
  const [bulkTick, setBulkTick] = useState(0);

  const load = useCallback(async () => {
    const safe = (r: Response) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))).catch(() => ({}));
    const [e, a, l, r, p, ps, ed] = await Promise.all([
      fetch('/api/hrms/employees').then(safe),
      fetch('/api/hrms/attendance').then(safe),
      fetch('/api/hrms/leaves').then(safe),
      fetch('/api/hrms/payroll-runs').then(safe),
      fetch('/api/hrms/policies').then(safe),
      fetch('/api/hrms/payslips').then(safe),
      fetch('/api/hrms/employee-docs').then(safe),
    ]);
    setEmployees(e.employees || []); setAttendance(a.records || []); setLeaves(l.leaves || []); setRuns(r.runs || []);
    setPolicies(p.policies || []); setPayslips(ps.payslips || []); setEmpDocs(ed.documents || []);
    setAttForm((f) => ({ ...f, employeeId: f.employeeId || e.employees?.[0]?.id || '' }));
    setLeaveForm((f) => ({ ...f, employeeId: f.employeeId || e.employees?.[0]?.id || '' }));
    setItemForm((f) => ({ ...f, employeeId: f.employeeId || e.employees?.[0]?.id || '', payrollRunId: f.payrollRunId || r.runs?.[0]?.id || '' }));
    setLoading(false);
  }, []);
  useEffect(() => { if (canUseHrms) load(); else setLoading(false); }, [canUseHrms, load]);
  useEffect(() => {
    if (!canMarkAttendance || !bulkDate) return;
    let cancelled = false;
    fetch('/api/hrms/attendance?date=' + encodeURIComponent(bulkDate)).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (cancelled || !d) return;
      const map: Record<string, string> = {};
      for (const rec of d.records || []) if (rec.employeeId) map[rec.employeeId] = rec.status;
      setBulkExisting(map);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [bulkDate, canMarkAttendance, bulkTick, loading]);

  async function post(url: string, body: any, okMsg: string) {
    setErr(''); setMsg('');
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || 'Failed'); return false; }
    setMsg(okMsg); await load(); return true;
  }
  async function patch(url: string, body: any, okMsg: string) {
    setErr(''); setMsg('');
    const res = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || 'Failed'); return false; }
    setMsg(okMsg); await load(); return true;
  }
  // Per-employee shift start: saved straight away. Empty = the standard 9:00 AM office shift.
  async function saveShift(emp: any, value: string) {
    const name = `${emp.firstName} ${emp.lastName || ''}`.trim();
    if (value) {
      const r = shiftRules(value);
      await patch(`/api/hrms/employees/${emp.id}`, { shiftStart: value }, `Shift timing saved for ${name} — starts ${formatOfficeMinute(r.shiftStartMin)}, arrive by ${formatOfficeMinute(r.arrivalUntilMin)}, full day ${formatMinutes(r.requiredSpanMin)} in office / ${formatMinutes(r.requiredNetMin)} net work.`);
    } else {
      await patch(`/api/hrms/employees/${emp.id}`, { shiftStart: null }, `Shift timing reset for ${name} — back to the standard 9:00 AM start (arrive by 9:45 AM, 8h in office / 7h net work).`);
    }
  }

  async function loadBalances(employeeId: string) {
    if (!employeeId) { setBalances([]); setLeaveHistory([]); return; }
    setErr('');
    const [b, h] = await Promise.all([
      fetch('/api/hrms/leaves/balances?employeeId=' + encodeURIComponent(employeeId) + '&year=' + encodeURIComponent(balanceYear)).then((r) => r.json()).catch(() => ({ balances: [] })),
      fetch('/api/hrms/leaves?employeeId=' + encodeURIComponent(employeeId)).then((r) => r.json()).catch(() => ({ leaves: [] })),
    ]);
    if (b.error) setErr(b.error); else setBalances(b.balances || []);
    setLeaveHistory(h.leaves || []);
  }

  if (!canUseHrms) {
    return (
      <div className="card p-6">
        <h1 className="text-xl font-bold">HRMS is restricted</h1>
        <p className="text-sm text-slate-500 mt-2">Your role does not include HRMS access. Your own attendance, leave and payslips are in <Link href="/my-workspace" className="underline">My Workspace</Link>.</p>
      </div>
    );
  }

  const allItems = runs.flatMap((r: any) => (r.items || []).map((i: any) => ({ ...i, runId: r.id })));

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">HRMS</h1><p className="text-sm text-slate-500">Employees, attendance, leave approvals, payroll and policies. You only see the employees your role covers.</p></div>
      {err && <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3" role="alert">{err}</div>}
      {msg && <div className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg p-3">{msg}</div>}

      <TeamAttendanceNow title="Team attendance right now" />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {canEditEmployees && (
          <div className="card p-5">
            <h2 className="font-semibold mb-3">Add employee</h2>
            <form className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4" onSubmit={async (e) => { e.preventDefault(); if (await post('/api/hrms/employees', { ...empForm, managerId: empForm.managerId || undefined, shiftStart: empForm.shiftStart || undefined }, 'Employee created')) setEmpForm({ firstName: '', lastName: '', email: '', department: '', designation: '', phone: '', managerId: '', shiftStart: '' }); }}>
              <input className="input" placeholder="First name" value={empForm.firstName} onChange={(e) => setEmpForm({ ...empForm, firstName: e.target.value })} required />
              <input className="input" placeholder="Last name" value={empForm.lastName} onChange={(e) => setEmpForm({ ...empForm, lastName: e.target.value })} />
              <input className="input" type="email" placeholder="Email" value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} />
              <input className="input" placeholder="Phone" value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} />
              <input className="input" placeholder="Department" value={empForm.department} onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })} />
              <input className="input" placeholder="Designation" value={empForm.designation} onChange={(e) => setEmpForm({ ...empForm, designation: e.target.value })} />
              <div>
                <label className="label">Shift start (optional)</label>
                <input className="input" type="time" value={empForm.shiftStart} onChange={(e) => setEmpForm({ ...empForm, shiftStart: e.target.value })} title="Leave empty for the standard 9:00 AM start" />
                <div className="text-[11px] text-slate-500 mt-1">Leave empty for 9:00 AM. The arrival cut-off is 45 minutes after the shift start.</div>
              </div>
              <select className="input sm:col-span-2" value={empForm.managerId} onChange={(e) => setEmpForm({ ...empForm, managerId: e.target.value })}><option value="">Reporting manager (optional)</option>{employees.map((m: any) => <option key={m.id} value={m.id}>{m.firstName} {m.lastName || ''} ({m.department || 'No dept'})</option>)}</select>
              <button className="btn-primary sm:col-span-2">Add employee</button>
            </form>
          </div>
        )}

        <div className="card p-5">
          <h2 className="font-semibold mb-3">Employees</h2>
          <p className="text-xs text-slate-500 mb-3">Shift start is optional per person — leave it empty for the standard 9:00 AM start. The arrival cut-off is 45 minutes after the shift start (11:30 start → arrive by 12:15) and the full day shortens so the shift still ends at office close (11:30 → 6h in office / 5h net work).</p>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Name</th><th>Dept</th><th>Designation</th><th>Shift start</th><th>Status</th></tr></thead><tbody>
            {employees.map((e: any) => {
              const r = e.shiftStart ? shiftRules(e.shiftStart) : null;
              return (
                <tr key={e.id}>
                  <td>{e.firstName} {e.lastName || ''}{e.employeeCode && <div className="text-xs text-slate-500">{e.employeeCode}</div>}</td>
                  <td>{e.department || '-'}</td>
                  <td>{e.designation || '-'}</td>
                  <td className="align-top">
                    {canEditEmployees ? (
                      <div className="space-y-1">
                        <input
                          className="input py-1 text-xs w-[112px]"
                          type="time"
                          aria-label={`Shift start for ${e.firstName} ${e.lastName || ''}`.trim()}
                          value={e.shiftStart || ''}
                          onChange={(ev) => saveShift(e, ev.target.value)}
                          title="Leave empty for the standard 9:00 AM start"
                        />
                        <div className="text-[11px] text-slate-500 whitespace-nowrap">
                          {r ? `Arrive by ${formatOfficeMinute(r.arrivalUntilMin)} · ${formatMinutes(r.requiredSpanMin)} in office` : 'Default 9:00 AM'}
                        </div>
                      </div>
                    ) : (
                      <div className="text-sm whitespace-nowrap">
                        {r ? `${formatOfficeMinute(r.shiftStartMin)} – 5:30 PM` : '9:00 AM (default)'}
                        {r && <div className="text-[11px] text-slate-500">Arrive by {formatOfficeMinute(r.arrivalUntilMin)}</div>}
                      </div>
                    )}
                  </td>
                  <td><Badge value={e.status} /></td>
                </tr>
              );
            })}
            {!loading && employees.length === 0 && <tr><td colSpan={5} className="py-6 text-slate-500">No employees in your scope.</td></tr>}
          </tbody></table></div>
        </div>
      </div>

      {canMarkAttendance && (
        <div className="card p-5">
          <h2 className="font-semibold mb-1">Bulk attendance <span className="text-xs font-normal text-slate-500">— pick a date, mark everyone in one go</span></h2>
          <p className="text-xs text-slate-500 mb-4">Everyone in your scope is listed for the chosen date; people already marked that day show their saved status. Your own attendance is not marked here (use self check-in).</p>
          <BulkAttendanceGrid
            rows={employees.map((e: any) => ({ id: e.id, name: `${e.firstName} ${e.lastName || ''}`.trim(), meta: [e.department, e.designation].filter(Boolean).join(' · ') }))}
            date={bulkDate}
            onDateChange={setBulkDate}
            existing={bulkExisting}
            saveUrl="/api/hrms/attendance/bulk"
            buildBody={(date, marks) => ({ date, rows: marks.map((m) => ({ employeeId: m.id, status: m.status })) })}
            onSaved={(m) => { setMsg(m); setErr(''); setBulkTick((t) => t + 1); load(); }}
            emptyText="No employees in your scope yet."
          />
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Attendance</h2>
          {canMarkAttendance ? (
            <form className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4" onSubmit={async (e) => { e.preventDefault(); await post('/api/hrms/attendance', attForm, 'Attendance marked'); }}>
              <select className="input sm:col-span-2" value={attForm.employeeId} onChange={(e) => setAttForm({ ...attForm, employeeId: e.target.value })} required><option value="">Select employee</option>{employees.map((e: any) => <option key={e.id} value={e.id}>{e.firstName} {e.lastName || ''}</option>)}</select>
              <input className="input" type="date" value={attForm.date} onChange={(e) => setAttForm({ ...attForm, date: e.target.value })} required />
              <select className="input" value={attForm.status} onChange={(e) => setAttForm({ ...attForm, status: e.target.value })}>{['PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'LEAVE'].map((s) => <option key={s}>{s}</option>)}</select>
              <input className="input sm:col-span-2" placeholder="Remarks" value={attForm.remarks} onChange={(e) => setAttForm({ ...attForm, remarks: e.target.value })} />
              <button className="btn-primary sm:col-span-2">Mark attendance</button>
            </form>
          ) : <p className="text-xs text-slate-500 mb-3">Marking attendance for others is limited to HR and Team Leaders.</p>}
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Date</th><th>Employee</th><th>Status</th><th>In · Out · Net work</th>{canMarkAttendance && <th>Correction</th>}</tr></thead><tbody>
            {attendance.slice(0, 10).map((a: any) => <tr key={a.id}><td className="whitespace-nowrap">{new Date(a.date).toLocaleDateString('en-IN')}</td><td>{a.employee?.firstName} {a.employee?.lastName || ''}</td><td><Badge value={a.status} />{a.remarks ? <div className="text-xs text-slate-500">{a.remarks}</div> : null}</td><td className="text-xs whitespace-nowrap">{a.checkInAt ? <>{formatOfficeTime(a.checkInAt)} – {a.checkOutAt ? formatOfficeTime(a.checkOutAt) : <span className="text-amber-700">working</span>}{a.workedMinutes != null ? <div className="text-slate-500">net {formatMinutes(a.workedMinutes)} · lunch {a.lunchMinutes ?? 0}m · break {a.breakMinutes ?? 0}m</div> : null}</> : <span className="text-slate-400">—</span>}</td>{canMarkAttendance && <td><div className="flex gap-1 flex-wrap">{['PRESENT', 'ABSENT', 'LATE', 'HALF_DAY'].map((st) => <button key={st} className="btn-secondary text-[10px] px-1.5 py-0.5" onClick={() => patch(`/api/hrms/attendance/${a.id}`, { status: st, remarks: 'Corrected in HRMS' }, 'Attendance corrected')}>{st}</button>)}</div></td>}</tr>)}
            {attendance.length === 0 && <tr><td colSpan={canMarkAttendance ? 5 : 4} className="py-6 text-slate-500">No attendance records.</td></tr>}
          </tbody></table></div>
        </div>

        <div className="card p-5">
          <h2 className="font-semibold mb-3">Leave requests &amp; approval</h2>
          <form className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4" onSubmit={async (e) => { e.preventDefault(); if (await post('/api/hrms/leaves', leaveForm, 'Leave requested')) setLeaveForm((f) => ({ ...f, reason: '', startDate: '', endDate: '' })); }}>
            <select className="input sm:col-span-2" value={leaveForm.employeeId} onChange={(e) => setLeaveForm({ ...leaveForm, employeeId: e.target.value })} required><option value="">Select employee</option>{employees.map((e: any) => <option key={e.id} value={e.id}>{e.firstName} {e.lastName || ''}</option>)}</select>
            <select className="input" value={leaveForm.type} onChange={(e) => setLeaveForm({ ...leaveForm, type: e.target.value })} aria-label="Leave type"><option value="PAID">Paid leave</option></select>
            <input className="input" placeholder="Reason" value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} />
            <input className="input" type="date" value={leaveForm.startDate} onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })} required />
            <input className="input" type="date" value={leaveForm.endDate} onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })} required />
            <button className="btn-primary sm:col-span-2">Submit leave request</button>
          </form>
          <div className="space-y-2">
            {leaves.map((l: any) => (
              <div key={l.id} className="border border-[#e3e5dc] rounded-xl p-3 text-sm flex items-start justify-between gap-3 flex-wrap">
                <div><div className="font-medium">{l.employee?.firstName} {l.employee?.lastName || ''} — {l.type} <Badge value={l.status} /></div><div className="text-xs text-slate-500">{new Date(l.startDate).toLocaleDateString('en-IN')} → {new Date(l.endDate).toLocaleDateString('en-IN')}{l.employee?.department ? ` · ${l.employee.department}` : ''}</div></div>
                {l.status === 'PENDING' && canApproveLeave && <div className="flex gap-2"><button className="btn-secondary text-xs" onClick={() => patch(`/api/hrms/leaves/${l.id}`, { status: 'APPROVED' }, 'Leave approved')}>Approve</button><button className="btn-secondary text-xs" onClick={() => patch(`/api/hrms/leaves/${l.id}`, { status: 'REJECTED' }, 'Leave rejected')}>Reject</button></div>}
              </div>
            ))}
            {leaves.length === 0 && <div className="text-sm text-slate-500 py-4">No leave requests.</div>}
          </div>
        </div>
      </div>

      {canEditEmployees && (
        <div className="card p-5">
          <h2 className="font-semibold mb-1">Payroll <span className="text-xs font-normal text-slate-500">— monthly payout window 10th–15th</span></h2>
          <p className="text-xs text-slate-500 mb-4">HR prepares runs and items. Approving/processing a run and recording salary payments need MD or CEO approval.</p>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div>
              <div className="text-sm font-medium mb-2">Create run</div>
              <form className="grid grid-cols-2 gap-2 mb-3" onSubmit={async (e) => { e.preventDefault(); if (await post('/api/hrms/payroll-runs', runForm, 'Payroll run created')) setRunForm({ periodStart: '', periodEnd: '', notes: '' }); }}>
                <input className="input" type="date" aria-label="Period start" value={runForm.periodStart} onChange={(e) => setRunForm({ ...runForm, periodStart: e.target.value })} required />
                <input className="input" type="date" aria-label="Period end" value={runForm.periodEnd} onChange={(e) => setRunForm({ ...runForm, periodEnd: e.target.value })} required />
                <input className="input col-span-2" placeholder="Notes" value={runForm.notes} onChange={(e) => setRunForm({ ...runForm, notes: e.target.value })} />
                <button className="btn-primary col-span-2">Create payroll run</button>
              </form>
            </div>
            <div>
              <div className="text-sm font-medium mb-2">Calculation preview <span className="text-xs text-slate-500">(no statutory deductions configured)</span></div>
              <div className="grid grid-cols-2 gap-2 mb-2">
                <input className="input" placeholder="Basic salary" type="number" value={calcForm.basicSalary} onChange={(e) => setCalcForm({ ...calcForm, basicSalary: e.target.value })} />
                <input className="input" placeholder="Allowance" type="number" value={calcForm.earningAmount} onChange={(e) => setCalcForm({ ...calcForm, earningAmount: e.target.value })} />
                <input className="input" placeholder="Deduction" type="number" value={calcForm.deductionAmount} onChange={(e) => setCalcForm({ ...calcForm, deductionAmount: e.target.value })} />
                <button type="button" className="btn-secondary" onClick={async () => { setErr(''); const components: any[] = []; if (Number(calcForm.earningAmount) > 0) components.push({ name: calcForm.earningName || 'Allowance', type: 'EARNING', amount: Number(calcForm.earningAmount) }); if (Number(calcForm.deductionAmount) > 0) components.push({ name: calcForm.deductionName || 'Deduction', type: 'DEDUCTION', amount: Number(calcForm.deductionAmount) }); const res = await fetch('/api/hrms/payroll-preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ basicSalary: Number(calcForm.basicSalary || 0), components }) }); const d = await res.json(); if (!res.ok) { setErr(d.error || 'Preview failed'); return; } setCalcPreview(d.preview); setItemForm((f) => ({ ...f, grossAmount: String(d.preview.grossAmount), deductions: String(d.preview.deductions), netAmount: String(d.preview.netAmount) })); }}>Preview</button>
              </div>
              {calcPreview && <div className="text-xs text-slate-600">Gross ₹{Number(calcPreview.grossAmount).toLocaleString('en-IN')} · Deductions ₹{Number(calcPreview.deductions).toLocaleString('en-IN')} · Net ₹{Number(calcPreview.netAmount).toLocaleString('en-IN')} <span className="text-slate-400">({calcPreview.statutoryNote})</span></div>}
            </div>
            <div>
              <div className="text-sm font-medium mb-2">Add payslip item</div>
              <form className="grid grid-cols-2 gap-2" onSubmit={async (e) => { e.preventDefault(); await post(`/api/hrms/payroll-runs/${itemForm.payrollRunId}/items`, { employeeId: itemForm.employeeId, grossAmount: Number(itemForm.grossAmount), deductions: Number(itemForm.deductions || 0), netAmount: Number(itemForm.netAmount) }, 'Payroll item added'); }}>
                <select className="input col-span-2" value={itemForm.payrollRunId} onChange={(e) => setItemForm({ ...itemForm, payrollRunId: e.target.value })} required><option value="">Select run</option>{runs.map((r: any) => <option key={r.id} value={r.id}>{new Date(r.periodStart).toLocaleDateString('en-IN')} → {new Date(r.periodEnd).toLocaleDateString('en-IN')}</option>)}</select>
                <select className="input col-span-2" value={itemForm.employeeId} onChange={(e) => setItemForm({ ...itemForm, employeeId: e.target.value })} required><option value="">Select employee</option>{employees.map((e: any) => <option key={e.id} value={e.id}>{e.firstName} {e.lastName || ''}</option>)}</select>
                <input className="input" placeholder="Gross" type="number" value={itemForm.grossAmount} onChange={(e) => setItemForm({ ...itemForm, grossAmount: e.target.value })} required />
                <input className="input" placeholder="Deductions" type="number" value={itemForm.deductions} onChange={(e) => setItemForm({ ...itemForm, deductions: e.target.value })} />
                <input className="input" placeholder="Net" type="number" value={itemForm.netAmount} onChange={(e) => setItemForm({ ...itemForm, netAmount: e.target.value })} required />
                <button className="btn-primary">Add item</button>
              </form>
            </div>
          </div>

          <div className="border-t border-[#eceee6] mt-4 pt-4">
            <div className="space-y-2">
              {runs.slice(0, 8).map((r: any) => (
                <div key={r.id} className="border border-[#e3e5dc] rounded-xl p-3 text-sm flex items-start justify-between gap-3 flex-wrap">
                  <div><div className="font-medium">{new Date(r.periodStart).toLocaleDateString('en-IN')} → {new Date(r.periodEnd).toLocaleDateString('en-IN')} <Badge value={r.status} /></div><div className="text-xs text-slate-500">{r.items?.length || 0} items</div></div>
                  <div className="flex gap-2 items-center">
                    {r.status === 'DRAFT' && (canApprovePayroll
                      ? <button className="btn-secondary text-xs" onClick={() => patch(`/api/hrms/payroll-runs/${r.id}`, { status: 'PROCESSED' }, 'Payroll run approved/processed')}>Approve / Process</button>
                      : <span className="text-[11px] text-slate-500">Awaiting MD/CEO approval</span>)}
                    {r.status === 'PROCESSED' && (canApprovePayroll
                      ? <button className="btn-secondary text-xs" onClick={() => patch(`/api/hrms/payroll-runs/${r.id}`, { status: 'PAID' }, 'Payroll run marked paid')}>Mark paid</button>
                      : <span className="text-[11px] text-slate-500">Awaiting MD/CEO to mark paid</span>)}
                  </div>
                </div>
              ))}
              {runs.length === 0 && <div className="text-sm text-slate-500 py-3">No payroll runs yet.</div>}
            </div>
          </div>

          {canApprovePayroll && (
            <form className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-4 border-t border-[#eceee6] pt-4" onSubmit={async (e) => { e.preventDefault(); await post('/api/hrms/payroll-payments', { payrollItemId: payForm.payrollItemId, amount: Number(payForm.amount), mode: payForm.mode, reference: payForm.reference, notes: payForm.notes }, 'Payroll payment recorded'); }}>
              <select className="input sm:col-span-3" value={payForm.payrollItemId} onChange={(e) => setPayForm({ ...payForm, payrollItemId: e.target.value })} required><option value="">Select payroll item to pay</option>{allItems.map((i: any) => <option key={i.id} value={i.id}>{i.employee?.firstName} {i.employee?.lastName || ''} — Net ₹{Number(i.netAmount).toLocaleString('en-IN')} ({i.status})</option>)}</select>
              <input className="input" placeholder="Amount" type="number" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} required />
              <select className="input" value={payForm.mode} onChange={(e) => setPayForm({ ...payForm, mode: e.target.value })}>{['CASH', 'BANK', 'ONLINE', 'CHEQUE', 'OTHER'].map((m) => <option key={m}>{m}</option>)}</select>
              <input className="input" placeholder="Reference / notes" value={payForm.reference} onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })} />
              <button className="btn-primary sm:col-span-3">Record payroll payment (approver)</button>
            </form>
          )}
        </div>
      )}

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Leave balances &amp; history</h2>
        <div className="flex flex-wrap gap-3 mb-4">
          <select className="input sm:max-w-xs" value={balanceEmployeeId} onChange={(e) => { setBalanceEmployeeId(e.target.value); loadBalances(e.target.value); }}>
            <option value="">Select employee</option>
            {employees.map((e: any) => <option key={e.id} value={e.id}>{e.firstName} {e.lastName || ''} ({e.department || 'No dept'})</option>)}
          </select>
          <input className="input w-28" value={balanceYear} onChange={(e) => setBalanceYear(e.target.value)} placeholder="Year" aria-label="Year" />
          <button className="btn-secondary" onClick={() => loadBalances(balanceEmployeeId)}>Refresh</button>
        </div>
        {balances.length > 0 && <div className="overflow-x-auto mb-4"><table className="table"><thead><tr><th>Type</th><th>Year</th><th>Allowance</th><th>Used</th><th>Remaining</th></tr></thead><tbody>
          {balances.map((b: any) => <tr key={b.leaveType}><td>{b.leaveType}</td><td>{b.year}</td><td>{b.allowance}</td><td>{b.usedDays}</td><td>{b.remaining ?? 'N/A'}</td></tr>)}
        </tbody></table></div>}
        {balanceEmployeeId && <div>
          <div className="text-sm font-medium mb-2">Leave history</div>
          <div className="space-y-2">{leaveHistory.map((l: any) => <div key={l.id} className="border border-[#e3e5dc] rounded-xl p-3 text-sm"><span className="font-medium">{l.type}</span> <Badge value={l.status} /> <span className="text-xs text-slate-500">{new Date(l.startDate).toLocaleDateString('en-IN')} → {new Date(l.endDate).toLocaleDateString('en-IN')}{l.decisionNote ? ' — ' + l.decisionNote : ''}</span></div>)}{leaveHistory.length === 0 && <div className="text-sm text-slate-500">No leave history.</div>}</div>
        </div>}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Policies &amp; employee documents</h2>
          {canEditEmployees && (
            <>
              <form className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4" onSubmit={async (e) => { e.preventDefault(); if (await post('/api/hrms/policies', policyForm, 'Policy created')) setPolicyForm({ title: '', content: '', version: '1.0' }); }}>
                <input className="input" placeholder="Policy title" value={policyForm.title} onChange={(e) => setPolicyForm({ ...policyForm, title: e.target.value })} required />
                <input className="input" placeholder="Version" value={policyForm.version} onChange={(e) => setPolicyForm({ ...policyForm, version: e.target.value })} />
                <input className="input sm:col-span-2" placeholder="Content / summary" value={policyForm.content} onChange={(e) => setPolicyForm({ ...policyForm, content: e.target.value })} required />
                <button className="btn-primary sm:col-span-2">Add policy</button>
              </form>
              <form className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 border-t border-[#eceee6] pt-4" onSubmit={async (e) => { e.preventDefault(); setErr(''); setMsg(''); if (docFile) { const fd = new FormData(); fd.append('employeeId', docForm.employeeId); fd.append('type', docForm.type); fd.append('title', docForm.title); fd.append('file', docFile); const res = await fetch('/api/hrms/employee-docs/upload', { method: 'POST', body: fd }); const d = await res.json().catch(() => ({})); if (!res.ok) { setErr(d.error || 'Upload failed'); return; } setMsg('Employee document uploaded'); setDocForm({ employeeId: '', type: 'NDA', title: '', fileName: '' }); setDocFile(null); await load(); } else { if (await post('/api/hrms/employee-docs', docForm, 'Employee document record added')) setDocForm({ employeeId: '', type: 'NDA', title: '', fileName: '' }); } }}>
                <select className="input sm:col-span-2" value={docForm.employeeId} onChange={(e) => setDocForm({ ...docForm, employeeId: e.target.value })} required><option value="">Select employee</option>{employees.map((e: any) => <option key={e.id} value={e.id}>{e.firstName} {e.lastName || ''}</option>)}</select>
                <select className="input" value={docForm.type} onChange={(e) => setDocForm({ ...docForm, type: e.target.value })}>{['NDA', 'OFFER_LETTER', 'POLICY_ACK', 'ID', 'CONTRACT', 'OTHER'].map((t) => <option key={t}>{t}</option>)}</select>
                <input className="input" placeholder="Title" value={docForm.title} onChange={(e) => setDocForm({ ...docForm, title: e.target.value })} required />
                <input className="input sm:col-span-2" type="file" onChange={(e) => setDocFile(e.target.files?.[0] || null)} />
                <button className="btn-primary sm:col-span-2">Upload employee document</button>
              </form>
            </>
          )}
          <div className="space-y-2">{policies.map((p: any) => <div key={p.id} className="border border-[#e3e5dc] rounded-xl p-2.5 text-sm flex items-start justify-between gap-2"><div><div className="font-medium">{p.title} <span className="text-xs text-slate-500">v{p.version || '1'}</span></div><div className="text-xs text-slate-500">{p._count?.acknowledgements || 0} acknowledgements</div></div><button className="btn-secondary text-xs" onClick={async () => { const employeeId = balanceEmployeeId || prompt('Employee ID (select in Leave balances first)') || ''; if (!employeeId) return; await post('/api/hrms/policies/' + p.id + '/ack', { employeeId }, 'Policy acknowledged'); }}>Acknowledge</button></div>)}{policies.length === 0 && <div className="text-sm text-slate-500">No policies yet.</div>}</div>
          <div className="mt-3 space-y-2">{empDocs.slice(0, 8).map((d: any) => <div key={d.id} className="border border-[#e3e5dc] rounded-xl p-2.5 text-sm flex items-start justify-between gap-2"><div><span className="font-medium">{d.type}</span>: {d.title} <span className="text-slate-500">— {d.employee?.firstName || ''} {d.employee?.lastName || ''}</span>{d.fileName ? <span className="text-xs text-slate-400"> ({d.fileName})</span> : null}</div>{d.storageKey && <a className="text-xs text-brand-700 hover:underline" href={'/api/hrms/employee-docs/' + d.id + '/download'} target="_blank" rel="noreferrer">Download</a>}</div>)}{empDocs.length === 0 && <div className="text-sm text-slate-500 py-2">No employee documents.</div>}</div>
        </div>
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Payslips</h2>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Payslip</th><th>Employee</th><th>Period</th><th className="text-right">Net</th><th>Status</th><th>Action</th></tr></thead><tbody>
            {payslips.map((p: any) => <tr key={p.id}><td className="whitespace-nowrap">{p.payslipNo}</td><td>{p.employee?.firstName} {p.employee?.lastName || ''}</td><td className="whitespace-nowrap">{new Date(p.periodStart).toLocaleDateString('en-IN')} → {new Date(p.periodEnd).toLocaleDateString('en-IN')}</td><td className="text-right whitespace-nowrap">₹{Number(p.netAmount).toLocaleString('en-IN')}</td><td><Badge value={p.status} /></td><td><a className="text-xs text-brand-700 hover:underline" href={'/api/hrms/payslips/' + p.id + '/download'} target="_blank" rel="noreferrer">Download</a></td></tr>)}
            {payslips.length === 0 && <tr><td colSpan={6} className="py-6 text-slate-500">No payslips yet.</td></tr>}
          </tbody></table></div>
        </div>
      </div>
    </div>
  );
}
