'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { SelfAttendance } from '@/components/self-attendance';
import { TeamAttendanceNow } from '@/components/team-attendance-now';

type Task = { id:string; title:string; status:string; priority?:string; dueAt?:string; leadId?:string; caseId?:string; assignee?:{ name?:string } };
type Lead = { id:string; status:string; vertical:string; nextFollowUpAt?:string; person?:{firstName?:string; lastName?:string} };

export default function WorkspacePage() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [self, setSelf] = useState<any>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [newTask, setNewTask] = useState({ title:'', priority:'MEDIUM', dueAt:'', assigneeId:'' });
  const [users, setUsers] = useState<{id:string;name:string}[]>([]);
  const [canAssign, setCanAssign] = useState(false);
  const [roles, setRoles] = useState<string[]>([]);
  // MD and CEO get tasks, CRM and notifications here — not attendance or leave self-service.
  const exec = roles.includes('MD') || roles.includes('CEO');

  async function load() {
    setLoading(true);
    try {
      const [t, l, n, s, u] = await Promise.all([
        fetch('/api/tasks').then(r=>r.json()).catch(()=>({tasks:[]})),
        fetch('/api/leads?limit=20').then(r=>r.json()).catch(()=>({leads:[]})),
        fetch('/api/notifications').then(r=>r.json()).catch(()=>({notifications:[]})),
        fetch('/api/hrms/self-service').then(r=>r.json()).catch(()=>null),
        fetch('/api/users/options').then(r=>r.ok?r.json():null).catch(()=>null),
      ]);
      if (u) { setUsers(u.users || []); setCanAssign(!!u.canAssign); }
      setTasks(t.tasks || []);
      setLeads(l.leads || []);
      setNotifications((n.notifications || []).slice(0,8));
      setSelf(s);
      setErr('');
    } catch (e:any) { setErr(e.message || 'Failed to load workspace'); }
    finally { setLoading(false); }
  }
  useEffect(()=>{ load(); }, []);
  useEffect(() => {
    fetch('/api/auth/session').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.user?.roles) setRoles(j.user.roles); }).catch(() => {});
  }, []);

  async function createTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTask.title.trim()) return;
    const res = await fetch('/api/tasks', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ title: newTask.title, priority: newTask.priority, dueAt: newTask.dueAt || undefined, assigneeId: newTask.assigneeId || undefined }) });
    if (res.ok) { setNewTask({ title:'', priority:'MEDIUM', dueAt:'', assigneeId:'' }); load(); }
    else { const d = await res.json().catch(()=>({})); setErr(d.error || 'Could not create task'); }
  }
  async function markTaskDone(id:string) {
    await fetch(`/api/tasks/${id}`, { method:'PATCH', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ status:'DONE' }) });
    load();
  }
  async function markNotificationRead(id:string) {
    await fetch('/api/notifications', { method:'PATCH', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ ids:[id] }) });
    load();
  }

  const now = new Date();
  const todayStart = new Date(); todayStart.setHours(0,0,0,0);
  const todayEnd = new Date(); todayEnd.setHours(23,59,59,999);
  const overdueTasks = tasks.filter(t => t.dueAt && new Date(t.dueAt) < now && !['DONE','CANCELLED'].includes(t.status));
  const todayFollowUps = leads.filter(l => l.nextFollowUpAt && new Date(l.nextFollowUpAt) >= todayStart && new Date(l.nextFollowUpAt) <= todayEnd);
  const upcoming = tasks.filter(t => t.dueAt && new Date(t.dueAt) >= now && !['DONE','CANCELLED'].includes(t.status)).slice(0,8);
  const assignedLeads = leads.filter(l => ['NEW','CONTACTED','QUALIFIED'].includes(l.status)).slice(0,8);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Smart Productivity Center</h1>
        <p className="text-sm text-slate-500">Your tasks, follow-ups, approvals, and recent activity in one place.</p>
      </div>
      {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2">{err}</div>}
      {loading && <div className="text-sm text-slate-500">Loading workspace...</div>}

      {!exec && <SelfAttendance compact />}

      {/* Everyone (including MD/CEO) sees who is in the office right now. */}
      <TeamAttendanceNow />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[{label:'My open tasks', value: tasks.filter(t=>!['DONE','CANCELLED'].includes(t.status)).length}, {label:'Overdue tasks', value: overdueTasks.length}, {label:"Today's follow-ups", value: todayFollowUps.length}, {label:'Unread notifications', value: notifications.filter((n:any)=>['PENDING','SENT'].includes(n.status)).length}].map(c=> (
          <div key={c.label} className="card p-4"><div className="text-[11px] uppercase tracking-[0.14em] text-slate-500">{c.label}</div><div className="text-3xl font-bold mt-2 text-[#171714]">{c.value}</div></div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <div className="flex items-center justify-between mb-4"><h2 className="font-semibold">Quick create task</h2></div>
          <form onSubmit={createTask} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div className="md:col-span-2"><label className="block text-xs text-slate-500 mb-1">Title</label><input className="input" value={newTask.title} onChange={e=>setNewTask({...newTask,title:e.target.value})} placeholder="Follow up with lead..." /></div>
            <div><label className="block text-xs text-slate-500 mb-1">Priority</label><select className="input" value={newTask.priority} onChange={e=>setNewTask({...newTask,priority:e.target.value})}><option>LOW</option><option>MEDIUM</option><option>HIGH</option></select></div>
            <div><label className="block text-xs text-slate-500 mb-1">Due</label><input className="input" type="datetime-local" value={newTask.dueAt} onChange={e=>setNewTask({...newTask,dueAt:e.target.value})} /></div>
            {canAssign && <div className="md:col-span-2"><label className="block text-xs text-slate-500 mb-1">Assign to</label><select className="input" value={newTask.assigneeId} onChange={e=>setNewTask({...newTask,assigneeId:e.target.value})}><option value="">Me</option>{users.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></div>}
            <div className="md:col-span-4 flex items-center gap-3 flex-wrap"><button className="btn-primary" type="submit">Create task</button>{!canAssign && <span className="text-xs text-slate-500">Tasks you create here are assigned to you. Managers and Team Leaders can assign tasks to anyone from here too.</span>}</div>
          </form>
        </div>

        <div className="card p-5">
          <h2 className="font-semibold mb-3">Personal activity summary</h2>
          <div className="text-sm text-slate-600 space-y-2">
            <div>Employee profile: <span className="font-medium text-[#1d1d1a]">{self?.employee?.name || 'Not linked'}</span></div>
            {!exec && <div>Pending leave requests (mine): <span className="font-medium">{(self?.leaves||[]).filter((l:any)=>l.status==='PENDING').length}</span></div>}
            {!exec && <div>Recent attendance records: <span className="font-medium">{(self?.attendance||[]).length}</span></div>}
            {exec && <div>Open tasks: <span className="font-medium">{tasks.filter(t=>!['DONE','CANCELLED'].includes(t.status)).length}</span></div>}
            {exec && <div>Leads in view: <span className="font-medium">{leads.length}</span></div>}
            <div className="pt-2 flex gap-2 flex-wrap"><Link className="btn-secondary" href="/my-workspace">Open My Workspace</Link><Link className="btn-secondary" href="/notifications">Notifications</Link></div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">My tasks / overdue / upcoming</h2>
          <div className="space-y-2">
            {upcoming.concat(overdueTasks).slice(0,10).map(t => (
              <div key={t.id} className="border rounded p-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-sm">{t.title}</div>
                  <div className="text-xs text-slate-500">{t.status} {t.priority ? `· ${t.priority}`:''} {t.dueAt ? `· due ${new Date(t.dueAt).toLocaleString()}`:''}{t.assignee?.name ? ` · for ${t.assignee.name}`:''}</div>
                </div>
                {t.status !== 'DONE' && <button className="text-xs underline" onClick={()=>markTaskDone(t.id)}>Mark done</button>}
              </div>
            ))}
            {tasks.length===0 && <div className="text-sm text-slate-500">No tasks found.</div>}
          </div>
        </div>

        <div className="card p-5">
          <h2 className="font-semibold mb-3">Today's follow-ups / assigned leads</h2>
          <div className="space-y-2">
            {(todayFollowUps.length?todayFollowUps:assignedLeads).slice(0,10).map(l => (
              <div key={l.id} className="border rounded p-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-sm">{l.person?.firstName} {l.person?.lastName||''}</div>
                  <div className="text-xs text-slate-500">{l.vertical} · {l.status}{l.nextFollowUpAt ? ` · ${new Date(l.nextFollowUpAt).toLocaleString()}`:''}</div>
                </div>
                <Link className="text-xs underline" href={`/leads/${l.id}`}>Open</Link>
              </div>
            ))}
            {leads.length===0 && <div className="text-sm text-slate-500">No assigned leads found.</div>}
          </div>
        </div>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Recent notifications</h2>
        <div className="space-y-2">
          {notifications.map((n:any)=> (
            <div key={n.id} className="border rounded p-3 flex items-start justify-between gap-3">
              <div><div className="text-sm font-medium">{n.title}</div>{n.body && <div className="text-xs text-slate-500 mt-1">{n.body}</div>}</div>
              {['PENDING','SENT'].includes(n.status) && <button className="text-xs underline" onClick={()=>markNotificationRead(n.id)}>Mark read</button>}
            </div>
          ))}
          {notifications.length===0 && <div className="text-sm text-slate-500">No notifications.</div>}
        </div>
      </div>
    </div>
  );
}
