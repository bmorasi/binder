function CardModal({ mode, lists = [], initial, onSave, onClose, saving }) {
  const defaultListId = initial?.listId || mode || lists[0]?.id || '';
  const defaultListName = initial?.list || lists.find(l => l.id === defaultListId)?.name || '';
  const blank = { name:'', set:'', setCode:'', game:'MTG', quantity:1, condition:'NM', language:'EN', foil:false, notes:'', priority:'medium', maxPrice:'', imageUrl:'', apiId:'', typeLine:'', rarity:'', description:'', list: defaultListName, listId: defaultListId };
  const [form, setForm]           = useState(initial ? { ...blank, ...initial } : blank);
  const [manualMode, setManualMode] = useState(!!initial);
  const [selectedList, setSelectedList] = useState(defaultListId);
  const [selectedCard, setSelectedCard] = useState(
    initial?.imageUrl ? { name:initial.name, set:initial.set, imageUrl:initial.imageUrl, rarity:initial.rarity, typeLine:initial.typeLine } : null
  );
  const f = (k, v) => setForm(p => ({ ...p, [k]: v }));
  const activeList = lists.find(l => l.id === selectedList);
  const isWL = !!activeList?.isWishlist || activeList?.name?.toLowerCase() === 'wishlist';

  function pickCard(card) {
    setSelectedCard(card);
    setForm(p => ({
      ...p,
      name:     card.name,
      set:      card.set     || p.set,
      setCode:  card.setCode || p.setCode,
      game:     card.game    || p.game,
      language: card.language || p.language,
      imageUrl: card.imageUrl || '',
      apiId:    card.apiId   || '',
      typeLine: card.typeLine || '',
      rarity:   card.rarity  || '',
      description: card.description || '',
      list:     activeList?.name || p.list,
      listId:   selectedList,
    }));
    setManualMode(true);
  }

  function clearCard() {
    setSelectedCard(null);
    setManualMode(false);
    setForm(p => ({ ...p, name:'', set:'', imageUrl:'', apiId:'', typeLine:'', rarity:'', description:'' }));
  }

  return (
    <div className="overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <h2>{initial ? 'Edit card' : 'Add card'}</h2>

        {!initial && (
          <div className="field" style={{marginBottom:14}}>
            <label>Game</label>
            <select value={form.game} onChange={e => { f('game', e.target.value); setManualMode(false); setSelectedCard(null); }}>
              {TCG_GAMES.map(g => <option key={g}>{g}</option>)}
            </select>
          </div>
        )}

        {!manualMode && !initial && (
          <>
            <div className="field">
              <label>Search card</label>
              <CardSearchField game={form.game} onSelect={pickCard} />
            </div>
            <div className="manual-link" onClick={() => setManualMode(true)}>
              Enter manually instead
            </div>
          </>
        )}

        {selectedCard && (
          <div className="selected-card-preview" style={{marginBottom:14}}>
            {selectedCard.imageUrl
              ? <img className="scp-img" src={selectedCard.imageUrl} alt={selectedCard.name} />
              : <div className="scp-img-ph">♠</div>}
            <div className="scp-info">
              <div className="scp-name">{selectedCard.name}</div>
              <div className="scp-sub">{[selectedCard.set, selectedCard.rarity].filter(Boolean).join(' · ')}</div>
              {selectedCard.typeLine && <div className="scp-sub" style={{marginTop:2}}>{selectedCard.typeLine}</div>}
            </div>
            {!initial && <button className="scp-clear" onClick={clearCard} title="Change card">✕</button>}
          </div>
        )}

        {!initial && (
          <div className="field">
            <label>List</label>
            <select value={selectedList} onChange={e => setSelectedList(e.target.value)}>
              {lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
            </select>
          </div>
        )}

        {(manualMode || initial) && (<>
          <div className="field">
            <label>Card name *</label>
            <input value={form.name} onChange={e => f('name', e.target.value)} placeholder="e.g. Black Lotus" autoFocus={!selectedCard} />
          </div>
          <div className="field-row">
            <div className="field">
              <label>Set / Edition</label>
              <input value={form.set} onChange={e => f('set', e.target.value)} placeholder="e.g. Alpha" />
            </div>
            {initial && (
              <div className="field">
                <label>Game</label>
                <select value={form.game} onChange={e => f('game', e.target.value)}>
                  {TCG_GAMES.map(g => <option key={g}>{g}</option>)}
                </select>
              </div>
            )}
          </div>
          <div className="field-row">
            {!isWL && <>
              <div className="field">
                <label>Condition</label>
                <select value={form.condition} onChange={e => f('condition', e.target.value)}>
                  {CONDITIONS.map(c => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Quantity</label>
                <input type="number" min="1" value={form.quantity} onChange={e => f('quantity', +e.target.value || 1)} />
              </div>
            </>}
            <div className="field">
              <label>Language</label>
              <select value={form.language} onChange={e => f('language', e.target.value)}>
                {LANGUAGES.map(l => <option key={l}>{l}</option>)}
              </select>
            </div>
            {isWL && <div className="field">
              <label>Priority</label>
              <select value={form.priority} onChange={e => f('priority', e.target.value)}>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>}
          </div>
          {isWL && <div className="field">
            <label>Max price (€/$)</label>
            <input type="number" step="0.01" value={form.maxPrice} onChange={e => f('maxPrice', e.target.value)} placeholder="e.g. 12.50" />
          </div>}
          <div className="toggle-row">
            <span style={{ fontSize:13, color:'var(--text2)' }}>Foil</span>
            <label className="toggle">
              <input type="checkbox" checked={form.foil} onChange={e => f('foil', e.target.checked)} />
              <div className="toggle-track"><div className="toggle-thumb" /></div>
            </label>
          </div>
          <div className="field" style={{marginTop:6}}>
            <label>Notes</label>
            <textarea value={form.notes} onChange={e => f('notes', e.target.value)} placeholder="Any extra info…" />
          </div>
        </>)}

        <div className="modal-actions">
          <button className="btn-cancel" onClick={onClose}>Cancel</button>
          <button className="btn-save" disabled={!form.name.trim() || saving || (!manualMode && !initial && SEARCHABLE.has(form.game) && !selectedCard)}
            onClick={() => onSave({ ...form, list: activeList?.name || form.list, listId: selectedList })}>
            {saving ? 'Saving…' : 'Save card'}
          </button>
        </div>
      </div>
    </div>
  );
}
