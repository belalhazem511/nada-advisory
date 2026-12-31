'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { useVisual } from '@/shared/context/visual';
import { moveItem } from '@/shared/utils/editor-order';
import { Grip, Arrow } from './icons';

type Selection = { group: string; id: string; items: string[]; x: number; y: number };
const selector = '[data-ve-order-group][data-ve-order-id]';

function read(el: HTMLElement): Selection | null {
  const group = el.dataset.veOrderGroup;
  const id = el.dataset.veOrderId;
  if (!group || id === undefined || el.closest('[inert],dialog')) return null;
  const reorderActive = document.documentElement.dataset.veReorderMode === 'true';
  const isNavOrInteractive =
    el.matches('a,button,label,summary') || Boolean(el.closest('header,nav,footer,a,button'));
  // Never cover clickable links or navigation items with a drag grip unless Move items mode is active.
  if (isNavOrInteractive && !reorderActive) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight) return null;
  try {
    const items = JSON.parse(el.dataset.veOrderItems ?? '[]') as string[];
    if (!items.includes(id)) return null;
    const x = Math.max(4, Math.min(innerWidth - 38, r.left));
    const y = isNavOrInteractive
      ? Math.max(4, Math.min(innerHeight - 38, r.top >= 40 ? r.top - 36 : r.bottom + 4))
      : Math.max(4, Math.min(innerHeight - 38, r.top + 2));
    return { group, id, items, x, y };
  } catch {
    return null;
  }
}

export function OrderEditor() {
  const { admin, editing, save } = useVisual();
  const path = usePathname();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const drag = useRef<Selection | null>(null);
  const current = useRef<HTMLElement | null>(null);
  const enabled = admin && editing && !path.startsWith('/admin');

  async function move(s: Selection, to: string) {
    if (busy || s.id === to || !s.items.includes(to)) return;
    setBusy(true);
    setError('');
    try {
      await save({ action: 'order', key: s.group, items: moveItem(s.items, s.id, to) });
      setOpen(false);
      setSelection(null);
      current.current = null;
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    setSelection(null);
    setOpen(false);
    setError('');
    current.current = null;
  }, [path, enabled]);

  useEffect(() => {
    if (!enabled) {
      delete document.documentElement.dataset.veDragging;
      return;
    }
    const over = (e: Event) => {
      if (open || drag.current) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest('.ve-order-control,.ve-pencil,.ve-modal')) return;
      const el = t?.closest<HTMLElement>(selector);
      current.current = el ?? null;
      setSelection(el ? read(el) : null);
    };
    const select = (e: MouseEvent) => {
      if (
        document.documentElement.dataset.veReorderMode !== 'true' ||
        !(e.target instanceof Element) ||
        e.target.closest(
          '.ve-order-control,.ve-toolbar,.ve-section-tools,.ve-modal,.ve-gallery-actions,.ve-gallery-remove',
        )
      ) {
        return;
      }
      const el = e.target.closest<HTMLElement>(selector);
      if (!el) return;
      const next = read(el);
      if (!next) return;
      e.preventDefault();
      e.stopPropagation();
      current.current = el;
      setSelection(next);
      setOpen(true);
    };
    const reset = () => {
      setOpen(false);
      setSelection(null);
      current.current = null;
    };
    const update = () => {
      if (current.current && !drag.current) setSelection(read(current.current));
    };
    const dragOver = (e: DragEvent) => {
      const t = e.target instanceof Element ? e.target.closest<HTMLElement>(selector) : null;
      if (drag.current && t?.dataset.veOrderGroup === drag.current.group) {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      }
    };
    const drop = (e: DragEvent) => {
      const s = drag.current;
      if (!s) return;
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>(selector) : null;
      e.preventDefault();
      e.stopPropagation();
      drag.current = null;
      delete document.documentElement.dataset.veDragging;
      if (el?.dataset.veOrderGroup === s.group && el.dataset.veOrderId !== undefined) {
        void move(s, el.dataset.veOrderId);
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setSelection(null);
        current.current = null;
      }
    };
    document.addEventListener('click', select, true);
    window.addEventListener('nada-order-mode', reset);
    document.addEventListener('pointerover', over);
    document.addEventListener('focusin', over);
    document.addEventListener('dragover', dragOver, true);
    document.addEventListener('drop', drop, true);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      document.removeEventListener('click', select, true);
      window.removeEventListener('nada-order-mode', reset);
      document.removeEventListener('pointerover', over);
      document.removeEventListener('focusin', over);
      document.removeEventListener('dragover', dragOver, true);
      document.removeEventListener('drop', drop, true);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [enabled, open, busy, save]);

  if (!enabled || !selection || typeof document === 'undefined') return null;
  const index = selection.items.indexOf(selection.id);
  return createPortal(
    <div
      className="ve-order-control"
      style={{
        left: open ? Math.max(4, Math.min(innerWidth - 190, selection.x)) : selection.x,
        top: open ? Math.max(4, Math.min(innerHeight - 155, selection.y)) : selection.y,
      }}
    >
      <button
        type="button"
        className="ve-order-grip"
        aria-label="Drag to reorder, or click for move controls"
        title="Drag to reorder / move"
        draggable={!busy}
        onClick={() => setOpen((v) => !v)}
        onDragStart={(e) => {
          drag.current = selection;
          setOpen(false);
          document.documentElement.dataset.veDragging = 'true';
          e.dataTransfer.setData('text/plain', selection.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => {
          drag.current = null;
          delete document.documentElement.dataset.veDragging;
          setSelection(null);
        }}
      >
        <Grip />
      </button>
      {open && (
        <div className="ve-order-menu">
          <button
            type="button"
            disabled={busy || index === 0}
            onClick={() => void move(selection, selection.items[index - 1])}
          >
            <Arrow /> Move earlier
          </button>
          <button
            type="button"
            disabled={busy || index === selection.items.length - 1}
            onClick={() => void move(selection, selection.items[index + 1])}
          >
            <Arrow down /> Move later
          </button>
          <button type="button" onClick={() => setOpen(false)}>
            Close
          </button>
          {error && <span role="alert">{error}</span>}
        </div>
      )}
    </div>,
    document.body,
  );
}
