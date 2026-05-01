function AdPlaceholder({ placement = '' }) {
  const adsConfig = window.APP_ADS || {};
  const planConfig = window.APP_PLAN || {};
  const plan = String(window.LOOT_PLAN || 'free').toLowerCase();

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
      <div style={{ lineHeight: 1.45 }}>
        Placement: {placement || 'default'} • Slot: {slotId} • Hidden for {proPlanName}
      </div>
    </div>
  );
}