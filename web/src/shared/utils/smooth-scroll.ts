import Lenis from 'lenis';

// Subtle scroll inertia (wheel only — touch stays native). Lenis keeps native
// scroll semantics: keyboard, anchors, scrollbar and programmatic scrolls all
// keep working, and it defers to prefers-reduced-motion via the caller's gate.
type Stop = () => void;

let activeLenis: Lenis | undefined;

export function scrollToSection(id: string, fallbackEl?: Element | null): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const target = (id ? document.getElementById(id) : null) ?? (fallbackEl instanceof HTMLElement ? fallbackEl : null);
  if (!target) return false;
  const headerHeight = document.querySelector<HTMLElement>('.header')?.getBoundingClientRect().height ?? 0;
  const scrollMargin = Number.parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
  const offset = Math.max(headerHeight, scrollMargin);
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (activeLenis && !reduced) {
    // Lenis already subtracts CSS scroll-margin-top; only add the delta if the sticky header is taller.
    activeLenis.scrollTo(target, { offset: -Math.max(0, headerHeight - scrollMargin) });
  } else {
    const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - offset);
    window.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' });
  }
  if (target.id && window.location.hash !== `#${target.id}`) {
    window.history.replaceState(null, '', `#${target.id}`);
  }
  return true;
}

export function startSmoothScroll(preference: MediaQueryList): Stop {
  if (typeof window === 'undefined') return () => {};
  let lenis: Lenis | undefined;
  let id: number | undefined;
  const stop = () => {
    if (id !== undefined) cancelAnimationFrame(id);
    id = undefined;
    if (activeLenis === lenis) activeLenis = undefined;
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
    activeLenis = lenis;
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
