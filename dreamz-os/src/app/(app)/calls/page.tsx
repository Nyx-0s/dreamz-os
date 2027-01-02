'use client';
import { useEffect, useState } from 'react';

type Employee = { id:string; firstName:string; lastName?:string|null; employeeCode?:string|null; department?:string|null; designation?:string|null };
type Call = { id:string; employeeId:string; employee:Employee; direction:string; phoneNumber:string; contactName?:string|null; startedAt:string; endedAt?:string|null; durationSeconds:number; status:string; hasRecording:boolean; recordingFileName?:string|null; recordingSizeBytes?:number|null };
type Device = { id:string; employeeId:string; employee:Employee; label?:string|null; platform:string; deviceIdentifier?:string|null; tokenPrefix:string; isActive:boolean; lastSeenAt?:string|null; createdAt:string };

function fmtDur(sec:number){ sec = Math.max(0, Math.floor(sec||0)); const h=Math.floor(sec/3600); const m=Math.floor((sec%3600)/60); const s=sec%60; return h>0?`${h}h ${m}m ${s}s`: m>0?`${m}m ${s}s`:`${s}s`; }
function fmtDt(v?:string|null){ if(!v) return '-'; const d=new Date(v); return isNaN(d.getTime())? String(v) : d.toLocaleString(); }

export default function CallsPage() {
  const [stats, setStats] = useState<any>(null);
  const [calls, setCalls] = useState<Call[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [q, setQ] = useState('');
  const [direction, setDirection] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0,10));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [devEmp, setDevEmp] = useState('');
  const [devLabel, setDevLabel] = useState('');
  const [devId, setDevId] = useState('');
  const [issuedToken, setIssuedToken] = useState('');
  const [savingDevice, setSavingDevice] = useState(false);

  async function load() {
    setLoading(true); setError('');
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (direction) qs.set('direction', direction);
    if (employeeId) qs.set('employeeId', employeeId);
    if (date) { qs.set('from', date); qs.set('to', date); }
    const statsQs = new URLSearchParams();
    if (date) { statsQs.set('from', date); statsQs.set('to', date); }
    if (employeeId) statsQs.set('employeeId', employeeId);

    const [sRes, cRes, dRes, eRes] = await Promise.all([
      fetch('/api/calls/stats?' + statsQs.toString()),
      fetch('/api/calls?' + qs.toString()),
      fetch('/api/calls/devices'),
      fetch('/api/hrms/employees').catch(()=>null),
    ]);
    const sData = await sRes.json().catch(()=>({}));
    const cData = await cRes.json().catch(()=>({}));
    const dData = await dRes.json().catch(()=>({}));
    if (!sRes.ok) setError(sData.error || 'Failed to load call stats');
    else setStats(sData);
    if (!cRes.ok) setError(cData.error || 'Failed to load calls');
    else setCalls(cData.calls || []);
    if (dRes.ok) setDevices(dData.devices || []);
    if (eRes && eRes.ok) { const eData = await eRes.json().catch(()=>({})); setEmployees(eData.employees || []); }
    setLoading(false);
  }

  useEffect(()=>{ load(); }, []);
  useEffect(()=>{ const t=setTimeout(load, 300); return ()=>clearTimeout(t); }, [q,direction,employeeId,date]);

  async function registerDevice(e: React.FormEvent) {
    e.preventDefault(); setSavingDevice(true); setError(''); setNotice(''); setIssuedToken('');
    const res = await fetch('/api/calls/devices', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ employeeId: devEmp, label: devLabel || undefined, platform:'ANDROID', deviceIdentifier: devId || undefined }) });
    const data = await res.json().catch(()=>({}));
    setSavingDevice(false);
    if (!res.ok) { setError(data.error || 'Failed to register device'); return; }
    setIssuedToken(data.token || '');
    setNotice('Device registered. Copy the token now and paste it into the Dreamz Call Tracker APK on the employee phone. This token is shown only once.');
    setDevLabel(''); setDevId('');
    await load();
  }

  async function toggleDevice(id:string, isActive:boolean) {
    setError(''); setNotice('');
    const res = await fetch('/api/calls/devices/' + id, { method:'PATCH', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ isActive }) });
    const data = await res.json().catch(()=>({}));
    if (!res.ok) { setError(data.error || 'Failed to update device'); return; }
    setNotice(isActive ? 'Device reactivated.' : 'Device revoked.');
    await load();
  }

  const totalCalls = stats?.totals?.calls || 0;
  const totalDur = stats?.totals?.durationSeconds || 0;
  const totalMissed = stats?.totals?.missed || 0;
  const totalConnected = stats?.totals?.connected || 0;

  return (
    <div className="space-y-6">
      <div>
        <div className="passport-field-label">CALL TRACKING</div>
        <h2 className="text-2xl font-bold text-[#12203a]">Employee Call Logs</h2>
        <p className="text-sm text-[#5a6578] mt-1">Official-phone call activity synced by the Dreamz Call Tracker device. Shows employee, role, calls, duration, contact and recording (when uploaded).</p>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded text-sm">{error}</div>}
      {notice && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded text-sm">{notice}</div>}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="passport-card"><div className="passport-field-label">CALLS ({date || 'TODAY'})</div><div className="text-2xl font-bold text-[#12203a]">{totalCalls}</div></div>
        <div className="passport-card"><div className="passport-field-label">CONNECTED</div><div className="text-2xl font-bold text-[#1f6a4a]">{totalConnected}</div></div>
        <div className="passport-card"><div className="passport-field-label">MISSED</div><div className="text-2xl font-bold text-[#8b1e2d]">{totalMissed}</div></div>
        <div className="passport-card"><div className="passport-field-label">TOTAL TALK TIME</div><div className="text-2xl font-bold text-[#12203a]">{fmtDur(totalDur)}</div></div>
      </div>

      <div className="passport-card">
        <div className="flex flex-wrap gap-3 items-end">
          <label className="block"><div className="passport-field-label">DATE</div><input type="date" className="passport-input" value={date} onChange={e=>setDate(e.target.value)} /></label>
          <label className="block flex-1 min-w-[180px]"><div className="passport-field-label">SEARCH</div><input className="passport-input" placeholder="Phone, contact, employee..." value={q} onChange={e=>setQ(e.target.value)} /></label>
          <label className="block"><div className="passport-field-label">DIRECTION</div>
            <select className="passport-input" value={direction} onChange={e=>setDirection(e.target.value)}>
              <option value="">All</option><option value="OUTBOUND">Outbound</option><option value="INBOUND">Inbound</option><option value="MISSED">Missed</option><option value="REJECTED">Rejected</option>
            </select>
          </label>
          <label className="block"><div className="passport-field-label">EMPLOYEE</div>
            <select className="passport-input" value={employeeId} onChange={e=>setEmployeeId(e.target.value)}>
              <option value="">All employees</option>
              {(stats?.byEmployee||[]).map((r:any)=>(<option key={r.employee.id} value={r.employee.id}>{r.employee.firstName} {r.employee.lastName||''} ({r.employee.employeeCode||'no code'})</option>))}
              {employees.filter(emp=>!(stats?.byEmployee||[]).some((r:any)=>r.employee.id===emp.id)).map(emp=>(<option key={emp.id} value={emp.id}>{emp.firstName} {emp.lastName||''} ({emp.employeeCode||'no code'})</option>))}
            </select>
          </label>
          <button className="passport-btn-secondary" onClick={load}>Refresh</button>
        </div>
      </div>

      <div className="passport-card overflow-auto">
        <div className="passport-field-label mb-3">EMPLOYEE SUMMARY ({date || 'TODAY'})</div>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-[#6b7280] border-b"><th className="py-2 pr-3">Employee</th><th className="py-2 pr-3">Role / Dept</th><th className="py-2 pr-3">Calls</th><th className="py-2 pr-3">Connected</th><th className="py-2 pr-3">Missed</th><th className="py-2 pr-3">Unique numbers</th><th className="py-2 pr-3">Talk time</th></tr></thead>
          <tbody>
            {(stats?.byEmployee||[]).map((r:any)=> (
              <tr key={r.employee.id} className="border-b border-[#ece8df] align-top">
                <td className="py-2 pr-3 font-medium text-[#12203a]">{r.employee.firstName} {r.employee.lastName||''}<div className="text-xs text-[#6b7280]">{r.employee.employeeCode||''}</div></td>
                <td className="py-2 pr-3">{r.employee.designation || '-'}<div className="text-xs text-[#6b7280]">{r.employee.department||''}</div></td>
                <td className="py-2 pr-3">{r.calls}</td>
                <td className="py-2 pr-3">{r.connected}</td>
                <td className="py-2 pr-3">{r.missed}</td>
                <td className="py-2 pr-3">{r.uniqueNumbers}</td>
                <td className="py-2 pr-3 font-medium">{fmtDur(r.durationSeconds)}</td>
              </tr>
            ))}
            {!(stats?.byEmployee||[]).length && <tr><td className="py-4 text-[#6b7280]" colSpan={7}>{loading ? 'Loading...' : 'No calls found for this date/filter.'}</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="passport-card overflow-auto">
        <div className="passport-field-label mb-3">CALL LOGS</div>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-[#6b7280] border-b"><th className="py-2 pr-3">When</th><th className="py-2 pr-3">Employee</th><th className="py-2 pr-3">Direction</th><th className="py-2 pr-3">Number</th><th className="py-2 pr-3">Contact</th><th className="py-2 pr-3">Duration</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Recording</th></tr></thead>
          <tbody>
            {calls.map(c => (
              <tr key={c.id} className="border-b border-[#ece8df] align-top">
                <td className="py-2 pr-3 whitespace-nowrap">{fmtDt(c.startedAt)}</td>
                <td className="py-2 pr-3"><div className="font-medium text-[#12203a]">{c.employee?.firstName} {c.employee?.lastName||''}</div><div className="text-xs text-[#6b7280]">{c.employee?.designation || c.employee?.department || ''}</div></td>
                <td className="py-2 pr-3">{c.direction}</td>
                <td className="py-2 pr-3 font-mono text-xs">{c.phoneNumber}</td>
                <td className="py-2 pr-3">{c.contactName || '-'}</td>
                <td className="py-2 pr-3">{fmtDur(c.durationSeconds)}</td>
                <td className="py-2 pr-3">{c.status}</td>
                <td className="py-2 pr-3">{c.hasRecording ? <a className="text-[#7a1f2d] underline" href={'/api/calls/' + c.id + '/recording'} target="_blank" rel="noreferrer">Play / download</a> : <span className="text-[#9aa3af]">-</span>}</td>
              </tr>
            ))}
            {!calls.length && <tr><td className="py-4 text-[#6b7280]" colSpan={8}>{loading ? 'Loading...' : 'No call logs found.'}</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <div className="passport-card">
          <div className="passport-field-label mb-2">REGISTER EMPLOYEE DEVICE (APK)</div>
          <p className="text-xs text-[#6b7280] mb-3">Creates a device token for the Dreamz Call Tracker Android app. Install the APK on the official phone, paste this token once, and the app can sync call logs/recordings to this CRM. Token is shown only once.</p>
          <form onSubmit={registerDevice} className="space-y-3">
            <label className="block"><div className="passport-field-label">EMPLOYEE</div>
              <select className="passport-input w-full" value={devEmp} onChange={e=>setDevEmp(e.target.value)} required>
                <option value="">Select employee...</option>
                {employees.map(e => <option key={e.id} value={e.id}>{e.firstName} {e.lastName||''} {e.employeeCode?`(${e.employeeCode})`:''} {e.department?`- ${e.department}`:''}</option>)}
              </select>
            </label>
            <label className="block"><div className="passport-field-label">DEVICE LABEL</div><input className="passport-input w-full" placeholder="e.g. Ramesh Official Phone" value={devLabel} onChange={e=>setDevLabel(e.target.value)} /></label>
            <label className="block"><div className="passport-field-label">DEVICE IDENTIFIER (OPTIONAL)</div><input className="passport-input w-full" placeholder="Android device ID / IMEI tag (optional)" value={devId} onChange={e=>setDevId(e.target.value)} /></label>
            <button className="passport-btn" disabled={savingDevice || !devEmp}>{savingDevice ? 'Registering...' : 'Register device & generate token'}</button>
          </form>
          {issuedToken && (
            <div className="mt-4 bg-[#fbf7f0] border border-[#d8c9a8] rounded p-3">
              <div className="passport-field-label text-[#7a1f2d]">DEVICE TOKEN (COPY NOW)</div>
              <textarea className="passport-input w-full mt-2 font-mono text-xs" readOnly value={issuedToken} rows={3} />
              <div className="text-xs text-[#6b7280] mt-2">Use as <code>Authorization: Bearer &lt;token&gt;</code> in the APK. Endpoints: <code>POST /api/calls/ingest</code> (JSON) and <code>POST /api/calls/ingest/recording</code> (multipart).</div>
            </div>
          )}
        </div>

        <div className="passport-card overflow-auto">
          <div className="passport-field-label mb-3">REGISTERED DEVICES</div>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[#6b7280] border-b"><th className="py-2 pr-3">Employee</th><th className="py-2 pr-3">Device</th><th className="py-2 pr-3">Last seen</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Action</th></tr></thead>
            <tbody>
              {devices.map(d => (
                <tr key={d.id} className="border-b border-[#ece8df] align-top">
                  <td className="py-2 pr-3"><div className="font-medium text-[#12203a]">{d.employee?.firstName} {d.employee?.lastName||''}</div><div className="text-xs text-[#6b7280]">{d.employee?.designation || d.employee?.department || ''}</div></td>
                  <td className="py-2 pr-3"><div>{d.label || d.platform}</div><div className="text-xs text-[#6b7280] font-mono">{d.tokenPrefix}…</div></td>
                  <td className="py-2 pr-3 text-xs">{fmtDt(d.lastSeenAt)}</td>
                  <td className="py-2 pr-3">{d.isActive ? <span className="text-[#1f6a4a] font-medium">Active</span> : <span className="text-[#8b1e2d] font-medium">Revoked</span>}</td>
                  <td className="py-2 pr-3">{d.isActive ? <button className="text-[#8b1e2d] underline text-xs" onClick={()=>toggleDevice(d.id,false)}>Revoke</button> : <button className="text-[#1f6a4a] underline text-xs" onClick={()=>toggleDevice(d.id,true)}>Reactivate</button>}</td>
                </tr>
              ))}
              {!devices.length && <tr><td className="py-4 text-[#6b7280]" colSpan={5}>No devices registered yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="passport-card bg-[#f8f6f1]">
        <div className="passport-field-label mb-2">APK / DEVICE INTEGRATION (REAL API CONTRACT)</div>
        <div className="text-xs text-[#4b5563] space-y-2">
          <p><strong>What is real now:</strong> secure device registration, token auth, call-log ingest API, recording upload API, RBAC-protected call list/stats, recording download, audit logs.</p>
          <p><strong>What needs external build:</strong> the Android APK itself (installable on employee phones) that reads call logs/recordings from the device and posts them to these APIs. This repo is the CRM/backend; the APK must be built as an Android project and granted Call Log/Phone/Contacts/Storage permissions on the device per Android policy.</p>
          <p><strong>Ingest payload:</strong> POST <code>/api/calls/ingest</code> JSON with <code>externalId, direction, phoneNumber, contactName, startedAt, endedAt, durationSeconds, status</code>.</p>
          <p><strong>Recording upload:</strong> POST <code>/api/calls/ingest/recording</code> multipart with <code>file</code> and <code>externalId</code> (or <code>callLogId</code>).</p>
        </div>
      </div>
    </div>
  );
}
