// Capture-time only: shrink image payloads so the self-contained snapshot fits the 4MB cap.
// Must run AFTER React hydration, which rewrites img src/srcset from the RSC payload.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // Give hydration + priority preloads time to settle.
  await wait(2200);
  // Image preload links carry multi-variant imageSrcSet lists.
  document.querySelectorAll('link[rel="preload"][as="image"]').forEach((l) => l.remove());
  document.querySelectorAll('img').forEach((img) => {
    // Drop the inactive theme variant of the logo (hidden via CSS).
    try {
      if (getComputedStyle(img).display === 'none') {
        img.remove();
        return;
      }
    } catch {}
    try {
      let url = new URL(img.currentSrc || img.src, location.origin);
      if (url.origin !== location.origin) return;
      const lazy = img.loading === 'lazy';
      if (url.pathname !== '/_next/image' && /\.(webp|png|jpe?g|avif|gif)$/i.test(url.pathname)) {
        // Route raw local images through the optimizer at a small width.
        url = new URL('/_next/image', location.origin);
        url.searchParams.set('w', lazy ? '384' : '640');
        url.searchParams.set('q', '75');
        const src = new URL(img.getAttribute('src') || '', location.origin);
        url.searchParams.set('url', src.pathname);
      } else if (url.pathname === '/_next/image') {
        url.searchParams.set('w', lazy ? '384' : '640');
        url.searchParams.set('q', '75');
      } else {
        return;
      }
      img.removeAttribute('srcset');
      img.removeAttribute('sizes');
      img.src = url.toString();
    } catch {}
  });
  document.querySelectorAll('source[srcset]').forEach((s) => s.remove());
})();
