'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Copy } from '@/shared/components/copy';
import { EditableImage } from '@/shared/components/editable-image';
import { useOrderedGallery, useGalleryPhotos, AddGalleryPhoto, RemoveGalleryPhoto } from './gallery-photos';

// The gallery is an architectural space: artwork stays mounted on the wall.
// The existing CMS field, scope, and source IDs are intentionally unchanged.
export default function ArtFilm({ original, children }: { original: string[]; children: ReactNode }) {
  const { works, attrs } = useOrderedGallery(original);
  const { editing } = useGalleryPhotos();
  const viewport = useRef<HTMLDivElement>(null);
  const motion = useRef<{ step: (direction: number) => void; pause: (value: boolean) => void } | null>(null);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const rooms: string[][] = [];
  for (let i = 0; i < works.length;) {
    const size = rooms.length % 2 === 1 && works.length - i > 1 ? 2 : 1;
    rooms.push(works.slice(i, i + size));
    i += size;
  }

  const roomSignature = JSON.stringify(rooms);

  useEffect(() => {
    const root = viewport.current;
    if (editing || !root || rooms.length < 5) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const panels = Array.from(root.querySelectorAll<HTMLElement>('.gallery-wall-panel'));
    const angle = 30;
    const period = panels.length * angle;
    let yaw = 0, target = 0, velocity = 0, mouseShift = 0, shift = 0;
    let frame = 0, last = 0, visible = false, over = false, stopped = pausedRef.current;
    let pointer: number | null = null, startX = 0, startY = 0, lastX = 0, lastMove = 0, dragging = false;
    let idleUntil = 0;
    let radius = 1, perspective = 1, panelWidth = 1, panelHeight = 1, cx = 0, cy = 0;
    const mod = (n: number, m: number) => ((n % m) + m) % m;
    const draw = () => {
      for (let i = 0; i < panels.length; i++) {
        const a = mod(i * angle - yaw - shift + period / 2, period) - period / 2;
        const show = Math.abs(a) < 58;
        panels[i].style.visibility = show ? 'visible' : 'hidden';
        if (!show) continue;
        // Project each architectural plane independently. This avoids intersecting
        // compositor layers and near-plane clipping on mobile GPU implementations.
        const radians = a * Math.PI / 180, sin = Math.sin(radians), cos = Math.cos(radians);
        const depth = radius * cos - panelWidth * .5 * sin;
        const matrix = [
          (cx * sin + perspective * cos) / radius, cy * sin / radius, 0, sin / radius,
          0, perspective / radius, 0, 0,
          0, 0, 1, 0,
          (cx * depth + perspective * (-panelWidth * .5 * cos - radius * sin)) / radius,
          (cy * depth - perspective * panelHeight * .5) / radius, 0, depth / radius,
        ];
        panels[i].style.transform = `matrix3d(${matrix.join(',')})`;
      }
    };
    const tick = (now: number) => {
      frame = 0;
      if (!visible || reduced.matches || document.hidden) { last = 0; return; }
      const dt = Math.min(.045, last ? (now - last) / 1000 : 1 / 60);
      last = now;
      if (!dragging) {
        if (Math.abs(velocity) > .03) { target += velocity * dt; velocity *= Math.exp(-4.4 * dt); }
        else if (!stopped && !over && now > idleUntil && !root.contains(document.activeElement)) target += dt * 2.4;
      }
      yaw += (target - yaw) * (1 - Math.exp(-9 * dt));
      shift += (mouseShift - shift) * (1 - Math.exp(-5 * dt));
      // Keep the angle small during long sessions, without changing the view.
      if (Math.abs(yaw) > period * 5) { const offset = Math.trunc(yaw / period) * period; yaw -= offset; target -= offset; }
      draw();
      frame = requestAnimationFrame(tick);
    };
    const wake = () => { if (!frame && visible && !reduced.matches && !document.hidden) { last = 0; frame = requestAnimationFrame(tick); } };
    const measure = () => {
      if (reduced.matches) {
        root.removeAttribute('data-wall-ready');
        panels.forEach(panel => { panel.style.removeProperty('visibility'); panel.style.removeProperty('transform'); });
        cancelAnimationFrame(frame); frame = 0;
        return;
      }
      const width = root.clientWidth, height = root.clientHeight;
      if (!width || !height) return;
      panelWidth = width * (width < 600 ? .77 : .48);
      radius = panelWidth / (2 * Math.tan(Math.PI / 12));
      perspective = radius * .94;
      panelHeight = height * .76 / .94; cx = width / 2; cy = height * .44;
      root.style.setProperty('--wall-width', `${panelWidth + .5}px`);
      root.style.setProperty('--wall-height', `${panelHeight}px`);
      root.setAttribute('data-wall-ready', 'true');
      draw(); wake();
    };
    const step = (direction: number) => {
      if (reduced.matches) { root.scrollBy({ left: direction * root.clientWidth * .75, behavior: 'auto' }); return; }
      velocity = 0; target = Math.round(target / angle) * angle + direction * angle;
      idleUntil = performance.now() + 4500; wake();
    };
    motion.current = { step, pause(value) { stopped = value; idleUntil = performance.now() + 500; wake(); } };
    const enter = (event: PointerEvent) => { if (event.pointerType === 'mouse') over = true; };
    const leave = () => { over = false; mouseShift = 0; };
    const down = (event: PointerEvent) => {
      if (reduced.matches || !event.isPrimary || event.button !== 0) return;
      pointer = event.pointerId; startX = lastX = event.clientX; startY = event.clientY;
      lastMove = performance.now(); dragging = false; velocity = 0;
    };
    const move = (event: PointerEvent) => {
      if (reduced.matches) return;
      if (event.pointerType === 'mouse' && pointer === null) {
        mouseShift = stopped ? 0 : ((event.clientX - root.getBoundingClientRect().left) / root.clientWidth - .5) * 4;
      }
      if (pointer !== event.pointerId) return;
      const dx = event.clientX - startX, dy = event.clientY - startY;
      if (!dragging) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { pointer = null; return; }
        if (Math.abs(dx) < 7) return;
        dragging = true; root.setPointerCapture(event.pointerId); root.dataset.dragging = 'true';
        mouseShift = 0; lastX = startX; target = yaw;
      }
      const now = performance.now(), delta = (event.clientX - lastX) * .095;
      target += delta;
      velocity = Math.max(-45, Math.min(45, delta / Math.max(.012, (now - lastMove) / 1000)));
      lastX = event.clientX; lastMove = now;
    };
    const end = (event: PointerEvent) => {
      if (pointer !== event.pointerId) return;
      if (performance.now() - lastMove > 100 || event.type === 'pointercancel') velocity = 0;
      pointer = null; dragging = false; delete root.dataset.dragging;
      if (root.hasPointerCapture(event.pointerId)) root.releasePointerCapture(event.pointerId);
      idleUntil = performance.now() + 3000;
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); step(event.key === 'ArrowRight' ? 1 : -1); }
    };
    const observer = new IntersectionObserver(entries => { visible = entries[0].isIntersecting; if (visible) wake(); else { cancelAnimationFrame(frame); frame = 0; last = 0; } }, { threshold: .05 });
    observer.observe(root);
    const resize = new ResizeObserver(measure); resize.observe(root);
    reduced.addEventListener('change', measure);
    document.addEventListener('visibilitychange', wake);
    root.addEventListener('pointerenter', enter); root.addEventListener('pointerleave', leave);
    root.addEventListener('pointerdown', down); root.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
    root.addEventListener('keydown', keyboard);
    measure();
    return () => {
      cancelAnimationFrame(frame); observer.disconnect(); resize.disconnect();
      reduced.removeEventListener('change', measure); document.removeEventListener('visibilitychange', wake);
      root.removeEventListener('pointerenter', enter); root.removeEventListener('pointerleave', leave);
      root.removeEventListener('pointerdown', down); root.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
      root.removeEventListener('keydown', keyboard); root.removeAttribute('data-wall-ready');
      panels.forEach(panel => { panel.style.removeProperty('visibility'); panel.style.removeProperty('transform'); });
      motion.current = null;
    };
  }, [editing, rooms.length, roomSignature]);

  if (editing) return <>{children}<div className="discovery-edit-grid">{works.map((src, i) => <figure key={src} {...attrs(src)}><EditableImage field="app.page.image.15" src={src} alt={`Gallery image ${i + 1}`} sizes="(max-width: 900px) 45vw, 28vw" loading="lazy"/><figcaption><Copy id="app/page:21">{'SELECTED VISUAL / 0'}</Copy>{i + 1}</figcaption><RemoveGalleryPhoto src={src}/></figure>)}</div><AddGalleryPhoto/></>;

  return <div className="gallery-wall-experience">
    {children}
    {!!works.length && <>
      <div ref={viewport} className="gallery-wall-viewport" data-interactive={rooms.length >= 5 ? "true" : "false"} tabIndex={0} role="region" aria-label="Explore the exhibition. Drag or use the arrow keys to move through the gallery.">
        <div className="gallery-wall-world">
          {rooms.map((room, index) => <div key={room[0]} className="gallery-wall-panel" data-count={room.length}>
            <div className="gallery-wall-surface" aria-hidden="true"/>
            <div className="gallery-wall-artworks">{room.map(src => <figure key={src}><EditableImage field="app.page.image.15" src={src} alt={`Art and gallery scene ${works.indexOf(src) + 1}`} sizes="(max-width: 600px) 70vw, 40vw" loading={index < 3 || index >= rooms.length - 2 ? "eager" : "lazy"} draggable={false}/></figure>)}</div>
          </div>)}
        </div>
      </div>
      {rooms.length >= 5 && <div className="gallery-wall-controls">
        <span className="gallery-wall-note">Explore the exhibition <span aria-hidden="true">—</span> Drag to move</span>
        <div className="gallery-wall-actions">
          <button type="button" aria-label="Move gallery left" onClick={() => motion.current?.step(-1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6"/></svg></button>
          <button type="button" className="gallery-wall-pause" aria-label={paused ? 'Play gallery motion' : 'Pause gallery motion'} aria-pressed={paused} onClick={() => { const value = !paused; setPaused(value); pausedRef.current = value; motion.current?.pause(value); }}><svg viewBox="0 0 24 24" aria-hidden="true">{paused ? <path d="M9 5l11 7-11 7Z"/> : <path d="M9 5v14M15 5v14"/>}</svg></button>
          <button type="button" aria-label="Move gallery right" onClick={() => motion.current?.step(1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></button>
        </div>
      </div>}
    </>}
  </div>;
}
