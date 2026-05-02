function AddCardConfirmModal({ card, lists = [], defaultListId = '', onConfirm, onClose, saving }) {
  const firstListId = defaultListId || lists[0]?.id || '';
  const [selectedList, setSelectedList] = useState(firstListId);
  const [quantity, setQuantity] = useState('1');
  const [condition, setCondition] = useState('NM');
  const [notes, setNotes] = useState('');
  const [foil, setFoil] = useState(false);
  const [graded, setGraded] = useState(false);
  const [grade, setGrade] = useState('');
  const [gradingCompany, setGradingCompany] = useState('');
  const [priority, setPriority] = useState('medium');

  const activeList = lists.find(l => l.id === selectedList);
  const isWL = !!activeList?.isWishlist || String(activeList?.name || '').toLowerCase() === 'wishlist';

  function handleConfirm() {
    const options = {
      listId: selectedList,
      quantity: Math.max(1, parseInt(quantity, 10) || 1),
      condition,
      notes,
      foil,
      graded: !isWL && graded,
      grade: !isWL && graded ? String(grade || '').trim() : '',
      gradingCompany: !isWL && graded ? gradingCompany : '',
      priority: isWL ? priority : undefined,
    };
    onConfirm(options);
  }

  return (
    <div className="overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <h2>Add to list</h2>

        <div className="field">
          <label>List</label>
          <select value={selectedList} onChange={e => setSelectedList(e.target.value)}>
            {lists.map(list => (
              <option key={list.id} value={list.id}>
                {list.name}{list.isWishlist ? ' (Wishlist)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="field-row">
          {!isWL && (
            <>
              <div className="field">
                <label>Condition</label>
                <select value={condition} onChange={e => setCondition(e.target.value)}>
                  {CONDITIONS.map(c => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Quantity</label>
                <div className="qty-stepper">
                  <button
                    type="button"
                    className="qty-btn"
                    aria-label="Decrease quantity"
                    onClick={() => setQuantity(String(Math.max(1, (parseInt(quantity, 10) || 1) - 1)))}
                  >−</button>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    className="qty-input"
                    value={quantity}
                    onChange={e => {
                      const v = e.target.value.replace(/[^0-9]/g, '');
                      setQuantity(v);
                    }}
                    onBlur={() => {
                      const n = parseInt(quantity, 10);
                      if (!n || n < 1) setQuantity('1');
                    }}
                  />
                  <button
                    type="button"
                    className="qty-btn"
                    aria-label="Increase quantity"
                    onClick={() => setQuantity(String((parseInt(quantity, 10) || 0) + 1))}
                  >+</button>
                </div>
              </div>
            </>
          )}
          {isWL && (
            <div className="field">
              <label>Priority</label>
              <select value={priority} onChange={e => setPriority(e.target.value)}>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
          )}
        </div>

        {!isWL && (
          <div className="toggle-row">
            <span style={{ fontSize:13, color:'var(--text2)' }}>Foil</span>
            <label className="toggle">
              <input type="checkbox" checked={foil} onChange={e => setFoil(e.target.checked)} />
              <div className="toggle-track"><div className="toggle-thumb" /></div>
            </label>
          </div>
        )}

        {!isWL && (
          <div className="toggle-row">
            <span style={{ fontSize:13, color:'var(--text2)' }}>Graded</span>
            <label className="toggle">
              <input type="checkbox" checked={graded} onChange={e => setGraded(e.target.checked)} />
              <div className="toggle-track"><div className="toggle-thumb" /></div>
            </label>
          </div>
        )}

        {!isWL && graded && (
          <div className="field-row">
            <div className="field">
              <label>Grading company</label>
              <select value={gradingCompany} onChange={e => setGradingCompany(e.target.value)}>
                <option value="">- Select -</option>
                {GRADING_COMPANIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Grade</label>
              <input value={grade} onChange={e => setGrade(e.target.value)} placeholder="e.g. 10, 9.5, Pristine" />
            </div>
          </div>
        )}

        <div className="field" style={{marginTop:6}}>
          <label>Notes</label>
          <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Any extra info…" />
        </div>

        {card && (
          <details className="card-preview-details" style={{marginTop:14}}>
            <summary>Card details</summary>
            <div className="selected-card-preview" style={{marginTop:10}}>
              {card.imageUrl
                ? <img className="scp-img" src={card.imageUrl} alt={card.name} />
                : <div className="scp-img-ph">♠</div>}
              <div className="scp-info">
                <div className="scp-name">{card.name}</div>
                <div className="scp-sub">{[card.set, card.rarity].filter(Boolean).join(' · ')}</div>
                {card.typeLine && <div className="scp-sub" style={{marginTop:2}}>{card.typeLine}</div>}
              </div>
            </div>
          </details>
        )}

        <div className="modal-actions">
          <button className="btn-cancel" onClick={onClose}>Cancel</button>
          <button className="btn-save" onClick={handleConfirm} disabled={saving || !selectedList}>
            {saving ? 'Adding…' : 'Add to list'}
          </button>
        </div>
      </div>
    </div>
  );
}
