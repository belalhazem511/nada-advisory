'use client';
import { useEffect, useState } from 'react';
import { readTextStyle, removableText, textStyleKey, type TextStyle } from '@/shared/utils/text-style';
import { useVisual } from '@/shared/context/visual';

function cleanFormat(style: TextStyle): TextStyle {
  const out: TextStyle = {};
  if (style.fontSize !== undefined) out.fontSize = style.fontSize;
  if (style.bold !== undefined) out.bold = style.bold;
  if (style.italic !== undefined) out.italic = style.italic;
  if (style.align !== undefined) out.align = style.align;
  if (style.hidden) out.hidden = true;
  return out;
}

export function TextControls({
  field,
  value,
  busy,
  onDirtyChange,
  onSave,
}: {
  field: string;
  value: string;
  busy: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onSave: (body: Record<string, unknown>) => void;
}) {
  const { data } = useVisual();
  const [initialFormat] = useState<TextStyle>(() =>
    cleanFormat(readTextStyle(data.visualCopy[textStyleKey(field)])),
  );
  const [text, setText] = useState(value);
  const [format, setFormat] = useState<TextStyle>(initialFormat);
  const [sizeInput, setSizeInput] = useState<string>(() =>
    initialFormat.fontSize !== undefined ? String(initialFormat.fontSize) : '',
  );

  const trimmedSize = sizeInput.trim();
  const parsedSize = trimmedSize === '' ? undefined : Number(trimmedSize);
  const sizeInvalid =
    parsedSize !== undefined && (!Number.isFinite(parsedSize) || parsedSize < 10 || parsedSize > 160);

  const currentFormat = cleanFormat({
    ...format,
    fontSize: parsedSize !== undefined && !sizeInvalid ? Math.round(parsedSize * 10) / 10 : undefined,
  });

  const computeDirty = (nextText: string, nextSize: string, nextFmt: TextStyle) => {
    const trimmed = nextSize.trim();
    const parsed = trimmed === '' ? undefined : Number(trimmed);
    const invalid =
      parsed !== undefined && (!Number.isFinite(parsed) || parsed < 10 || parsed > 160);
    const resolved = cleanFormat({
      ...nextFmt,
      fontSize: parsed !== undefined && !invalid ? Math.round(parsed * 10) / 10 : undefined,
    });
    return (
      nextText !== value ||
      trimmed !== (initialFormat.fontSize !== undefined ? String(initialFormat.fontSize) : '') ||
      resolved.bold !== initialFormat.bold ||
      resolved.italic !== initialFormat.italic ||
      resolved.align !== initialFormat.align ||
      Boolean(resolved.hidden) !== Boolean(initialFormat.hidden)
    );
  };

  const isDirty = computeDirty(text, sizeInput, format);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const toggleBool = (prop: 'bold' | 'italic') => {
    setFormat((prev) => {
      const next = { ...prev };
      if (next[prop] === true) delete next[prop];
      else next[prop] = true;
      onDirtyChange?.(computeDirty(text, sizeInput, next));
      return next;
    });
  };

  const setAlign = (align: 'left' | 'center' | 'right') => {
    setFormat((prev) => {
      const next = { ...prev };
      if (next.align === align) delete next.align;
      else next.align = align;
      onDirtyChange?.(computeDirty(text, sizeInput, next));
      return next;
    });
  };

  const resetFormatting = () => {
    const next = format.hidden ? { hidden: true } : {};
    setSizeInput('');
    setFormat(next);
    onDirtyChange?.(computeDirty(text, '', next));
  };

  const canRemove = removableText(field);

  return (
    <>
      <textarea
        autoFocus
        aria-label="Website text"
        value={text}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          onDirtyChange?.(computeDirty(next, sizeInput, format));
        }}
        rows={5}
        maxLength={10000}
      />
      <div className="ve-text-controls">
        <label>
          Font size (10–160 px)
          <input
            aria-label="Font size (px)"
            type="number"
            min={10}
            max={160}
            step={1}
            placeholder="Brand default"
            value={sizeInput}
            onChange={(e) => {
              const next = e.target.value;
              setSizeInput(next);
              onDirtyChange?.(computeDirty(text, next, format));
            }}
          />
        </label>
        <div className="ve-style-group" role="group" aria-label="Text style">
          <span>Style</span>
          <div>
            <button
              type="button"
              aria-pressed={format.bold === true}
              onClick={() => toggleBool('bold')}
            >
              Bold
            </button>
            <button
              type="button"
              aria-pressed={format.italic === true}
              onClick={() => toggleBool('italic')}
            >
              Italic
            </button>
          </div>
        </div>
        <div className="ve-style-group" role="group" aria-label="Text alignment">
          <span>Alignment</span>
          <div>
            {(['left', 'center', 'right'] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                aria-pressed={format.align === dir}
                onClick={() => setAlign(dir)}
              >
                {dir[0].toUpperCase() + dir.slice(1)}
              </button>
            ))}
          </div>
        </div>
        <button type="button" className="ve-reset-format" onClick={resetFormatting}>
          Reset formatting
        </button>
      </div>
      {sizeInvalid && (
        <p role="alert">Font size must be between 10 and 160 px (or left blank for default).</p>
      )}
      <div className="ve-text-actions">
        <button
          disabled={busy || sizeInvalid}
          onClick={() => onSave({ action: 'text', key: field, value: text, format: currentFormat })}
        >
          {busy ? 'Saving…' : 'Save text'}
        </button>
        {canRemove && (
          <button
            type="button"
            className="ve-remove-text"
            disabled={busy || sizeInvalid}
            onClick={() => {
              if (
                format.hidden ||
                confirm(
                  'Remove this text from the website? It stays recoverable here in Edit Mode.',
                )
              ) {
                const next = { ...currentFormat };
                if (format.hidden) delete next.hidden;
                else next.hidden = true;
                onSave({ action: 'text', key: field, value: text, format: next });
              }
            }}
          >
            {format.hidden ? 'Restore text' : 'Remove text'}
          </button>
        )}
      </div>
    </>
  );
}
