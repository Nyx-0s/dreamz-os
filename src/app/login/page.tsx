'use client';
import { FormEvent, useState } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { BackgroundScene } from '@/components/background-scene';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('admin@dreamz.local');
  const [password, setPassword] = useState('Password@123');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [opening, setOpening] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    const res = await signIn('credentials', { email, password, redirect: false });
    if (res?.error) { setLoading(false); setError('Invalid credentials. Access denied.'); return; }
    setOpening(true);
    setTimeout(() => { router.push('/dashboard'); router.refresh(); }, 700);
  }

  return (
    <div className="min-h-screen bg-[#0c1220] flex items-center justify-center p-4 md:p-8 overflow-hidden">
      <BackgroundScene />
      <div className={`passport-login-shell ${opening ? 'opening' : ''}`}>
        {/* COVER */}
        <div className="passport-cover login-cover">
          <div className="passport-cover-stripe top" />
          <div className="passport-cover-stripe bottom" />
          <div className="passport-cover-inner">
            <div className="passport-cover-top">
              <div className="passport-emblem">
                <div className="passport-emblem-ring">
                  <div className="passport-emblem-core">DP</div>
                </div>
              </div>
              <div className="passport-country">DREAMZ POWER</div>
              <div className="passport-title">PASSPORT</div>
              <div className="passport-sub">OPERATING SYSTEM • OFFICIAL ACCESS</div>
              <div className="passport-sub" style={{marginTop:6}}>ROHTAK • HARYANA • INDIA</div>
            </div>

            <div className="passport-cover-middle">
              <div className="passport-gold-line" />
              <div className="passport-motto">"One system. Every vertical. Total control."</div>
              <div className="passport-gold-line" />
            </div>

            <div className="passport-cover-bottom" style={{justifyContent:'center'}}>
              <div className="passport-stamp" style={{width:100,height:100}}>
                <div style={{fontSize:9, lineHeight:1.4}}>DREAMZ<br/>POWER<br/><span style={{fontSize:7, opacity:.8}}>EST. OS</span></div>
              </div>
            </div>
            <div className="passport-serial">DP-OS-ROH-0001</div>
            <div className="passport-cover-footer">PROPERTY OF DREAMZ POWER • IF FOUND RETURN TO ROHTAK HQ</div>
          </div>
        </div>

        {/* FIRST PAGE (LOGIN) */}
        <div className="passport-spread">
          <div className="passport-page-left">
            <div className="passport-page-paper login-page-paper">
              <div className="passport-page-header">
                <div>
                  <div className="passport-micro">DREAMZ POWER / OFFICIAL RECORD</div>
                  <div className="passport-page-title">Identity Check</div>
                </div>
                <div className="passport-page-no">PAGE 01</div>
              </div>

              <div className="passport-watermark">DREAMZ POWER</div>

              <div className="login-page-content">
                <div>
                  <div className="login-visa-stamp">
                    <div className="login-visa-stamp-inner">
                      <div style={{fontSize:10, letterSpacing:'0.2em', fontWeight:800}}>DREAMZ OS</div>
                      <div style={{fontSize:22, fontWeight:900, lineHeight:1, margin:'6px 0'}}>ENTRY</div>
                      <div style={{fontSize:8, letterSpacing:'0.14em'}}>AUTHORIZED PERSONNEL ONLY</div>
                    </div>
                  </div>
                  <div className="passport-meta-block">
                    <div className="passport-meta-row"><span>TYPE</span><strong>OP</strong></div>
                    <div className="passport-meta-row"><span>COUNTRY</span><strong>IND</strong></div>
                    <div className="passport-meta-row"><span>OFFICE</span><strong>ROHTAK</strong></div>
                    <div className="passport-meta-row"><span>STATUS</span><strong>ACTIVE</strong></div>
                  </div>
                </div>

                <div className="login-form-wrap">
                  <div className="login-field-label">SIGN IN TO CONTINUE</div>
                  <p className="login-instruction">Present your credentials to access the operating passport.</p>

                  <form onSubmit={onSubmit} className="space-y-5 mt-6">
                    <div>
                      <label className="passport-field-label">Email address</label>
                      <input className="passport-input" type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" />
                    </div>
                    <div>
                      <label className="passport-field-label">Password</label>
                      <input className="passport-input" type="password" value={password} onChange={e => setPassword(e.target.value)} required autoComplete="current-password" />
                    </div>
                    {error && <div className="passport-error">{error}</div>}
                    <button className="passport-submit" disabled={loading || opening}>
                      {opening ? 'OPENING PASSPORT...' : loading ? 'VERIFYING...' : 'OPEN PASSPORT →'}
                    </button>
                  </form>

                  <div className="passport-mrz">
                    <div>P&lt;DREAMZOS&lt;&lt;AUTHORIZED&lt;&lt;USER&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</div>
                    <div>DP0001&lt;&lt;&lt;0DZO2601010&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;00</div>
                  </div>
                  <p className="login-dev-note">Dev access: admin@dreamz.local / Password@123</p>
                </div>
              </div>
            </div>
          </div>

          {/* decorative bookmarks (locked) */}
          <div className="passport-bookmarks login-bookmarks">
            <div className="passport-bookmarks-list open">
              {['HQ','CRM','HR','FIN','RPT','SET'].map((t, i) => (
                <div key={t} className="passport-bookmark locked" style={{ top: `${i * 40}px` }}>
                  <span className="passport-bookmark-dot" />
                  <span className="passport-bookmark-label">{t}</span>
                </div>
              ))}
            </div>
            <div className="passport-locked-note">SIGN IN TO UNLOCK</div>
          </div>
        </div>
      </div>
    </div>
  );
}
