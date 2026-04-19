function ListLogoModal({ list, cards = [], onClose, onSave, saving }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

  const listCards = cards.filter(c => String(c.listId) === String(list?.id) && c.imageUrl);
  const currentLogo = list?.logoUrl || '';

  async function handleUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Please select an image file.'); return; }
    if (file.size > 3 * 1024 * 1024) { setError('Image must be under 3MB.'); return; }
    setUploading(true);
    setError('');
    try {
      const result = await API.uploadListLogo(file);
      onSave(result.logoUrl);
    } catch (err) {
      setError(err?.message || 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function pickFromCard(url) {
    if (!url) return;
    onSave(url);
  }

  function clearLogo() {
    onSave('');
  }

  return (
    <div className="overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <h2>List logo — {list?.name}</h2>

        {currentLogo && (
          <div className="field">
            <label>Current logo</label>
            <div style={{ display:'flex', alignItems:'center', gap:12 }}>
              <img src={currentLogo} alt="" style={{ width:80, height:80, objectFit:'cover', borderRadius:8, border:'1px solid var(--border)' }} />
              <button className="btn-cancel" onClick={clearLogo} disabled={saving}>Remove logo</button>
            </div>
          </div>
        )}

        <div className="field">
          <label>Upload image</label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleUpload}
            disabled={uploading || saving}
          />
          {uploading && <div style={{ fontSize:12, color:'var(--text3)', marginTop:6 }}>Uploading…</div>}
          {error && <div className="error-msg" style={{ marginTop:6 }}>{error}</div>}
        </div>

        {listCards.length > 0 && (
          <div className="field">
            <label>Or pick a card from this list</label>
            <div className="list-logo-picker">
              {listCards.slice(0, 30).map(card => (
                <button
                  key={card._id}
                  type="button"
                  className={`list-logo-pick${currentLogo === card.imageUrl ? ' selected' : ''}`}
                  onClick={() => pickFromCard(card.imageUrl)}
                  disabled={saving}
                  title={card.name}
                >
                  <img src={card.imageUrl} alt={card.name} />
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="modal-actions">
          <button className="btn-cancel" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
