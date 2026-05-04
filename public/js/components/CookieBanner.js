function CookieBanner() {
  const STORAGE_KEY = 'cookie_consent';

  const [visible, setVisible] = React.useState(() => {
    try {
      return !localStorage.getItem(STORAGE_KEY);
    } catch {
      return false;
    }
  });

  function accept() {
    try { localStorage.setItem(STORAGE_KEY, 'accepted'); } catch {}
    setVisible(false);
  }

  function decline() {
    try { localStorage.setItem(STORAGE_KEY, 'declined'); } catch {}
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div style={{
      position: 'fixed',
      bottom: 0,
      left: 0,
      right: 0,
      zIndex: 9999,
      background: 'var(--bg2)',
      borderTop: '1px solid var(--border)',
      padding: '16px 20px',
      display: 'flex',
      alignItems: 'center',
      gap: 16,
      flexWrap: 'wrap',
      boxShadow: '0 -4px 24px rgba(0,0,0,0.4)',
    }}>
      <div style={{ flex: 1, minWidth: 220, fontSize: 13, color: 'var(--text2)', lineHeight: 1.5 }}>
        We use cookies to keep you signed in and improve your experience.
        By continuing, you agree to our use of cookies.
      </div>
      <div style={{ display: 'flex', gap: 10, flexShrink: 0 }}>
        <button
          type="button"
          onClick={decline}
          style={{
            padding: '8px 18px',
            borderRadius: 'var(--rsm)',
            border: '1px solid var(--border2)',
            background: 'transparent',
            color: 'var(--text2)',
            fontSize: 13,
            cursor: 'pointer',
          }}
        >
          Decline
        </button>
        <button
          type="button"
          onClick={accept}
          style={{
            padding: '8px 18px',
            borderRadius: 'var(--rsm)',
            border: 'none',
            background: 'var(--gold)',
            color: '#0f1117',
            fontSize: 13,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Accept
        </button>
      </div>
    </div>
  );
}
