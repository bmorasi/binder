function ShareModal({ listName, listId, itemCount, onClose }) {
  const [code, setCode]         = useState(null);
  const [copied, setCopied]     = useState(false);
  const [loading, setLoading]   = useState(false);
  const [err, setErr]           = useState('');
  const [shareType, setShareType] = useState('snapshot');

  const isLive = shareType === 'live';

  async function generate() {
    if (!isLive && !itemCount) {
      alert('This list is empty. Add cards before creating a snapshot share.');
      return;
    }
    setLoading(true); setErr('');
    try {
      const data = await API.createShare(listName, listId, shareType);
      if (data.error) { setErr(data.error); }
      else setCode(data.code);
    } catch {
      setErr('Could not generate share code.');
    }
    setLoading(false);
  }

  function copy() {
    navigator.clipboard.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <h2>Share {listName}</h2>
        {!code ? (<>
          <div style={{ display:'flex', gap:6, marginBottom:14 }}>
            <button
              style={{ flex:1, padding:'8px 0', fontSize:12, fontWeight:600, borderRadius:'var(--r)', border:`1px solid ${!isLive ? 'var(--gold2)' : 'var(--border)'}`, background: !isLive ? 'var(--bg3)' : 'var(--bg2)', color: !isLive ? 'var(--gold2)' : 'var(--text2)', cursor:'pointer' }}
              onClick={() => setShareType('snapshot')}>📷 Read-only snapshot</button>
            <button
              style={{ flex:1, padding:'8px 0', fontSize:12, fontWeight:600, borderRadius:'var(--r)', border:`1px solid ${isLive ? 'var(--green)' : 'var(--border)'}`, background: isLive ? 'var(--bg3)' : 'var(--bg2)', color: isLive ? 'var(--green)' : 'var(--text2)', cursor:'pointer' }}
              onClick={() => setShareType('live')}>✏️ Live (editable)</button>
          </div>
          <p style={{ fontSize:13, color:'var(--text2)', lineHeight:1.5, marginBottom:16 }}>
            {isLive
              ? `Anyone with the code can view and edit your live ${listName}. They can add and remove cards. Codes expire after 30 days.`
              : `Creates a read-only snapshot of your current ${listName}. Anyone with the code can view it under "View shared". Codes expire after 30 days.`
            }
          </p>
          <div style={{ background:'var(--bg3)', border:'1px solid var(--border)', borderRadius:'var(--r)', padding:14, marginBottom:16 }}>
            <div style={{ fontSize:12, color:'var(--text3)', marginBottom:4 }}>{listName} · {isLive ? 'live / editable' : 'snapshot'}</div>
            <div style={{ fontSize:15, color:'var(--gold2)', fontWeight:600 }}>{itemCount} card{itemCount !== 1 ? 's' : ''}</div>
          </div>
          {err && <div className="error-msg" style={{ marginBottom:10 }}>{err}</div>}
          <button className="btn-save" style={{ width:'100%' }} onClick={generate} disabled={loading}>
            {loading ? 'Generating…' : 'Generate share code'}
          </button>
          {!isLive && !itemCount && <div className="error-msg" style={{ textAlign:'center', marginTop:8 }}>Add cards to this list first</div>}
        </>) : (
          <div className="share-code-box">
            <div style={{ fontSize:11, color:'var(--text3)', marginBottom:8 }}>Your share code</div>
            <div className="share-code">{code}</div>
            <div className="share-hint">Valid for 30 days · {isLive ? 'live / editable' : 'read-only snapshot'}</div>
            <button className={`copy-btn${copied?' copied':''}`} onClick={copy}>{copied ? '✓ Copied!' : 'Copy code'}</button>
          </div>
        )}
        <div className="modal-actions" style={{ marginTop:16 }}>
          <button className="btn-cancel" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
