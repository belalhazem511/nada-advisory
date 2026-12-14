import Lenis from 'lenis';

// Subtle scroll inertia (wheel only — touch stays native). Lenis keeps native
// scroll semantics: keyboard, anchors, scrollbar and programmatic scrolls all
// keep working, and it defers to prefers-reduced-motion via the caller's gate.
type Stop = () => void;

export function startSmoothScroll(preference: MediaQueryList): Stop {
  if (typeof window === 'undefined') return () => {};
  let lenis: Lenis | undefined;
  let id: number | undefined;
  const stop = () => {
    if (id !== undefined) cancelAnimationFrame(id);
    id = undefined;
    lenis?.destroy();
    lenis = undefined;
    document.documentElement.classList.remove('lenis-active');
  };
  const start = () => {
    if (preference.matches || lenis) return;
    lenis = new Lenis({
      duration: 1.1,
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      anchors: true,
    });
    document.documentElement.classList.add('lenis-active');
    const raf = (time: number) => {
      if (!lenis) return;
      lenis.raf(time);
      id = requestAnimationFrame(raf);
    };
    id = requestAnimationFrame(raf);
  };
  const onPreferenceChange = () => {
    if (preference.matches) stop();
    else start();
  };
  preference.addEventListener('change', onPreferenceChange);
  start();
  return () => {
    preference.removeEventListener('change', onPreferenceChange);
    stop();
  };
}
