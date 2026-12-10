import Lenis from 'lenis';

// Subtle scroll inertia (wheel only — touch stays native). Lenis keeps native
// scroll semantics: keyboard, anchors, scrollbar and programmatic scrolls all
// keep working, and it defers to prefers-reduced-motion via the caller's gate.
type Stop = () => void;

export function startSmoothScroll(preference: MediaQueryList): Stop {
  if (preference.matches || typeof window === 'undefined') return () => {};
  const lenis = new Lenis({
    duration: 1.1,
    easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    anchors: true,
  });
  document.documentElement.classList.add('lenis-active');
  let id = requestAnimationFrame(function raf(time: number) {
    lenis.raf(time);
    id = requestAnimationFrame(raf);
  });
  return () => {
    cancelAnimationFrame(id);
    document.documentElement.classList.remove('lenis-active');
    lenis.destroy();
  };
}
