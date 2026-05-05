function ScannerTab({
  targetList,
  setTargetList,
  lists,
  setManualLists,
  isInList,
  addCardToList,
  removeCardFromList,
  onPreviewCard,
  scanTask,
  onStartScan,
  onClearScanResults,
}) {
  const brand = window.APP_BRAND || {};
  const plan = window.APP_PLAN || {};
  const supportEmail = brand.supportEmail || 'support@example.com';
  const proPlanName = plan.proName || 'Pro';
  const freePlanName = plan.freeName || 'Free';
  const proScanLimitMonthly = plan.proScanLimitMonthly || 30;
  const upgradeHref = `mailto:${supportEmail}?subject=${encodeURIComponent(`${proPlanName}%20Upgrade`)}`;

  const [scanFile, setScanFile] = useState(null);
  const [scanValidationError, setScanValidationError] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [cameraStream, setCameraStream] = useState(null);
  const [facingMode, setFacingMode] = useState('environment');
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  
  const [scanPlan, setScanPlan] = useState('free');
  const [scansUsedToday, setScansUsedToday] = useState(0);
  const [scansLimit, setScansLimit] = useState(3);
  const [lastCompletedScanId, setLastCompletedScanId] = useState(0);

  const scanStatus = scanTask?.status || 'idle';
  const scanLoading = scanStatus === 'running' || scanStatus === 'processing';
  const scanProgress = Number.isFinite(scanTask?.progress) ? scanTask.progress : 0;
  const scanInfo = scanLoading ? (scanTask?.message || 'Scanning...') : null;
  const scanError = scanValidationError || (scanStatus === 'error' ? (scanTask?.error || '') : '');
  const scanDetections = Array.isArray(scanTask?.detections) ? scanTask.detections : [];

  useEffect(() => {
    if (!CLIENT_ID) return;
    API.getUser(CLIENT_ID).then(data => {
      if (!data || data.error) return;
      setScanPlan(data.plan || 'free');
      setScansUsedToday(data.scansUsedToday || 0);
      setScansLimit(data.scansLimit || 3);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (scanStatus !== 'complete') return;
    if (!scanTask?.id || scanTask.id === lastCompletedScanId) return;
    setLastCompletedScanId(scanTask.id);
    // Only count the scan against the limit if at least one result met the confidence threshold.
    // The server also refunds the use when no high-confidence results are found.
    if ((scanTask.bestConfidence || 0) >= 0.75) {
      setScansUsedToday(prev => Math.min(prev + 1, scansLimit));
    }
  }, [scanStatus, scanTask, lastCompletedScanId, scansLimit]);

  async function openCamera() {
    setCameraError('');
    setCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 1080 }, height: { ideal: 1920 } },
      });
      setCameraStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
    } catch (err) {
      setCameraError('Camera access denied or unavailable.');
    }
  }

  function closeCamera() {
    if (cameraStream) {
      cameraStream.getTracks().forEach(t => t.stop());
      setCameraStream(null);
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOpen(false);
    setCameraError('');
  }

  useEffect(() => {
    if (cameraOpen && cameraStream && videoRef.current) {
      videoRef.current.srcObject = cameraStream;
      videoRef.current.play();
    }
  }, [cameraOpen, cameraStream]);

  useEffect(() => {
    return () => {
      if (cameraStream) cameraStream.getTracks().forEach(t => t.stop());
    };
  }, [cameraStream]);

  async function flipCamera() {
    if (cameraStream) cameraStream.getTracks().forEach(t => t.stop());
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: next, width: { ideal: 1080 }, height: { ideal: 1920 } },
      });
      setCameraStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
    } catch (err) {
      setCameraError('Could not switch camera.');
    }
  }

  function captureFrame() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    canvas.getContext('2d').drawImage(video, 0, 0);
    canvas.toBlob(blob => {
      if (!blob) return;
      const file = new File([blob], 'camera-capture.jpg', { type: 'image/jpeg' });
      setScanFile(file);
      setScanValidationError('');
      closeCamera();
    }, 'image/jpeg', 0.92);
  }

  async function runScan() {
    if (!scanFile) {
      setScanValidationError('Please select a card image');
      return;
    }
    setScanValidationError('');
    if (typeof onStartScan === 'function') {
      await onStartScan(scanFile, { lang: 'EN' });
    }
  }

  function handleSelectCard(card) {
    onPreviewCard && onPreviewCard(card);
  }

  function closeScannerResults() {
    if (typeof onClearScanResults === 'function') onClearScanResults();
  }

  return (
    <div className="scanner-tab">
      <div className="scanner-shell">
        <div className="scanner-hero">
          <p className="scanner-kicker">AI Vision Scanner</p>
          <h2>Scan Any Card Across All TCGs</h2>
          <p className="scanner-description">Upload one photo - including multiple cards at once. AI vision identifies every card and searches all supported games.</p>
        </div>

        <div className="scanner-controls-grid">
          <div className="scanner-field scanner-upload-field">
            <label>Card image</label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <label className="scanner-upload-btn">
                📂 Choose Image
                <input
                  type="file"
                  accept="image/*"
                  onChange={e => {
                    setScanFile(e.target.files[0] || null);
                    setScanValidationError('');
                  }}
                  disabled={scanLoading}
                  className="file-input"
                />
              </label>
              {navigator.mediaDevices?.getUserMedia ? (
                <button
                  type="button"
                  className="scanner-upload-btn"
                  onClick={openCamera}
                  disabled={scanLoading}
                >
                  📷 Use Camera
                </button>
              ) : (
                <label className="scanner-upload-btn">
                  📷 Take Photo
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={e => {
                      setScanFile(e.target.files[0] || null);
                      setScanValidationError('');
                    }}
                    disabled={scanLoading}
                    className="file-input"
                  />
                </label>
              )}
            </div>
            <span className="file-label">{scanFile ? scanFile.name : (scanLoading ? (scanTask?.fileName || 'Uploading image...') : 'No file selected')}</span>
          </div>
        </div>

        {scanPlan === 'free' && (
          <div style={{ marginTop: 8, marginBottom: 4 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <span style={{ fontSize: 12, color: 'var(--text2)' }}>
                {scansUsedToday} / {scansLimit} scans used today
              </span>
              {scansUsedToday >= scansLimit && (
                <span style={{ fontSize: 12, color: 'var(--gold2)', fontWeight: 600 }}>Limit reached</span>
              )}
            </div>
            <div style={{ height: 4, borderRadius: 2, background: 'var(--bg3)', overflow: 'hidden' }}>
              <div style={{ height: '100%', borderRadius: 2, background: scansUsedToday >= scansLimit ? 'var(--red, #e55)' : 'var(--gold2)', width: `${Math.min(100, (scansUsedToday / scansLimit) * 100)}%`, transition: 'width 0.3s' }} />
            </div>
          </div>
        )}

        <div className="scanner-actions-row">
          <button
            onClick={runScan}
            disabled={!scanFile || scanLoading || scansUsedToday >= scansLimit}
            className="scan-button"
          >
            {scanLoading ? 'Scanning...' : 'Scan Card'}
          </button>
        </div>

        {(scanLoading || scanStatus === 'complete') && (
          <div className="scan-progress-wrap" aria-live="polite">
            <div className="scan-progress-head">
              <span>{scanLoading ? (scanTask?.message || 'Scanning...') : 'Scan complete'}</span>
              <span>{Math.round(Math.max(0, Math.min(100, scanProgress)))}%</span>
            </div>
            <div className="scan-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.max(0, Math.min(100, scanProgress)))}>
              <div className="scan-progress-fill" style={{ width: `${Math.max(0, Math.min(100, scanProgress))}%` }} />
            </div>
          </div>
        )}

        <AdPlaceholder placement="scannerTop" />

        {scansUsedToday >= scansLimit && (
          <div style={{ marginTop: 8, background: 'var(--bg3)', border: '1px solid var(--border2)', borderRadius: 'var(--r)', padding: '10px 14px', textAlign: 'center' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--gold2)', marginBottom: 4 }}>Daily limit reached</div>
            <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 8 }}>{freePlanName} accounts get {scansLimit} scans for this period. Upgrade to {proPlanName} for up to {proScanLimitMonthly} scans per month.</div>
            <a href={upgradeHref} style={{ fontSize: 12, color: 'var(--gold2)', fontWeight: 600, textDecoration: 'underline' }}>Contact us to upgrade -&gt;</a>
          </div>
        )}

        {scanInfo && <div className="scan-info">{scanInfo} You can switch tabs and come back without losing this scan.</div>}
        {scanError && <div className="scan-error">{scanError}</div>}
      </div>

      {scanDetections.length > 0 && (
        <>
          <ScannerResults
            detections={scanDetections}
            onSelectCard={handleSelectCard}
            onClose={closeScannerResults}
            targetList={targetList}
            lists={lists}
            isInList={isInList}
            addCardToList={addCardToList}
            removeCardFromList={removeCardFromList}
          />
          <AdPlaceholder placement="scannerBottom" />
        </>
      )}

      {cameraOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && closeCamera()}>
          <div className="modal" style={{ width: 'min(420px, 92vw)', padding: 0, overflow: 'hidden' }}>
            <div style={{ position: 'relative', background: '#000', aspectRatio: '3 / 4', width: '100%' }}>
              <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
              <canvas ref={canvasRef} style={{ display: 'none' }} />
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                <div style={{ width: '72%', maxWidth: 300, aspectRatio: '2.5 / 3.5', border: '2px dashed rgba(255, 215, 0, 0.95)', borderRadius: 12, boxShadow: '0 0 0 9999px rgba(0,0,0,0.22)', position: 'relative' }}>
                  <div style={{ position: 'absolute', top: -26, left: '50%', transform: 'translateX(-50%)', whiteSpace: 'nowrap', fontSize: 12, fontWeight: 700, color: '#ffe07a', textShadow: '0 1px 2px rgba(0,0,0,0.7)' }}>
                    Align one card inside this frame
                  </div>
                </div>
              </div>
              {cameraError && (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,.7)', color: '#f66', fontSize: 14, padding: 16, textAlign: 'center' }}>
                  {cameraError}
                </div>
              )}
            </div>
            <div style={{ padding: '10px 16px', background: 'var(--bg2)', borderTop: '1px solid var(--border2)' }}>
              <div style={{ marginBottom: 8, fontSize: 12, color: 'var(--text2)' }}>
                Tip: Keep the card fully visible and avoid glare or shadows.
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
                <button type="button" className="btn-cancel" onClick={closeCamera}>Cancel</button>
                <button type="button" className="scanner-upload-btn" onClick={flipCamera} title="Flip camera" style={{ padding: '8px 12px' }}>🔄 Flip</button>
                <button type="button" className="scan-button" onClick={captureFrame} disabled={!!cameraError}>📸 Capture</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
