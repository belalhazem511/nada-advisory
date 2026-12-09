'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Copy } from '@/shared/components/copy';
import { EditableImage } from '@/shared/components/editable-image';
import { useOrderedGallery, useGalleryPhotos, AddGalleryPhoto, RemoveGalleryPhoto } from './gallery-photos';

// The public composition is a continuous film, not a set of selectable products.
// Original source IDs, gallery scope and image field stay unchanged for the CMS.
export default function ArtFilm({ original, children }: { original: string[]; children: ReactNode }) {
  const { works, attrs } = useOrderedGallery(original);
  const { editing } = useGalleryPhotos();
  const runway = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const scenes = Array.from({ length: Math.ceil(works.length / 3) }, (_, i) => works.slice(i * 3, i * 3 + 3));

  useEffect(() => {
    if (editing || !works.length) return;
    const root = runway.current, pin = stage.current, windowEl = viewport.current, strip = track.current;
    if (!root || !pin || !windowEl || !strip) return;
    const media = matchMedia('(min-width: 901px) and (min-height: 640px) and (prefers-reduced-motion: no-preference)');
    const header = document.querySelector<HTMLElement>('.header');
    let frame = 0, distance = 0, travel = 0, top = 0;
    let enabled = false;
    let shots: { node: HTMLElement; center: number }[] = [];
    const draw = () => {
      frame = 0;
      if (!enabled) return;
      const progress = travel ? Math.min(1, Math.max(0, (top - root.getBoundingClientRect().top) / travel)) : 0;
      const x = distance * progress;
      strip.style.transform = `translate3d(${-x}px,0,0)`;
      // A restrained internal pan gives the continuous strip a cinematic feel.
      const center = x + windowEl.clientWidth / 2;
      for (const shot of shots) {
        const pan = Math.max(-1, Math.min(1, (shot.center - center) / windowEl.clientWidth)) * 2;
        shot.node.style.setProperty('--film-pan', `${pan.toFixed(2)}%`);
      }
    };
    const requestDraw = () => { if (!frame) frame = requestAnimationFrame(draw); };
    const clear = () => {
      enabled = false;
      root.removeAttribute('data-film-motion');
      root.style.removeProperty('--film-travel');
      root.style.removeProperty('--film-top');
      strip.style.removeProperty('transform');
      for (const shot of shots) shot.node.style.removeProperty('--film-pan');
      shots = [];
    };
    const measure = () => {
      if (!media.matches) { clear(); return; }
      top = Math.ceil(header?.getBoundingClientRect().height ?? 82) + 12;
      root.style.setProperty('--film-top', `${top}px`);
      root.setAttribute('data-film-motion', 'true');
      distance = Math.max(0, strip.scrollWidth - windowEl.clientWidth);
      // Do not pin when all content fits or when the viewport is too short.
      if (distance < 2 || pin.offsetHeight + top > window.innerHeight - 10) { clear(); return; }
      shots = Array.from(strip.querySelectorAll<HTMLElement>('.art-film-scene'), node => ({ node, center: node.offsetLeft + node.offsetWidth / 2 }));
      travel = Math.max(320, distance * .73);
      root.style.setProperty('--film-travel', `${travel}px`);
      enabled = true;
      requestDraw();
    };
    // Resize only on viewport/header changes; observing the runway itself would loop.
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(windowEl);
    if (header) observer?.observe(header);
    window.addEventListener('resize', measure, { passive: true });
    window.addEventListener('scroll', requestDraw, { passive: true });
    media.addEventListener('change', measure);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', requestDraw);
      media.removeEventListener('change', measure);
      clear();
    };
  }, [editing, works.length]);

  if (editing) return <>{children}<div className="discovery-edit-grid">{works.map((src, i) => <figure key={src} {...attrs(src)}><EditableImage field="app.page.image.15" src={src} alt={`Art film image ${i + 1}`} sizes="(max-width: 900px) 45vw, 28vw" loading="lazy"/><figcaption><Copy id="app/page:21">{'SELECTED VISUAL / 0'}</Copy>{i + 1}</figcaption><RemoveGalleryPhoto src={src}/></figure>)}</div><AddGalleryPhoto/></>;

  return <div ref={runway} className="art-film-runway">
    <div ref={stage} className="art-film-stage">
      {children}
      {!!works.length && <div ref={viewport} className="art-film-window" role="region" aria-label="A visual journey through art">
        <div ref={track} className="art-film-strip">
          {scenes.map((scene, i) => <div key={scene[0]} className="art-film-scene" data-count={scene.length} data-composition={i % 2 ? 'reverse' : 'forward'}>
            {scene.map((src, j) => <figure key={src} className="art-film-shot"><EditableImage field="app.page.image.15" src={src} alt={`Art and gallery scene ${i * 3 + j + 1}`} sizes="(max-width: 600px) 100vw, (max-width: 900px) 60vw, 52vw" loading={i < 2 ? 'eager' : 'lazy'}/></figure>)}
          </div>)}
        </div>
      </div>}
    </div>
  </div>;
}
