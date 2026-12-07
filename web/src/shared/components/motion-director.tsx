'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useVisual } from '../context/visual';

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
    if (editing || !('IntersectionObserver' in window)) return;
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    if (preference.matches) return;
    const selector = '[data-reveal], .detail-list article, .subhero, .contact-panel';
    const root = document.getElementById('main-content');
    if (!root) return;
    const pending = new Set<HTMLElement>();
    const reveal = (node: HTMLElement) => {
      node.classList.add('revealed');
      observer.unobserve(node);
      pending.delete(node);
    };
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) reveal(entry.target as HTMLElement);
    }, { threshold: 0, rootMargin: '0px 0px -4% 0px' });
    const prepare = () => {
      for (const node of root.querySelectorAll<HTMLElement>(selector)) {
        if (node.classList.contains('revealed') || pending.has(node) || node.parentElement?.closest(selector)) continue;
        const bounds = node.getBoundingClientRect();
        if (bounds.top <= window.innerHeight + 40 || bounds.height === 0 || node.contains(document.activeElement)) {
          node.classList.add('revealed');
          continue;
        }
        node.classList.add('motion-ready');
        pending.add(node);
        observer.observe(node);
      }
    };
    const focus = (event: FocusEvent) => {
      for (const node of pending) if (node.contains(event.target as Node)) reveal(node);
    };
    const motionChange = () => {
      if (preference.matches) for (const node of pending) reveal(node);
    };
    prepare();
    root.addEventListener('focusin', focus);
    preference.addEventListener('change', motionChange);
    return () => {
      observer.disconnect();
      root.removeEventListener('focusin', focus);
      preference.removeEventListener('change', motionChange);
      for (const node of pending) node.classList.remove('motion-ready');
      pending.clear();
    };
  }, [path, editing]);
  return null;
}
