'use client';
import { FormEvent, useState } from 'react';
import { signOut, useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { BackgroundScene } from '@/components/background-scene';

/** Forced (first sign-in) and voluntary password rotation. Lives outside the app shell so it is reachable while flagged. */
export default function ChangePasswordPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const forced = !!(session?.user as any)?.mustChangePassword;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (newPassword !== confirm) { setError('New password and confirmation do not match.'); return; }
    setLoading(true);
    const res = await fetch('/api/account/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword, newPassword }) });
    const d = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) { setError(d.error || 'Could not update password.'); return; }
    setDone(true);
    setTimeout(() => signOut({ callbackUrl: '/login' }), 1200);
  }

  return (
    <div className="min-h-screen bg-[#0c1220] flex items-center justify-center p-4 md:p-8 relative overflow-hidden">
      <BackgroundScene />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-[#d8c888]/25 bg-[#121b2e]/95 p-6 md:p-8 shadow-2xl text-[#efe6c8]">
        <div className="text-[10px] font-mono uppercase tracking-[0.22em] text-[#d8c888]">Dreamz Power / Account security</div>
        <h1 className="mt-2 text-2xl font-bold" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>{forced ? 'Set your password' : 'Change password'}</h1>
        <p className="mt-2 text-sm text-[#a8b4cc]">
          {forced
            ? 'Your administrator issued a temporary password. Choose your own password to activate your account.'
            : 'Pick a new password. You will be asked to sign in again.'}
        </p>

        {status === 'unauthenticated' && (
          <div className="mt-5 text-sm text-[#e8a0a8]">You are not signed in. <button className="underline" onClick={() => router.push('/login')}>Go to sign in</button></div>
        )}
        {done && <div className="mt-5 rounded border border-emerald-400/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">Password updated. Redirecting to sign in…</div>}
        {error && <div className="mt-5 rounded border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm text-red-200" role="alert">{error}</div>}

        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-[10px] font-mono uppercase tracking-[0.18em] text-[#a8b4cc] mb-1.5" htmlFor="cp-current">{forced ? 'Temporary password' : 'Current password'}</label>
            <input id="cp-current" className="w-full rounded-lg border border-[#d8c888]/25 bg-[#0c1220] px-3 py-2.5 text-sm text-[#f5f2d8] outline-none focus:border-[#d8c888]" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required autoComplete="current-password" />
          </div>
          <div>
            <label className="block text-[10px] font-mono uppercase tracking-[0.18em] text-[#a8b4cc] mb-1.5" htmlFor="cp-new">New password</label>
            <input id="cp-new" className="w-full rounded-lg border border-[#d8c888]/25 bg-[#0c1220] px-3 py-2.5 text-sm text-[#f5f2d8] outline-none focus:border-[#d8c888]" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={12} autoComplete="new-password" />
            <p className="mt-1 text-[11px] text-[#8ea0bd]">At least 12 characters with upper &amp; lower case, a number and a symbol.</p>
          </div>
          <div>
            <label className="block text-[10px] font-mono uppercase tracking-[0.18em] text-[#a8b4cc] mb-1.5" htmlFor="cp-confirm">Confirm new password</label>
            <input id="cp-confirm" className="w-full rounded-lg border border-[#d8c888]/25 bg-[#0c1220] px-3 py-2.5 text-sm text-[#f5f2d8] outline-none focus:border-[#d8c888]" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required autoComplete="new-password" />
          </div>
          <button className="w-full rounded-lg bg-gradient-to-b from-[#e8ddb8] to-[#c9ae6a] px-4 py-3 text-sm font-bold text-[#1a1a2e] disabled:opacity-60" disabled={loading || done}>
            {loading ? 'Saving…' : 'Update password'}
          </button>
        </form>
      </div>
    </div>
  );
}
