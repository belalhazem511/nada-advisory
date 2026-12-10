'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useVisual } from '../context/visual';
import { startScrollMotion } from '../utils/scroll-motion';
import { startScrollProgress } from '../utils/scroll-progress';
import { startSmoothScroll } from '../utils/smooth-scroll';

// Progressive enhancement: never hide content that has already reached the viewport.
export default function MotionDirector() {
  const path = usePathname();
  const { editing } = useVisual();
  // Hybrid devices can report a mouse even when the visitor is using touch.
  useEffect(() => {
    const root = document.documentElement;
    const input = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || event.pointerType === 'pen') root.dataset.input = 'touch';
      else if (event.pointerType === 'mouse') delete root.dataset.input;
    };
    const mouseMove = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') delete root.dataset.input;
    };
    window.addEventListener('pointerdown', input, { passive: true });
    window.addEventListener('pointermove', mouseMove, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', input);
      window.removeEventListener('pointermove', mouseMove);
      delete root.dataset.input;
    };
  }, []);
  // Global edit-mode flag consumed by CSS to freeze choreography and transitions.
  useEffect(() => {
    const root = document.documentElement;
    if (editing) root.dataset.editing = '';
    else delete root.dataset.editing;
    return () => { delete root.dataset.editing; };
  }, [editing]);
  // Smooth wheel inertia; native touch and reduced motion stay untouched.
  useEffect(() => {
    if (editing || path.startsWith('/admin')) return;
    return startSmoothScroll(matchMedia('(prefers-reduced-motion: reduce)'));
  }, [editing, path]);
  useEffect(() => {
    if (editing || !('IntersectionObserver' in window) || !('MutationObserver' in window) || path.startsWith('/admin')) return;
    const root = document.getElementById('main-content');
    if (!root) return;
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    // Progress engine first: it stamps [data-scrub] so reveals skip those nodes.
    const stopProgress = startScrollProgress(root, preference);
    const stopMotion = startScrollMotion(root, preference, document.querySelector<HTMLElement>('footer.footer'));
    return () => { stopMotion(); stopProgress(); };
  }, [path, editing]);
  return null;
}
