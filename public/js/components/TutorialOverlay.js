const _brand = () => window.APP_BRAND?.appName || 'the app';
const _brandCap = () => window.APP_BRAND?.appName || 'The app';

const TUTORIAL_STEPS = [
  {
    icon: '🃏',
    get title() { return `Welcome to ${_brand()}`; },
    get body() { return `${_brandCap()} is your all-in-one TCG collection manager — search cards, scan them with your camera, organise them into lists, and connect with friends. This quick tour covers the main features.`; },
  },
  {
    icon: '📦',
    title: 'Collection',
    body: 'The Collection tab is your home base. Create named lists (e.g. "Haves", "Wishlist") and add cards to them. Mark a list as a Wishlist to track cards you\'re hunting for, with priority levels.',
    tab: 'lists',
  },
  {
    icon: '🔍',
    title: 'Search',
    body: 'Search across MTG, Pokémon, Lorcana, Riftbound, and One Piece. Type a card name for a global search, or switch to Browse Sets to find every card in a specific set.',
    tab: 'search',
  },
  {
    icon: '📷',
    title: 'Scanner',
    get body() {
      const free = window.APP_PLAN?.freeScanLimit ?? 3;
      const pro = window.APP_PLAN?.proLabel || 'Pro';
      const proLimit = window.APP_PLAN?.proScanLimit ?? 30;
      return `Point your camera at a physical card and ${_brand()} will identify it automatically. Free accounts get ${free} scans per month — upgrade to ${pro} for ${proLimit}. After scanning, confirm the match and add it straight to a list.`;
    },
    tab: 'scanner',
  },
  {
    icon: '♦',
    title: 'Socials',
    body: 'Follow friends, browse their public collections, react to posts, and see what\'s happening in your network. You can share your own collection or profile with a shareable link.',
    tab: 'socials',
  },
  {
    icon: '⚙',
    title: 'Settings',
    body: 'Set a nickname, upload a profile picture, pick a colour theme, and link your account across devices. You can always replay this tour from Settings.',
    tab: 'settings',
  },
  {
    icon: '✓',
    title: 'You\'re all set!',
    body: 'Start by searching for a card you own or use the Scanner to scan one. Happy collecting!',
  },
];

const TUTORIAL_KEY = 'loot.tutorialDone';

function TutorialOverlay({ onClose, onNavigate }) {
  const [step, setStep] = React.useState(0);
  const current = TUTORIAL_STEPS[step];
  const isLast = step === TUTORIAL_STEPS.length - 1;

  function handleNext() {
    if (isLast) {
      finish();
    } else {
      const next = step + 1;
      setStep(next);
      if (TUTORIAL_STEPS[next].tab && typeof onNavigate === 'function') {
        onNavigate(TUTORIAL_STEPS[next].tab);
      }
    }
  }

  function handleBack() {
    const prev = step - 1;
    setStep(prev);
    if (TUTORIAL_STEPS[prev].tab && typeof onNavigate === 'function') {
      onNavigate(TUTORIAL_STEPS[prev].tab);
    }
  }

  function finish() {
    localStorage.setItem(TUTORIAL_KEY, '1');
    onClose();
  }

  return (
    <div
      className="overlay"
      style={{ zIndex: 9999 }}
      onClick={e => e.target === e.currentTarget && finish()}
    >
      <div className="modal" style={{ maxWidth: 480, width: '92%', padding: '28px 28px 24px' }}>

        {/* Step icon + title */}
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div style={{ fontSize: 40, lineHeight: 1, marginBottom: 10 }}>{current.icon}</div>
          <h2 style={{ margin: 0, fontSize: 20 }}>{current.title}</h2>
        </div>

        {/* Body */}
        <p style={{
          fontSize: 14,
          color: 'var(--text2)',
          lineHeight: 1.65,
          textAlign: 'center',
          margin: '0 0 24px',
        }}>
          {current.body}
        </p>

        {/* Progress dots */}
        <div style={{ display: 'flex', justifyContent: 'center', gap: 6, marginBottom: 22 }}>
          {TUTORIAL_STEPS.map((_, i) => (
            <div
              key={i}
              onClick={() => setStep(i)}
              style={{
                width: i === step ? 18 : 7,
                height: 7,
                borderRadius: 4,
                background: i === step ? 'var(--gold2)' : 'var(--border2)',
                cursor: 'pointer',
                transition: 'width .2s, background .2s',
              }}
            />
          ))}
        </div>

        {/* Buttons */}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center' }}>
          <button
            className="btn-cancel"
            style={{ marginRight: 'auto', opacity: 0.6 }}
            onClick={finish}
          >
            Skip
          </button>
          {step > 0 && (
            <button className="btn-cancel" onClick={handleBack}>Back</button>
          )}
          <button className="add-btn" onClick={handleNext}>
            {isLast ? 'Done' : 'Next →'}
          </button>
        </div>

      </div>
    </div>
  );
}
