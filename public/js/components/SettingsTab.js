function SettingsTab({ nickname, onSaveNickname, profilePicture, onSaveProfilePicture, theme, setTheme, themeOptions, customTheme, setCustomTheme, themePresets, onOpenProfileShare }) {
  const [draft, setDraft] = useState(nickname);
  const [saved, setSaved] = useState(false);
  const [currentProfilePicture, setCurrentProfilePicture] = useState(() => getProfilePicture());
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef(null);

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
