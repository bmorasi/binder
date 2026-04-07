function ScannerTab({
  targetList,
  setTargetList,
  lists,
  setManualLists,
  isInList,
  addCardToList,
  removeCardFromList,
  onPreviewCard,
}) {
  const [scanFile, setScanFile] = useState(null);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scanInfo, setScanInfo] = useState(null);
  const [scanResults, setScanResults] = useState([]);

  async function runScan() {
    if (!scanFile) {
      setScanError('Please select a card image');
      return;
    }
    setScanLoading(true);
    setScanError('');
    setScanInfo('Scanning card...');

    try {
      // Always search all TCGs
      const results = await API.scanCard(scanFile, 'MTG', 'EN', true);
      setScanResults(results);
      setScanInfo(null);
    } catch (err) {
      setScanError(err.message || 'Failed to scan card');
    } finally {
      setScanLoading(false);
    }
  }

  function handleSelectCard(card) {
    if (!targetList) {
      setScanError('Please select a list first');
      return;
    }
    addCardToList(card, targetList);
    setScanResults([]);
    setScanFile(null);
    setScanError('');
    setScanInfo(null);
  }

  function closeScannerResults() {
    setScanResults([]);
  }

  return (
    <div className="scanner-tab">
      <div className="scanner-shell">
        <div className="scanner-hero">
          <p className="scanner-kicker">Universal Scanner</p>
          <h2>Scan Any Card Across All TCGs</h2>
          <p className="scanner-description">Upload one photo. We search all supported games and rank the best matches.</p>
        </div>

        <div className="scanner-controls-grid">
          <div className="scanner-field">
            <label>Add to list</label>
            <select value={targetList} onChange={e => setTargetList(e.target.value)}>
              <option value="">Select a list...</option>
              {lists.map(list => (
                <option key={list.id} value={list.id}>
                  {list.name}
                </option>
              ))}
            </select>
          </div>

          <div className="scanner-field scanner-upload-field">
            <label>Card image</label>
            <label className="scanner-upload-btn">
              Choose Image
              <input
                type="file"
                accept="image/*"
                onChange={e => {
                  setScanFile(e.target.files[0] || null);
                  setScanError('');
                }}
                disabled={scanLoading}
                className="file-input"
              />
            </label>
            <span className="file-label">{scanFile ? scanFile.name : 'No file selected'}</span>
          </div>
        </div>

        <div className="scanner-actions-row">
          <button
            onClick={runScan}
            disabled={!scanFile || !targetList || scanLoading}
            className="scan-button"
          >
            {scanLoading ? 'Scanning...' : 'Scan Card'}
          </button>
          <span className="scanner-helper">Search scope: all TCGs</span>
        </div>

        {scanInfo && <div className="scan-info">{scanInfo}</div>}
        {scanError && <div className="scan-error">{scanError}</div>}
      </div>

      {scanResults.length > 0 && (
        <ScannerResults
          cards={scanResults}
          onSelectCard={handleSelectCard}
          onClose={closeScannerResults}
          targetList={targetList}
          lists={lists}
          isInList={isInList}
          addCardToList={addCardToList}
          removeCardFromList={removeCardFromList}
        />
      )}
    </div>
  );
}
