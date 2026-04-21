function BackToTop({ threshold = 400 }) {
  const { useState, useEffect, useCallback } = React;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    function onScroll() {
      setVisible((window.scrollY || document.documentElement.scrollTop || 0) > threshold);
    }
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [threshold]);

  const scrollTop = useCallback(() => {
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      window.scrollTo(0, 0);
    }
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      className="back-to-top"
      onClick={scrollTop}
      aria-label="Back to top"
      title="Back to top"
    >
      ↑
    </button>
  );
}

window.BackToTop = BackToTop;
