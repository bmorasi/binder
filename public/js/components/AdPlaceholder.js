function AdPlaceholder({ placement = '' }) {
  const adsConfig = window.APP_ADS || {};
  const planConfig = window.APP_PLAN || {};
  const plan = String(window.MIMIX_PLAN || 'free').toLowerCase();

  if (!adsConfig.enabled) return null;
  if (plan === 'premium') return null;

  const proPlanName = planConfig.proName || 'Pro';
  const slotId = adsConfig.slots?.[placement] || 'SLOT_PLACEHOLDER';

  return (
    <div
      style={{
        margin: '12px 0',
        padding: '10px 12px',
        borderRadius: 10,
        border: '1px dashed var(--border2)',
        background: 'var(--bg3)',
        color: 'var(--text3)',
        fontSize: 12,
      }}
    >
      <div style={{ fontWeight: 700, color: 'var(--text2)', marginBottom: 4 }}>Ad Placeholder</div>
      <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-7568526359080967"
            crossorigin="anonymous"></script>
        <ins class="adsbygoogle"
            style="display:block"
            data-ad-client="ca-pub-7568526359080967"
            data-ad-slot="2528669026"
            data-ad-format="auto"
            data-full-width-responsive="true">
                
            </ins>
        <script>
            (adsbygoogle = window.adsbygoogle || []).push({});
        </script>
      <div style={{ lineHeight: 1.45 }}>
        Placement: {placement || 'default'} • Slot: {slotId} • Hidden for {proPlanName}
      </div>
    </div>
  );
}