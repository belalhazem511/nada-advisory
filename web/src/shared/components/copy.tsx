'use client';
import { useContext, type CSSProperties } from 'react';
import { Scope, useVisual } from '../context/visual';
import { readTextStyle, removableText, textStyleKey } from '../utils/text-style';

const SYMBOL_ONLY = /^[\s\u2197\u2198\u2193\u2191\u2190\u2192\u00d7+\u2212\u00b7]+$/;

export function Copy({ id, children }: { id: string; children: string }) {
  const { data, editing, admin } = useVisual();
  const scope = useContext(Scope);
  const key = `${scope}/${id}`;
  const value =
    data.visualCopy[key] ??
    (data.restoredPages[scope.split('/')[0]] ? undefined : data.copy[id]) ??
    children;
  const format = readTextStyle(data.visualCopy[textStyleKey(key)]);
  const hidden = Boolean(format.hidden) && removableText(key);
  const editable = admin && editing && Boolean(children.trim()) && !SYMBOL_ONLY.test(children);

  if (hidden && !editable) {
    return <span className="ve-hidden-text" hidden />;
  }

  const style: CSSProperties = {
    fontSize: format.fontSize ? `min(${format.fontSize}px, 15vw)` : undefined,
    fontWeight: format.bold === undefined ? undefined : format.bold ? 600 : 400,
    fontStyle: format.italic === undefined ? undefined : format.italic ? 'italic' : 'normal',
    textAlign: format.align,
    display: format.align ? 'block' : undefined,
  };

  if (!editable && !Object.keys(format).length) {
    return <>{value}</>;
  }

  return (
    <span
      className={`ve-copy${hidden ? ' ve-copy-removed' : ''}`}
      style={style}
      data-ve-text={editable ? key : undefined}
      data-ve-value={editable ? value : undefined}
      tabIndex={editable ? 0 : undefined}
      onKeyDown={
        editable
          ? (e) => {
              if (
                !e.currentTarget.closest('a,button,label,summary') &&
                (e.key === 'Enter' || e.key === ' ')
              ) {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.click();
              }
            }
          : undefined
      }
    >
      {hidden ? (
        '[Removed text \u2014 click to restore]'
      ) : (
        value || (
          <span className="ve-empty-copy" aria-label="Empty text">
            ＋
          </span>
        )
      )}
    </span>
  );
}
