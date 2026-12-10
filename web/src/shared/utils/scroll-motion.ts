// Public-facing editorial motion. Reveals are once-per-node, tracked in a
// session-wide WeakSet so persistent chrome (footer) never re-fades when the
// visitor navigates between routes or toggles edit mode.
//
// Invariant: startScrollProgress() runs first, so choreographed nodes already
// carry [data-scrub] and are skipped here (see excluded below).
const groups = [
  '.salon-heading > div > *, .salon-heading > p, .salon-note, .salon-end',
  '.v4-story-glass > *, .v4-services .v4-section-title > *, .v4-rooms',
  '.v6-interlude-label, .v6-wall .v6-work, .v6-wall-title > *, .ve-extra-wall > figure',
  '.discovery-section .art-film-title > *, .gallery-wall-controls',
  '.home-tour-invitation .v4-tour-glass > *',
  '.public-review-window > .eyebrow, .public-review-window > h2, .public-review-window > p, .public-review-window > .review-carousel, .v13-leave-review, .v13-contact-ending > div > *',
  '.ed-hero .ed-kicker, .ed-hero-copy > h1, .ed-hero-copy > h2, .ed-hero-copy > p, .ed-hero-copy > .ed-discover, .ed-hero-art',
  '.ed-statement > *, .ed-copy > *, .ed-photo, .ed-service-image, .ed-service-index > a, .ed-immersive .ed-glass > *, .ed-end > *',
  '.ed-tour-title > *, .ed-tour-hero .ed-glass > *, .ed-form-intro > *, .ed-form-panel',
  '.ed-review-form',
  '.ed-contact-copy > *, .ed-collection-title > *, .ed-art-wall > figure, .ed-interests > .eyebrow, .ed-interests > h2, .ed-interests > div > p',
  '.footer-top, .footer-bottom',
];
const specific = groups.join(',');
const excluded = 'dialog, .ve-modal, .ve-block-edit, .gallery-wall-viewport, .review-deck-stage, .v4-entrance, .ve-section-tools, .ve-order-control, .ve-gallery-actions, [data-scrub]';
// Session-wide: nodes revealed once stay revealed across route changes and
// edit-mode toggles (the WeakSet lets replaced DOM garbage-collect naturally).
const seen = new WeakSet<HTMLElement>();
export function startScrollMotion(root: HTMLElement, preference: MediaQueryList, footer?: HTMLElement | null) {
  const pending = new Set<HTMLElement>();
  const running = new Map<HTMLElement, Animation>();
  const scopes = footer ? [root, footer] : [root];
  let observer: IntersectionObserver | undefined;
  let frame = 0;
  let disposed = false;
  const stop = () => {
    observer?.disconnect(); observer = undefined; pending.clear();
    for (const animation of running.values()) animation.cancel();
    running.clear();
  };
  const finish = (node: HTMLElement) => {
    pending.delete(node); observer?.unobserve(node); seen.add(node);
    running.get(node)?.cancel(); running.delete(node);
  };
  const reveal = (node: HTMLElement, delay = 0) => {
    if (preference.matches || !node.isConnected || node.contains(document.activeElement) || typeof node.animate !== 'function') {
      finish(node);
      return;
    }
    const box = node.getBoundingClientRect();
    // Zero-box or fully-above nodes stay pending (not "seen") so a later
    // intersection or resize can still reveal them.
    if (!box.width || !box.height || box.bottom < 0) return;
    finish(node);
    // Avoid a hard flash for content that was already on screen when hydration completed.
    const alreadyVisible = box.top < innerHeight * .83;
    const opacity = Number(getComputedStyle(node).opacity);
    const animation = node.animate([
      {opacity: opacity * (alreadyVisible ? .76 : .18), translate: `0 ${alreadyVisible ? 8 : 18}px`},
      {opacity, translate: '0 0px'},
    ], {duration: 680, delay, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'backwards'});
    running.set(node, animation);
    const clear = () => { if (running.get(node) === animation) running.delete(node); };
    animation.onfinish = clear; animation.oncancel = clear;
  };
  const scan = () => {
    frame = 0;
    if (disposed || preference.matches) return;
    if (!observer) observer = new IntersectionObserver(entries => {
      // Stagger siblings that arrive together: typography unfolds line by line.
      const order = new Map<Element, number>();
      for (const entry of entries) {
        if (!entry.isIntersecting || !pending.has(entry.target as HTMLElement)) continue;
        const parent = entry.target.parentElement;
        const index = parent ? (order.get(parent) ?? 0) : 0;
        if (parent) order.set(parent, index + 1);
        reveal(entry.target as HTMLElement, Math.min(index, 5) * 65);
      }
    }, {threshold: 0, rootMargin: '0px 0px -2% 0px'});
    for (const node of pending) if (!node.isConnected || !scopes.some(scope => scope.contains(node))) { observer.unobserve(node); pending.delete(node); }
    for (const scope of scopes) for (const node of scope.querySelectorAll<HTMLElement>(`${specific}, [data-reveal]`)) {
      if (seen.has(node) || pending.has(node) || node.closest(excluded)) continue;
      // Prefer explicit children to a large wrapper, and never animate two ancestors at once.
      if (node.parentElement?.closest(specific)) continue;
      if (!node.matches(specific) && (node.querySelector(specific) || node.parentElement?.closest('[data-reveal]'))) continue;
      if (!node.getClientRects().length || node.getBoundingClientRect().height === 0) continue;
      pending.add(node); observer.observe(node);
    }
  };
  const schedule = () => { if (!frame && !disposed) frame = requestAnimationFrame(scan); };
  const focus = (event: FocusEvent) => {
    for (const node of pending) if (node.contains(event.target as Node)) finish(node);
    for (const node of running.keys()) if (node.contains(event.target as Node)) finish(node);
  };
  const change = () => { if (preference.matches) stop(); else schedule(); };
  // Observe newly loaded reviews, CMS images and inserted/reordered blocks.
  const mutations = new MutationObserver(schedule);
  for (const scope of scopes) { mutations.observe(scope, {childList: true, subtree: true}); scope.addEventListener('focusin', focus); }
  preference.addEventListener('change', change);
  schedule();
  return () => {
    disposed = true; cancelAnimationFrame(frame); mutations.disconnect(); stop();
    for (const scope of scopes) scope.removeEventListener('focusin', focus);
    preference.removeEventListener('change', change);
  };
}
