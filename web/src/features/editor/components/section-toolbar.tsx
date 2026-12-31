import { useEffect, useRef, type DragEvent, type MouseEvent } from 'react';
import { isStructuralSection } from '@/shared/utils/section-copy';
import { CopySection } from './copy-section';
import { Eye, Grip, Arrow, Photo, Trash } from './icons';

export function SectionToolbar({
  page,
  id,
  type,
  label,
  hidden,
  busy,
  canMoveUp,
  canMoveDown,
  onToggle,
  onDragStart,
  onDragEnd,
  onMoveUp,
  onMoveDown,
  onBackground,
  onRemove,
}: {
  page: string;
  id: string;
  type: string;
  label: string;
  hidden: boolean;
  busy: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onToggle: () => void;
  onDragStart: (e: DragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onBackground: (e: MouseEvent<HTMLButtonElement>) => void;
  onRemove: () => void;
}) {
  const toggleRef = useRef<HTMLButtonElement>(null);
  const restoreToggleFocus = useRef(false);
  useEffect(() => {
    if (!busy && restoreToggleFocus.current) {
      restoreToggleFocus.current = false;
      toggleRef.current?.focus();
    }
  }, [busy]);
  return (
    <div className="ve-section-tools">
      <span>
        {label}
        {hidden ? ' · Hidden' : ''}
      </span>
      <button
        ref={toggleRef}
        title={hidden ? 'Show section' : 'Hide section'}
        aria-label={hidden ? 'Show section' : 'Hide section'}
        disabled={busy}
        onClick={() => {
          restoreToggleFocus.current = document.activeElement === toggleRef.current;
          onToggle();
        }}
      >
        <Eye hidden={hidden} />
      </button>
      <button
        draggable={!busy}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        title="Drag to reorder"
        aria-label="Drag to reorder"
      >
        <Grip />
      </button>
      <button
        disabled={busy || !canMoveUp}
        title="Move up"
        aria-label="Move section up"
        onClick={onMoveUp}
      >
        <Arrow />
      </button>
      <button
        disabled={busy || !canMoveDown}
        title="Move down"
        aria-label="Move section down"
        onClick={onMoveDown}
      >
        <Arrow down />
      </button>
      <button
        title="Change section background"
        aria-label="Change section background"
        onClick={onBackground}
      >
        <Photo />
      </button>
      {!isStructuralSection(type) && <CopySection page={page} id={id} type={type} />}
      <button
        className="ve-remove-section"
        disabled={busy}
        title="Remove section"
        onClick={onRemove}
      >
        <Trash />
      </button>
    </div>
  );
}
