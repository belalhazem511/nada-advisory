'use client';
import { useState, useRef, type CSSProperties, type ReactNode } from 'react';
import { Scope, useVisual } from '@/shared/context/visual';
import type { Block } from '@/shared/types/visual';
import type { SectionType } from '@/shared/constants/sections';
import { useModalFocus } from '../use-modal-focus';
import { SectionToolbar } from './section-toolbar';

type Template = { type: SectionType; label: string; node: ReactNode };

export function PageBlocks({
  page,
  defaults,
  catalog,
}: {
  page: string;
  defaults: readonly (string | Block)[];
  catalog: Template[];
}) {
  const { data, editing, admin, save } = useVisual();
  const blocks =
    data.layouts[page] ??
    defaults.map((entry) =>
      typeof entry === 'string' ? { id: entry, type: entry, hidden: false } : entry,
    );
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const drag = useRef('');
  const pickerRef = useModalFocus(picker, () => setPicker(false));

  async function update(next: Block[]) {
    setBusy(true);
    setError('');
    try {
      await save({ action: 'layout', page, blocks: next });
      setPicker(false);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  function move(id: string, to: string) {
    const next = [...blocks];
    const a = next.findIndex((x) => x.id === id);
    const b = next.findIndex((x) => x.id === to);
    if (a < 0 || b < 0 || a === b) return;
    next.splice(b, 0, next.splice(a, 1)[0]);
    void update(next);
  }

  return (
    <>
      {blocks.map((block, index) => {
        const t = catalog.find((x) => x.type === block.type);
        const bgKey = `${page}/${block.id}/section-background`;
        const bg = data.visualImages[bgKey];
        if (!t || (block.hidden && !editing)) return null;
        return (
          <Scope.Provider key={block.id} value={`${page}/${block.id}`}>
            <div
              className={`ve-block ${editing ? 've-block-edit' : ''} ${block.hidden ? 've-block-hidden' : ''} ${block.type.startsWith('home-') ? 'v4' : 'ed'} ${bg ? 've-custom-background' : ''}`}
              style={bg ? ({ '--section-custom-bg': `url(${bg})` } as CSSProperties) : undefined}
              onDragOver={editing ? (e) => e.preventDefault() : undefined}
              onDrop={
                editing
                  ? (e) => {
                      e.preventDefault();
                      if (!busy) move(drag.current, block.id);
                    }
                  : undefined
              }
            >
              {editing && (
                <SectionToolbar
                  page={page}
                  id={block.id}
                  type={block.type}
                  label={t.label}
                  hidden={block.hidden}
                  busy={busy}
                  canMoveUp={index !== 0}
                  canMoveDown={index !== blocks.length - 1}
                  onToggle={() =>
                    update(blocks.map((x) => (x.id === block.id ? { ...x, hidden: !x.hidden } : x)))
                  }
                  onDragStart={(e) => {
                    drag.current = block.id;
                    e.dataTransfer.setData('text/plain', block.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => {
                    drag.current = '';
                  }}
                  onMoveUp={() => move(block.id, blocks[index - 1].id)}
                  onMoveDown={() => move(block.id, blocks[index + 1].id)}
                  onBackground={(e) => {
                    const root = e.currentTarget.closest('.ve-block');
                    const photo = root?.querySelector<HTMLElement>(
                      '.v4-entry-image[data-ve-image],.v4-story-photo img[data-ve-image],.v4-tour > img[data-ve-image],.ed-immersive > img[data-ve-image],.ed-tour-hero > img[data-ve-image]',
                    );
                    window.dispatchEvent(
                      new CustomEvent('nada-edit-image', {
                        detail: {
                          key: photo?.dataset.veImage ?? bgKey,
                          kind: 'image',
                          value: photo?.dataset.veSource ?? bg ?? '',
                        },
                      }),
                    );
                  }}
                  onRemove={() => {
                    if (confirm('Remove this section?'))
                      void update(blocks.filter((x) => x.id !== block.id));
                  }}
                />
              )}
              {t.node}
            </div>
          </Scope.Provider>
        );
      })}
      {admin && editing && (
        <div className="ve-add">
          <button disabled={busy} onClick={() => setPicker(true)}>
            ＋ Add a section
          </button>
          {error && <p role="alert">{error}</p>}
        </div>
      )}
      {editing && picker && (
        <div
          ref={pickerRef}
          className="ve-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Section templates"
        >
          <div className="ve-panel ve-library">
            <button className="ve-x" onClick={() => setPicker(false)} aria-label="Close">
              ×
            </button>
            <h2>Choose a section</h2>
            <p>
              Choose a layout by its picture. You can change its text and images after adding it.
            </p>
            <div className="ve-template-list">
              {catalog.map((t) => (
                <button
                  key={t.type}
                  disabled={busy}
                  onClick={() =>
                    update([...blocks, { id: crypto.randomUUID(), type: t.type, hidden: false }])
                  }
                >
                  <img
                    src={`/templates/${t.type}.webp`}
                    alt={`Layout preview: ${t.label}`}
                    loading="lazy"
                  />
                  <span>
                    {t.label}
                    <b>＋ Add</b>
                  </span>
                </button>
              ))}
            </div>
            {error && <p role="alert">{error}</p>}
          </div>
        </div>
      )}
    </>
  );
}
