'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useVisual } from '../context/visual';
import { startScrollMotion } from '../utils/scroll-motion';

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
  useEffect(() => {
    if (editing || !('IntersectionObserver' in window) || !('MutationObserver' in window) || path.startsWith('/admin')) return;
    const root = document.getElementById('main-content');
    if (!root) return;
    return startScrollMotion(root, matchMedia('(prefers-reduced-motion: reduce)'), document.querySelector<HTMLElement>('footer.footer'));
  }, [path, editing]);
  return null;
}
