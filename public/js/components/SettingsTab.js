function SettingsTab({ nickname, onSaveNickname, theme, setTheme, themeOptions }) {
  const [draft, setDraft] = useState(nickname);
  const [saved, setSaved] = useState(false);

  function handleSave(e) {
    e.preventDefault();
    onSaveNickname(draft.trim());
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  }

  return (
    <div style={{ maxWidth: 560, margin: '0 auto', padding: '24px 8px' }}>

      <section style={{ marginBottom: 32 }}>
        <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text2)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }}>
          Profile
        </h2>
        <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: '18px 20px' }}>
          <label style={{ display: 'block', fontSize: 13, color: 'var(--text2)', marginBottom: 8 }}>
            Nickname <span style={{ color: 'var(--text3)', fontWeight: 400 }}>(shown in your Binder header)</span>
          </label>
          <form onSubmit={handleSave} style={{ display: 'flex', gap: 8 }}>
            <input
              className="search-input"
              style={{ flex: 1 }}
              value={draft}
              onChange={e => setDraft(e.target.value)}
              placeholder="Enter a nickname…"
              maxLength={40}
            />
            <button className="add-btn" type="submit">
              {saved ? '✓ Saved' : 'Save'}
            </button>
          </form>
        </div>
      </section>

      <section style={{ marginBottom: 32 }}>
        <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text2)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }}>
          Theme
        </h2>
        <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: '18px 20px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
            {themeOptions.map(option => (
              <button
                key={option.id}
                onClick={() => setTheme(option.id)}
                style={{
                  padding: '12px 16px',
                  borderRadius: 10,
                  border: `2px solid ${theme === option.id ? 'var(--gold2)' : 'var(--border)'}`,
                  background: theme === option.id ? 'var(--bg3)' : 'var(--bg)',
                  color: theme === option.id ? 'var(--gold2)' : 'var(--text2)',
                  fontWeight: theme === option.id ? 700 : 500,
                  fontSize: 14,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'border-color 0.15s, color 0.15s',
                }}
              >
                {theme === option.id ? '● ' : '○ '}
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section>
        <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text2)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }}>
          Account
        </h2>
        <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: '18px 20px' }}>
          <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 6 }}>User ID</div>
          <code style={{ display: 'block', fontSize: 11, color: 'var(--text3)', wordBreak: 'break-all', background: 'var(--bg)', padding: '8px 10px', borderRadius: 7, border: '1px solid var(--border)' }}>
            {typeof CLIENT_ID !== 'undefined' ? CLIENT_ID : '—'}
          </code>
          <p style={{ marginTop: 10, fontSize: 12, color: 'var(--text3)', lineHeight: 1.5 }}>
            This ID is stored in your browser. Your cards are tied to it — keep a copy if you want to migrate to another browser.
          </p>
        </div>
      </section>

    </div>
  );
}
