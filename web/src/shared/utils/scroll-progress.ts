// Scroll-progress engine for cinematic choreography.
// Writes --sp (0→1) onto artistic nodes as they traverse the viewport; all CSS
// choreography derives from that one variable (masks, parallax, staggers), so
// scrolling upward reverses every effect naturally.
//
// Progressive enhancement: --sp defaults to 1 on :root, so without JS (or under
// prefers-reduced-motion) every section renders in its final state.
//
// Invariant: startScrollProgress() must run BEFORE startScrollMotion() so nodes
// carry [data-scrub] and are excluded from the WAAPI reveal engine.
export const SCRUB_SELECTOR = [
  '.v4-story',
  '.home-tour-invitation',
  '.salon-heading',
  '.salon-piece',
  '.salon-note',
  '.ed-photo',
  '.ed-immersive',
  '.ed-art-wall > figure',
  '.ed-service-image',
  '.v6-wall .v6-work',
  '.ve-extra-wall figure',
].join(',');

type Stop = () => void;

export function startScrollProgress(root: HTMLElement, preference: MediaQueryList): Stop {
  if (preference.matches || typeof window === 'undefined') return () => {};
  const nodes = new Set<HTMLElement>();
  let frame = 0;
  let disposed = false;

  const collect = () => {
    for (const el of root.querySelectorAll<HTMLElement>(SCRUB_SELECTOR)) {
      if (el.hasAttribute('data-scrub') || el.closest('[data-scrub]')) continue;
      el.setAttribute('data-scrub', '');
      nodes.add(el);
    }
  };

  const update = () => {
    frame = 0;
    if (disposed || preference.matches) return;
    const vh = window.innerHeight;
    for (const el of nodes) {
      if (!el.isConnected) {
        el.removeAttribute('data-scrub');
        el.style.removeProperty('--sp');
        nodes.delete(el);
        continue;
      }
      const box = el.getBoundingClientRect();
      let p = (vh - box.top) / (vh + box.height);
      if (p < 0) p = 0;
      else if (p > 1) p = 1;
      const q = Math.round(p * 200) / 200;
      const current = el.style.getPropertyValue('--sp');
      if (current === '' || Math.abs(Number(current) - q) > 0.004) {
        el.style.setProperty('--sp', String(q));
      }
    }
  };

  const schedule = () => {
    if (!frame && !disposed) frame = requestAnimationFrame(update);
  };
  const mutations = new MutationObserver(() => {
    collect();
    schedule();
  });
  mutations.observe(root, { childList: true, subtree: true });
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('load', schedule, { once: true });
  collect();
  update();

  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    mutations.disconnect();
    window.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('load', schedule);
    for (const el of nodes) {
      el.removeAttribute('data-scrub');
      el.style.removeProperty('--sp');
    }
    nodes.clear();
  };
}
