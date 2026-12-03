// ─── AuthModal ────────────────────────────────────────────────────────────────
// Login / sign-up modal using Supabase Auth.
// Supports: email+password, Google OAuth, GitHub OAuth.
// After successful sign-in the accessToken is exchanged for an HttpOnly cookie
// via POST /api/auth/session so the server can verify identity securely.

function AuthModal({ onClose, onAuth, initialMode = 'login' }) {
  const { useState, useEffect, useRef } = React;
  const [mode, setMode]           = useState(initialMode); // 'login' | 'signup' | 'reset'
  const [email, setEmail]         = useState('');
  const [password, setPassword]   = useState('');
  const [error, setError]         = useState('');
  const [info, setInfo]           = useState('');
  const [busy, setBusy]           = useState(false);
  const emailRef = useRef(null);

  useEffect(() => { emailRef.current?.focus(); }, [mode]);

  const supabase = window.__supabaseClient;

  async function exchangeToken(session) {
    if (!session?.access_token) return;
    try {
      await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ accessToken: session.access_token }),
      });
    } catch {
      // Cookie exchange failed – auth still works via Bearer token path
    }
  }

  async function handleEmailSubmit(e) {
    e.preventDefault();
    setError(''); setInfo('');
    if (!supabase) { setError('Auth not configured'); return; }
    setBusy(true);
    try {
      const { data: { session: currentSession } } = await supabase.auth.getSession();
      if (mode === 'signup' && currentSession?.user?.is_anonymous) {
        // Attach the email to the existing anonymous account so the collection is kept.
        const { error: err } = await supabase.auth.updateUser({ email, password });
        if (err) throw err;
        setInfo('Check your email to confirm. Your collection stays on this account.');
      } else if (mode === 'signup') {
        const captchaToken = await window.getCaptchaToken();
        const { data, error: err } = await supabase.auth.signUp({ email, password, options: captchaToken ? { captchaToken } : undefined });
        if (err) throw err;
        if (data.session) {
          await exchangeToken(data.session);
          onAuth(data.session, data.user);
        } else {
          setInfo('Check your email for a confirmation link.');
        }
      } else if (mode === 'login') {
        const captchaToken = await window.getCaptchaToken();
        const { data, error: err } = await supabase.auth.signInWithPassword({ email, password, options: captchaToken ? { captchaToken } : undefined });
        if (err) throw err;
        await exchangeToken(data.session);
        onAuth(data.session, data.user);
      } else if (mode === 'reset') {
        const captchaToken = await window.getCaptchaToken();
        const { error: err } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${location.origin}/`,
          ...(captchaToken ? { captchaToken } : {}),
        });
        if (err) throw err;
        setInfo('Password reset email sent. Check your inbox.');
      }
    } catch (err) {
      setError(err.message || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  const title = mode === 'signup' ? 'Create account' : mode === 'reset' ? 'Reset password' : 'Sign in';

  return (
    <div className="auth-modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="auth-modal">
        <button className="auth-modal-close" onClick={onClose} aria-label="Close">✕</button>

        <h2 className="auth-modal-title">{title}</h2>

        {error && <div className="auth-modal-error">{error}</div>}
        {info  && <div className="auth-modal-info">{info}</div>}

        <form onSubmit={handleEmailSubmit} className="auth-form">
          <label className="auth-label">Email</label>
          <input
            ref={emailRef}
            className="auth-input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            required
            autoComplete="email"
          />

          {mode !== 'reset' && (
            <>
              <label className="auth-label">Password</label>
              <input
                className="auth-input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'signup' ? 'At least 8 characters' : ''}
                required
                minLength={mode === 'signup' ? 8 : undefined}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              />
            </>
          )}

          <button className="auth-submit-btn" type="submit" disabled={busy}>
            {busy ? '…' : mode === 'signup' ? 'Create account' : mode === 'reset' ? 'Send reset email' : 'Sign in'}
          </button>
        </form>

        <div className="auth-modal-footer">
          {mode === 'login' && (
            <>
              <button className="auth-link-btn" onClick={() => { setMode('reset'); setError(''); setInfo(''); }}>Forgot password?</button>
              <span className="auth-footer-sep">·</span>
              <button className="auth-link-btn" onClick={() => { setMode('signup'); setError(''); setInfo(''); }}>Create account</button>
            </>
          )}
          {mode === 'signup' && (
            <button className="auth-link-btn" onClick={() => { setMode('login'); setError(''); setInfo(''); }}>Already have an account? Sign in</button>
          )}
          {mode === 'reset' && (
            <button className="auth-link-btn" onClick={() => { setMode('login'); setError(''); setInfo(''); }}>Back to sign in</button>
          )}
        </div>
      </div>
    </div>
  );
}
