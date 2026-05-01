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
  const brand = window.APP_BRAND || {};
  const plan = window.APP_PLAN || {};
  const supportEmail = brand.supportEmail || 'support@example.com';
  const proPlanName = plan.proName || 'Pro';
  const freePlanName = plan.freeName || 'Free';
  const proScanLimitMonthly = plan.proScanLimitMonthly || 30;
  const upgradeHref = `mailto:${supportEmail}?subject=${encodeURIComponent(`${proPlanName}%20Upgrade`)}`;

  const [scanFile, setScanFile] = useState(null);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scanInfo, setScanInfo] = useState(null);
  const [scanDetections, setScanDetections] = useState([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [cameraStream, setCameraStream] = useState(null);
  const [facingMode, setFacingMode] = useState('environment');
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  const [wipDismissed, setWipDismissed] = useState(false);

  const [scanPlan, setScanPlan] = useState('free');
  const [scansUsedToday, setScansUsedToday] = useState(0);
  const [scansLimit, setScansLimit] = useState(3);

  useEffect(() => {
    if (!CLIENT_ID) return;
    API.getUser(CLIENT_ID).then(data => {
      if (!data || data.error) return;
      setScanPlan(data.plan || 'free');
      setScansUsedToday(data.scansUsedToday || 0);
      setScansLimit(data.scansLimit || 3);
    }).catch(() => {});
  }, []);

  async function openCamera() {
    setCameraError('');
    setCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 1920 }, height: { ideal: 1080 } },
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
        video: { facingMode: next, width: { ideal: 1920 }, height: { ideal: 1080 } },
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
      setScanError('');
      closeCamera();
    }, 'image/jpeg', 0.92);
  }

  async function runScan() {
    if (!scanFile) {
      setScanError('Please select a card image');
      return;
    }
    setScanLoading(true);
    setScanError('');
    setScanInfo('Identifying cards…');

    try {
      const response = await API.scanCard(scanFile);
      if (response?.error === 'scan_limit_reached') {
        setScanError(`Scan limit reached. Upgrade to ${proPlanName} for more scans.`);
        setScanInfo(null);
        return;
      }
      const detections = Array.isArray(response?.detections) ? response.detections : [];
      if (!detections.length) {
        setScanError('No cards detected in that image.');
        setScanDetections([]);
      } else {
        setScanDetections(detections);
        setScansUsedToday(prev => Math.min(prev + 1, scansLimit));
      }
      setScanInfo(null);
    } catch (err) {
      setScanError(err.message || 'Failed to scan card');
    } finally {
      setScanLoading(false);
    }
  }

  function handleSelectCard(card) {
    onPreviewCard && onPreviewCard(card);
  }

  function closeScannerResults() {
    setScanDetections([]);
  }

  return (
    <div className="scanner-tab">
      {!wipDismissed && (
        <div style={{ background: 'var(--bg3)', border: '1px solid var(--border2)', borderRadius: 'var(--r)', padding: '10px 14px', marginBottom: 12, display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <span style={{ fontSize: 16, lineHeight: 1.4 }}>🚧</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--gold2)', marginBottom: 2 }}>Work in Progress</div>
            <div style={{ fontSize: 12, color: 'var(--text2)', lineHeight: 1.5 }}>The scanner is a placeholder — results are mocked for testing. Real AI card detection is coming soon.</div>
          </div>
          <button type="button" onClick={() => setWipDismissed(true)} style={{ background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer', fontSize: 16, lineHeight: 1, padding: '0 2px', flexShrink: 0 }} title="Dismiss">✕</button>
        </div>
      )}
      <div className="scanner-shell">
        <div className="scanner-hero">
          <p className="scanner-kicker">AI Vision Scanner</p>
          <h2>Scan Any Card Across All TCGs</h2>
          <p className="scanner-description">Upload one photo — including multiple cards at once. AI vision identifies every card and searches all supported games.</p>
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
                    setScanError('');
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
                      setScanError('');
                    }}
                    disabled={scanLoading}
                    className="file-input"
                  />
                </label>
              )}
            </div>
            <span className="file-label">{scanFile ? scanFile.name : 'No file selected'}</span>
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

        <AdPlaceholder placement="scannerTop" />

        {scansUsedToday >= scansLimit && (
          <div style={{ marginTop: 8, background: 'var(--bg3)', border: '1px solid var(--border2)', borderRadius: 'var(--r)', padding: '10px 14px', textAlign: 'center' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--gold2)', marginBottom: 4 }}>Daily limit reached</div>
            <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 8 }}>{freePlanName} accounts get {scansLimit} scans for this period. Upgrade to {proPlanName} for up to {proScanLimitMonthly} scans per month.</div>
            <a href={upgradeHref} style={{ fontSize: 12, color: 'var(--gold2)', fontWeight: 600, textDecoration: 'underline' }}>Contact us to upgrade →</a>
          </div>
        )}

        {scanInfo && <div className="scan-info">{scanInfo}</div>}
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
          <div className="modal" style={{ width: 'min(560px, 95vw)', padding: 0, overflow: 'hidden' }}>
            <div style={{ position: 'relative', background: '#000', aspectRatio: '16/9', width: '100%' }}>
              <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
              <canvas ref={canvasRef} style={{ display: 'none' }} />
              {cameraError && (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,.7)', color: '#f66', fontSize: 14, padding: 16, textAlign: 'center' }}>
                  {cameraError}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, padding: '12px 16px', background: 'var(--bg2)', justifyContent: 'space-between', alignItems: 'center' }}>
              <button type="button" className="btn-cancel" onClick={closeCamera}>Cancel</button>
              <button type="button" className="scanner-upload-btn" onClick={flipCamera} title="Flip camera" style={{ padding: '8px 12px' }}>🔄 Flip</button>
              <button type="button" className="scan-button" onClick={captureFrame} disabled={!!cameraError}>📸 Capture</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
