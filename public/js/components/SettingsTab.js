function SettingsTab({ isAdmin = false, nickname, onSaveNickname, profilePicture, onSaveProfilePicture, theme, setTheme, themeOptions, customTheme, setCustomTheme, themePresets, onOpenProfileShare, onRedoTutorial, currency, setCurrency, priceSource = 'auto', setPriceSource, exchangeRates }) {
  const brand = window.APP_BRAND || {};
  const appName = brand.appName;
  const [draft, setDraft] = useState(nickname);
  const [saved, setSaved] = useState(false);
  const [currentProfilePicture, setCurrentProfilePicture] = useState(() => getProfilePicture());
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef(null);

  // Device linking
  const [linkCode, setLinkCode] = useState(null);
  const [linkCodeExpiry, setLinkCodeExpiry] = useState(null);
  const [linkCodeLoading, setLinkCodeLoading] = useState(false);
  const [adoptInput, setAdoptInput] = useState('');
  const [adoptError, setAdoptError] = useState('');
  const [adoptLoading, setAdoptLoading] = useState(false);
  const [adoptListChoice, setAdoptListChoice] = useState(null);

  async function handleGenerateLinkCode() {
    setLinkCodeLoading(true);
    try {
      const result = await API.createLinkCode();
      setLinkCode(result.code);
      setLinkCodeExpiry(new Date(result.expiresAt));
    } catch (err) {
      alert('Failed to generate link code: ' + err.message);
    } finally {
      setLinkCodeLoading(false);
    }
  }

  async function submitAdoptCode(code, keepListKeys = null) {
    setAdoptError('');
    setAdoptLoading(true);
    try {
      const result = await API.adoptLinkCode(code, keepListKeys);
      if (result.userId === CLIENT_ID) {
        setAdoptError('That code belongs to this account already.');
        return;
      }
      setAdoptListChoice(null);
      adoptUserId(result.userId);
    } catch (err) {
      const payload = err?.payload || null;
      if (payload?.requiresListSelection && Array.isArray(payload.candidates)) {
        const picked = payload.candidates.filter((c) => c.preselected).map((c) => c.key);
        setAdoptListChoice({
          code,
          userId: payload.userId,
          limit: Number(payload.limit || 0),
          candidates: payload.candidates,
          selectedKeys: picked,
        });
      } else {
        setAdoptError(err.message || 'Invalid or expired code.');
      }
    } finally {
      setAdoptLoading(false);
    }
  }

  async function handleAdoptCode(e) {
    e.preventDefault();
    const code = adoptInput.trim().toUpperCase();
    if (!code) return;
    await submitAdoptCode(code);
  }

  function toggleAdoptListChoice(key) {
    setAdoptListChoice((prev) => {
      if (!prev) return prev;
      const selected = new Set(prev.selectedKeys || []);
      if (selected.has(key)) selected.delete(key);
      else selected.add(key);
      return { ...prev, selectedKeys: Array.from(selected) };
    });
  }

  function selectedAdoptListCount() {
    if (!adoptListChoice) return 0;
    const selected = new Set(adoptListChoice.selectedKeys || []);
    const nameSet = new Set();
    (adoptListChoice.candidates || []).forEach((candidate) => {
      if (!selected.has(candidate.key)) return;
      const name = String(candidate.name || '').trim().toLowerCase();
      if (name) nameSet.add(name);
    });
    return nameSet.size;
  }

  const CUSTOM_THEME_FIELDS = [
    { key: 'bg', label: 'Base Background' },
    { key: 'bg2', label: 'Surface 1' },
    { key: 'bg3', label: 'Surface 2' },
    { key: 'bg4', label: 'Surface 3' },
    { key: 'text', label: 'Primary Text' },
    { key: 'text2', label: 'Secondary Text' },
    { key: 'text3', label: 'Muted Text' },
    { key: 'gold', label: 'Primary Accent' },
    { key: 'gold2', label: 'Bright Accent' },
    { key: 'gold3', label: 'Soft Accent' },
    { key: 'border', label: 'Border' },
    { key: 'border2', label: 'Strong Border' },
    { key: 'green', label: 'Success' },
    { key: 'red', label: 'Danger' },
    { key: 'blue', label: 'Info' },
    { key: 'purple', label: 'Highlight' },
  ];

  function handleSave(e) {
    e.preventDefault();
    onSaveNickname(draft.trim());
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  }

  async function handleProfilePictureUpload(e) {
    const file = e.target.files[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      alert('Please select an image file');
      return;
    }

    // Validate file size (2MB limit)
    if (file.size > 2 * 1024 * 1024) {
      alert('File size must be less than 2MB');
      return;
    }

    setUploading(true);
    try {
      const result = await API.uploadProfilePicture(file);
      setCurrentProfilePicture(result.profilePicture);
      saveProfilePicture(result.profilePicture);
      onSaveProfilePicture(result.profilePicture); // Update main app state
      alert('Profile picture uploaded successfully!');
    } catch (err) {
      console.error('Upload failed:', err);
      alert('Failed to upload profile picture: ' + err.message);
    } finally {
      setUploading(false);
    }
  }

  function handleCustomThemeColorChange(key, value) {
    setCustomTheme((prev) => ({ ...prev, [key]: value }));
  }

  function applyPresetToCustom(presetId) {
    const preset = themePresets?.[presetId];
    if (!preset) return;
    setCustomTheme({ ...preset });
    setTheme('custom');
  }

  const presetCopyOptions = themeOptions
    .filter(option => option.id !== 'custom' && !!themePresets?.[option.id])
    .map(option => ({ id: option.id, label: option.label }));

  return (
    <div style={{ maxWidth: 560, margin: '0 auto', padding: '24px 8px' }}>

      <section style={{ marginBottom: 32 }}>
        <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text2)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }}>
          Profile
        </h2>
        <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: '18px 20px' }}>
          <label style={{ display: 'block', fontSize: 13, color: 'var(--text2)', marginBottom: 8 }}>
            Nickname <span style={{ color: 'var(--text3)', fontWeight: 400 }}>(shown in your {appName} header)</span>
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

          <div style={{ marginTop: 16 }}>
            <label style={{ display: 'block', fontSize: 13, color: 'var(--text2)', marginBottom: 8 }}>
              Profile Picture <span style={{ color: 'var(--text3)', fontWeight: 400 }}>(shown when sharing your profile)</span>
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {currentProfilePicture && (
                <img
                  src={currentProfilePicture}
                  alt="Profile"
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: '50%',
                    objectFit: 'cover',
                    border: '2px solid var(--border)'
                  }}
                />
              )}
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleProfilePictureUpload}
                  style={{ display: 'none' }}
                />
                <button
                  className="btn-cancel"
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  style={{ opacity: uploading ? 0.6 : 1 }}
                >
                  {uploading ? 'Uploading...' : 'Upload Picture'}
                </button>
                <p style={{ fontSize: 11, color: 'var(--text3)', marginTop: 4 }}>
                  Max 2MB, image files only
                </p>
              </div>
            </div>
          </div>

          {onOpenProfileShare && (
            <div style={{ marginTop: 12 }}>
              <button className="add-btn" type="button" onClick={onOpenProfileShare}>
                Share profile ↗
              </button>
            </div>
          )}
        </div>
      </section>

      <section style={{ marginBottom: 32 }}>
        <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text2)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }}>
          Currency
        </h2>
        <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: '18px 20px' }}>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 12, lineHeight: 1.5 }}>
            Choose which currency is shown in your collection value and history chart. Values are converted in real-time using live exchange rates.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {[
              { id: 'usd', label: '$ USD' },
              { id: 'eur', label: '\u20ac EUR' },
              { id: 'gbp', label: '\u00a3 GBP' },
              { id: 'jpy', label: '\u00a5 JPY' },
              { id: 'cad', label: 'CA$ CAD' },
              { id: 'aud', label: 'A$ AUD' },
            ].map(opt => (
              <button
                key={opt.id}
                onClick={() => setCurrency(opt.id)}
                style={{
                  padding: '10px 20px',
                  borderRadius: 10,
                  border: `2px solid ${currency === opt.id ? 'var(--gold2)' : 'var(--border)'}`,
                  background: currency === opt.id ? 'var(--bg3)' : 'var(--bg)',
                  color: currency === opt.id ? 'var(--gold2)' : 'var(--text2)',
                  fontWeight: currency === opt.id ? 700 : 500,
                  fontSize: 14,
                  cursor: 'pointer',
                  transition: 'border-color 0.15s, color 0.15s',
                }}
              >
                {currency === opt.id ? '● ' : '○ '}{opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {isAdmin && (
        <section style={{ marginBottom: 32 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text2)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }}>
            Admin
          </h2>
          <p style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 10 }}>This account has admin rights. Open the moderation tools without the admin key.</p>
          <button
            type="button"
            className="add-btn"
            onClick={async () => {
              const token = await getAccessToken();
              // The token travels in the URL fragment, which is never sent to a server or logged.
              window.open(`/admin.html#token=${encodeURIComponent(token)}`, '_blank', 'noopener');
            }}
          >
            Open admin tools
          </button>
        </section>
      )}

      <section style={{ marginBottom: 32 }}>
        <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text2)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }}>
          Price source
        </h2>
        <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: '18px 20px' }}>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 12, lineHeight: 1.5 }}>
            Choose where card prices come from. Cardmarket prices are in euros and TCGplayer prices in US dollars; both are converted to your currency above. If a card has no price from your choice, its other available price is shown.
          </p>
          <div role="radiogroup" aria-label="Price source" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {[
              { id: 'auto', label: 'Automatic' },
              { id: 'cardmarket', label: 'Cardmarket' },
              { id: 'tcgplayer', label: 'TCGplayer' },
            ].map(opt => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={priceSource === opt.id}
                onClick={() => setPriceSource && setPriceSource(opt.id)}
                style={{
                  padding: '10px 20px',
                  borderRadius: 10,
                  border: `2px solid ${priceSource === opt.id ? 'var(--gold2)' : 'var(--border)'}`,
                  background: priceSource === opt.id ? 'var(--bg3)' : 'var(--bg)',
                  color: priceSource === opt.id ? 'var(--gold2)' : 'var(--text2)',
                  fontWeight: priceSource === opt.id ? 700 : 500,
                  fontSize: 14,
                  cursor: 'pointer',
                }}
              >
                {priceSource === opt.id ? '● ' : '○ '}{opt.label}
              </button>
            ))}
          </div>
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

          {theme === 'custom' ? (
            <div style={{ marginTop: 16, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                {presetCopyOptions.map((option) => (
                  <button
                    key={`copy-${option.id}`}
                    className="btn-cancel"
                    type="button"
                    onClick={() => applyPresetToCustom(option.id)}
                  >
                    {option.id === 'obsidian' ? 'Reset to Obsidian' : `Copy ${option.label}`}
                  </button>
                ))}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(180px, 1fr))', gap: 10 }}>
                {CUSTOM_THEME_FIELDS.map((field) => (
                  <label key={field.key} style={{ display: 'grid', gap: 6 }}>
                    <span style={{ fontSize: 11, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: 0.4 }}>{field.label}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="color"
                        value={customTheme?.[field.key] || '#000000'}
                        onChange={(e) => handleCustomThemeColorChange(field.key, e.target.value)}
                        style={{ width: 36, height: 30, padding: 0, border: '1px solid var(--border)', borderRadius: 6, background: 'transparent', cursor: 'pointer' }}
                      />
                      <input
                        className="search-input"
                        value={customTheme?.[field.key] || ''}
                        onChange={(e) => handleCustomThemeColorChange(field.key, e.target.value)}
                        style={{ height: 30, padding: '4px 8px', fontSize: 12 }}
                        placeholder="#000000"
                      />
                    </div>
                  </label>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <section style={{ marginBottom: 32 }}>
        <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text2)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }}>
          Account
        </h2>
        <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: '18px 20px' }}>
          <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 6 }}>User ID</div>
          <code style={{ display: 'block', fontSize: 11, color: 'var(--text3)', wordBreak: 'break-all', background: 'var(--bg)', padding: '8px 10px', borderRadius: 7, border: '1px solid var(--border)' }}>
            {typeof CLIENT_ID !== 'undefined' ? CLIENT_ID : '-'}
          </code>
          <p style={{ marginTop: 10, fontSize: 12, color: 'var(--text3)', lineHeight: 1.5 }}>
            This ID is stored in your browser and in a cookie. Your cards are tied to it - use the Device Linking section below to move your account to another browser or device.
          </p>
        </div>

        <AdPlaceholder placement="settings" />
      </section>

      <section>
        <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text2)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }}>
          Device Linking
        </h2>
        <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 20 }}>

          <div>
            <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 6, fontWeight: 600 }}>Step 1 - On this device: generate a link code</div>
            <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 10, lineHeight: 1.5 }}>
              Generate a one-time code, then enter it on another device within 15 minutes to bring your account there.
            </p>
            {linkCode ? (
              <div>
                <code style={{ display: 'block', fontSize: 22, fontWeight: 700, letterSpacing: 4, color: 'var(--gold2)', background: 'var(--bg)', padding: '12px 16px', borderRadius: 8, border: '1px solid var(--border)', textAlign: 'center' }}>
                  {linkCode}
                </code>
                <p style={{ marginTop: 6, fontSize: 11, color: 'var(--text3)', textAlign: 'center' }}>
                  Expires at {linkCodeExpiry ? linkCodeExpiry.toLocaleTimeString() : '-'}
                </p>
                <button className="btn-cancel" style={{ marginTop: 8, width: '100%' }} onClick={() => { setLinkCode(null); setLinkCodeExpiry(null); }}>
                  Clear
                </button>
              </div>
            ) : (
              <button className="add-btn" onClick={handleGenerateLinkCode} disabled={linkCodeLoading}>
                {linkCodeLoading ? 'Generating…' : 'Generate Link Code'}
              </button>
            )}
          </div>

          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 18 }}>
            <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 6, fontWeight: 600 }}>Step 2 - On the new device: enter the code</div>
            <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 10, lineHeight: 1.5 }}>
              Enter a code generated on another device. This will replace the current account on this browser with that account.
            </p>
            <form onSubmit={handleAdoptCode} style={{ display: 'flex', gap: 8 }}>
              <input
                className="search-input"
                style={{ flex: 1, textTransform: 'uppercase', letterSpacing: 2, fontFamily: 'monospace' }}
                value={adoptInput}
                onChange={e => { setAdoptInput(e.target.value.toUpperCase()); setAdoptError(''); }}
                placeholder="Enter 8-character code"
                maxLength={8}
                spellCheck={false}
                autoComplete="off"
              />
              <button className="add-btn" type="submit" disabled={adoptLoading || adoptInput.trim().length !== 8}>
                {adoptLoading ? 'Linking…' : 'Link'}
              </button>
            </form>
            {adoptError && (
              <p style={{ marginTop: 8, fontSize: 12, color: 'var(--red)' }}>{adoptError}</p>
            )}

            {adoptListChoice && (
              <div style={{ marginTop: 12, border: '1px solid var(--border)', borderRadius: 10, padding: 12, background: 'var(--bg)' }}>
                <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 8, lineHeight: 1.4 }}>
                  This account merge has more lists than your plan allows. Choose which lists to keep.
                </div>
                <div style={{ fontSize: 12, marginBottom: 8, color: selectedAdoptListCount() > adoptListChoice.limit ? 'var(--red)' : 'var(--text3)' }}>
                  Selected: {selectedAdoptListCount()} / {adoptListChoice.limit}
                </div>
                <div style={{ maxHeight: 220, overflowY: 'auto', display: 'grid', gap: 6, paddingRight: 4 }}>
                  {adoptListChoice.candidates.map((c) => {
                    const checked = (adoptListChoice.selectedKeys || []).includes(c.key);
                    return (
                      <label key={c.key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text2)' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAdoptListChoice(c.key)}
                        />
                        <span style={{ flex: 1 }}>
                          {c.name || '(Unnamed list)'}
                          <span style={{ color: 'var(--text3)', marginLeft: 6 }}>
                            [{c.source}] {Number(c.cardCount || 0)} cards
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <button
                    className="add-btn"
                    type="button"
                    disabled={adoptLoading || selectedAdoptListCount() > adoptListChoice.limit}
                    onClick={() => submitAdoptCode(adoptListChoice.code, adoptListChoice.selectedKeys)}
                  >
                    {adoptLoading ? 'Linking…' : 'Continue With Selected Lists'}
                  </button>
                  <button
                    className="btn-cancel"
                    type="button"
                    onClick={() => setAdoptListChoice(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

        </div>
      </section>

      {typeof onRedoTutorial === 'function' && (
        <section style={{ marginTop: 32 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text2)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }}>
            Help
          </h2>
          <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: '18px 20px' }}>
            <p style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 12, lineHeight: 1.5 }}>
              New here, or just need a refresher? Replay the introduction tour.
            </p>
            <button className="btn-cancel" type="button" onClick={onRedoTutorial}>
              Replay Tutorial
            </button>
          </div>
        </section>
      )}

      <section style={{ marginTop: 32 }}>
        <NotifPrefsSection />
      </section>

      <FeedbackSection />

    </div>
  );
}

function FeedbackSection() {
  const CATEGORIES = [
    { id: 'general', label: 'General' },
    { id: 'bug',     label: 'Bug report' },
    { id: 'feature', label: 'Feature request' },
    { id: 'other',   label: 'Other' },
  ];

  const [message, setMessage] = useState('');
  const [category, setCategory] = useState('general');
  const [status, setStatus] = useState(null); // null | 'sending' | 'sent' | 'error'
  const [errorMsg, setErrorMsg] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) return;
    setStatus('sending');
    setErrorMsg('');
    try {
      const result = await API.submitFeedback(trimmed, category);
      if (result?.error) throw new Error(result.error);
      setStatus('sent');
      setMessage('');
      setCategory('general');
    } catch (err) {
      setStatus('error');
      setErrorMsg(err.message || 'Something went wrong. Please try again.');
    }
  }

  return (
    <section style={{ marginTop: 32 }}>
      <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text2)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }}>
        Feedback
      </h2>
      <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: '18px 20px' }}>
        {status === 'sent' ? (
          <div style={{ textAlign: 'center', padding: '12px 0' }}>
            <div style={{ fontSize: 22, marginBottom: 8 }}>✓</div>
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--green)', marginBottom: 4 }}>Thanks for your feedback!</div>
            <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 12 }}>We read every submission.</div>
            <button className="btn-cancel" type="button" onClick={() => setStatus(null)}>Send more</button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 12, lineHeight: 1.5 }}>
              Found a bug, have an idea, or just want to say something? We'd love to hear from you.
            </p>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
              {CATEGORIES.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCategory(opt.id)}
                  style={{
                    padding: '5px 12px',
                    borderRadius: 20,
                    border: `1.5px solid ${category === opt.id ? 'var(--gold2)' : 'var(--border)'}`,
                    background: category === opt.id ? 'var(--bg3)' : 'var(--bg)',
                    color: category === opt.id ? 'var(--gold2)' : 'var(--text2)',
                    fontWeight: category === opt.id ? 700 : 400,
                    fontSize: 12,
                    cursor: 'pointer',
                    transition: 'border-color 0.15s, color 0.15s',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <textarea
              className="search-input"
              style={{ width: '100%', minHeight: 100, resize: 'vertical', fontFamily: 'inherit', fontSize: 13, lineHeight: 1.5, boxSizing: 'border-box' }}
              placeholder="Write your feedback here…"
              value={message}
              onChange={e => { setMessage(e.target.value); if (status === 'error') setStatus(null); }}
              maxLength={2000}
              disabled={status === 'sending'}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
              <span style={{ fontSize: 11, color: 'var(--text3)' }}>{message.length} / 2000</span>
              <button
                className="add-btn"
                type="submit"
                disabled={!message.trim() || status === 'sending'}
              >
                {status === 'sending' ? 'Sending…' : 'Send Feedback'}
              </button>
            </div>
            {status === 'error' && (
              <p style={{ marginTop: 8, fontSize: 12, color: 'var(--red)' }}>{errorMsg}</p>
            )}
          </form>
        )}
      </div>
    </section>
  );
}
