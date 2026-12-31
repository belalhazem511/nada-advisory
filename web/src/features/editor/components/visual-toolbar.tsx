'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useVisual } from '@/shared/context/visual';
import { VisualActionError, signOut } from '@/services/visual';
import {
  PAGE_LABELS,
  isPageId,
  restoreBackupKey,
  type PageId,
} from '@/shared/utils/section-copy';

function hasMeaningfulBackupPayload(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return false;
    const hasKeys = (field: unknown) =>
      Boolean(field && typeof field === 'object' && !Array.isArray(field) && Object.keys(field).length > 0);
    return (
      hasKeys(parsed.visualCopy) ||
      hasKeys(parsed.visualImages) ||
      hasKeys(parsed.galleryPhotos) ||
      hasKeys(parsed.removedPhotos) ||
      parsed.hadLayout === true ||
      parsed.restoredBefore === false
    );
  } catch {
    return false;
  }
}
import { useModalFocus } from '../use-modal-focus';
import { Pencil } from './icons';
import { TextControls } from './text-controls';
import { ImagePicker } from './image-picker';

type Target = { key: string; kind: 'text' | 'image'; value: string };
type Mark = Target & { x: number; y: number; id: number; interactive: boolean };

function readTargetFromElement(el: HTMLElement): Target {
  const kind = el.dataset.veText !== undefined ? 'text' : 'image';
  const value =
    kind === 'text' ? (el.dataset.veValue ?? el.textContent ?? '') : (el.dataset.veSource ?? '');
  return { key: (el.dataset.veText ?? el.dataset.veImage)!, kind, value };
}

export function VisualToolbar() {
  const pathname = usePathname();
  const { admin, editing, setEditing, save, data } = useVisual();
  const [reorderMode, setReorderMode] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [draft, setDraft] = useState('');
  const [textDirty, setTextDirty] = useState(false);
  const textDirtyRef = useRef(false);
  const draftRef = useRef('');
  const targetRefState = useRef<Target | null>(null);
  targetRefState.current = target;
  const handleDirtyChange = useCallback((next: boolean) => {
    textDirtyRef.current = next;
    setTextDirty(next);
  }, []);
  const updateDraft = useCallback((next: string) => {
    draftRef.current = next;
    setDraft(next);
  }, []);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [restorePage, setRestorePage] = useState<PageId | null>(null);
  const [restoreError, setRestoreError] = useState('');
  const [undoConfirmPage, setUndoConfirmPage] = useState<PageId | null>(null);
  const [undoError, setUndoError] = useState('');
  const [restoreStatus, setRestoreStatus] = useState('');
  const [marks, setMarks] = useState<Mark[]>([]);
  const [mounted, setMounted] = useState(false);
  const [hoverKey, setHoverKey] = useState('');
  const openerKey = useRef('');
  const restoreOpenerRef = useRef<HTMLButtonElement | null>(null);
  const undoOpenerRef = useRef<HTMLButtonElement | null>(null);
  const restoreInFlight = useRef(false);
  const lastMarks = useRef('');

  const rawPage = pathname === '/' ? 'home' : pathname.slice(1);
  const currentPage: PageId | null = isPageId(rawPage) ? rawPage : null;
  const canUndoRestore = Boolean(
    currentPage && hasMeaningfulBackupPayload(data.visualCopy[restoreBackupKey(currentPage)]),
  );

  const dirty = Boolean(target && (target.kind === 'text' ? textDirty : draft.length > 0));

  const confirmDiscard = useCallback(() => {
    const t = targetRefState.current;
    const currentlyDirty = Boolean(
      t && (t.kind === 'text' ? textDirtyRef.current : draftRef.current.length > 0),
    );
    if (!currentlyDirty) return true;
    return confirm('You have unsaved changes. Discard them?');
  }, []);

  const closeTarget = useCallback(() => {
    if (!confirmDiscard()) return;
    setTarget(null);
    updateDraft('');
    handleDirtyChange(false);
    setError('');
  }, [confirmDiscard, handleDirtyChange, updateDraft]);

  const targetRef = useModalFocus(Boolean(target), closeTarget, () => {
    const k = openerKey.current;
    return k
      ? (Array.from(document.querySelectorAll<HTMLElement>('[data-ve-key]')).find(
          (el) => el.getAttribute('data-ve-key') === k,
        ) ?? null)
      : null;
  });

  const closeRestoreModal = useCallback(() => {
    if (restoreInFlight.current) return;
    setRestorePage(null);
    setRestoreError('');
  }, []);

  const closeUndoModal = useCallback(() => {
    if (restoreInFlight.current) return;
    setUndoConfirmPage(null);
    setUndoError('');
  }, []);

  const restoreModalRef = useModalFocus(
    Boolean(restorePage),
    closeRestoreModal,
    () => restoreOpenerRef.current,
  );

  const undoModalRef = useModalFocus(
    Boolean(undoConfirmPage),
    closeUndoModal,
    () => undoOpenerRef.current,
  );

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    setTarget(null);
    updateDraft('');
    handleDirtyChange(false);
    setError('');
    setRestorePage(null);
    setRestoreError('');
    setUndoConfirmPage(null);
    setUndoError('');
    setRestoreStatus('');
    setReorderMode(false);
    delete document.documentElement.dataset.veReorderMode;
  }, [pathname, editing, handleDirtyChange, updateDraft]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (!admin || !editing) return;
    const open = (e: Event) => {
      const detail = (e as CustomEvent<Target>).detail;
      setTarget(detail);
      updateDraft(detail.kind === 'text' ? detail.value : '');
      handleDirtyChange(false);
      setError('');
    };
    window.addEventListener('nada-edit-image', open);
    return () => window.removeEventListener('nada-edit-image', open);
  }, [admin, editing, handleDirtyChange, updateDraft]);

  useEffect(() => {
    if (admin && new URLSearchParams(location.search).get('edit') === '1') {
      setEditing(true);
      const url = new URL(location.href);
      url.searchParams.delete('edit');
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    }
  }, [admin, pathname, setEditing]);

  useEffect(() => {
    if (!editing || !admin || pathname.startsWith('/admin')) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const items = Array.from(
          document.querySelectorAll<HTMLElement>('[data-ve-text],[data-ve-image]'),
        );
        const occupied: { x: number; y: number }[] = [];
        const next: Mark[] = items.flatMap((el, id) => {
          const r = el.getBoundingClientRect();
          if (
            r.width < 2 ||
            r.height < 2 ||
            r.bottom < 0 ||
            r.top > innerHeight ||
            r.right < 0 ||
            r.left > innerWidth ||
            el.closest('dialog,[inert],details:not([open]) > :not(summary)') ||
            getComputedStyle(el).visibility === 'hidden'
          ) {
            return [];
          }
          const kind = el.dataset.veText !== undefined ? ('text' as const) : ('image' as const);
          const interactiveParent =
            kind === 'text' ? el.closest<HTMLElement>('a,button,label,summary') : null;
          const interactive = Boolean(interactiveParent);
          const inChromeBar = Boolean(el.closest('header,nav,footer'));
          let x: number;
          let y: number;
          if (interactive && inChromeBar && interactiveParent) {
            const pr = interactiveParent.getBoundingClientRect();
            x = Math.max(4, Math.min(innerWidth - 34, pr.left + pr.width / 2 - 16));
            y = pr.top >= 40 ? pr.top - 34 : Math.min(innerHeight - 34, pr.bottom + 4);
          } else if (interactive && interactiveParent) {
            const pr = interactiveParent.getBoundingClientRect();
            x = Math.max(4, Math.min(innerWidth - 34, pr.right + 6));
            y = Math.max(4, Math.min(innerHeight - 34, pr.top + (pr.height - 32) / 2));
          } else {
            x = Math.max(
              4,
              Math.min(innerWidth - 34, r.right + (kind === 'text' ? -16 : -36)),
            );
            y = Math.max(4, Math.min(innerHeight - 34, r.top + (kind === 'text' ? 0 : 10)));
          }
          while (occupied.some((p) => Math.abs(p.x - x) < 32 && Math.abs(p.y - y) < 32) && x >= 38) {
            x -= 34;
          }
          if (occupied.some((p) => Math.abs(p.x - x) < 32 && Math.abs(p.y - y) < 32)) {
            y =
              interactive && inChromeBar && interactiveParent && interactiveParent.getBoundingClientRect().top < 40
                ? Math.min(innerHeight - 34, y + 34)
                : Math.max(4, y - 34);
          }
          occupied.push({ x, y });
          const t = readTargetFromElement(el);
          return [{ ...t, x, y, id, interactive }];
        });
        const signature = next
          .map((m) => `${m.key}:${m.kind}:${m.interactive ? 1 : 0}:${m.x}:${m.y}:${m.value}`)
          .join('|');
        if (signature !== lastMarks.current) {
          lastMarks.current = signature;
          setMarks(next);
        }
      });
    };
    update();
    const timer = setInterval(update, 1000);
    const observer = new MutationObserver(update);
    for (const root of [
      document.getElementById('main-content'),
      document.querySelector('header.header'),
      document.querySelector('footer.footer'),
    ]) {
      if (root) observer.observe(root, { childList: true, subtree: true, attributes: true });
    }
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      clearInterval(timer);
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [editing, admin, pathname, data]);

  useEffect(() => {
    if (!editing || !admin || pathname.startsWith('/admin')) return;
    const findDirect = (e: Event) =>
      e.target instanceof Element
        ? e.target.closest<HTMLElement>('[data-ve-text],[data-ve-image]')
        : null;
    const findInteractiveOrDirect = (e: Event) => {
      const direct = findDirect(e);
      if (direct) return direct;
      if (!(e.target instanceof Element)) return null;
      return (
        e.target
          .closest('a,button,label,summary')
          ?.querySelector<HTMLElement>('[data-ve-text]') ?? null
      );
    };
    const hover = (e: Event) => {
      const el = findInteractiveOrDirect(e);
      if (el) setHoverKey(el.dataset.veText ?? el.dataset.veImage ?? '');
      else if (!(e.target instanceof Element && e.target.closest('.ve-pencil'))) setHoverKey('');
    };
    const openEditorFor = (el: HTMLElement) => {
      const next = readTargetFromElement(el);
      openerKey.current = next.key;
      setTarget(next);
      updateDraft(next.kind === 'text' ? next.value : '');
      handleDirtyChange(false);
      setError('');
    };
    const click = (e: MouseEvent) => {
      if (
        document.documentElement.dataset.veReorderMode === 'true' ||
        target ||
        restorePage ||
        undoConfirmPage ||
        (e.target instanceof Element &&
          e.target.closest(
            '.ve-modal,.ve-toolbar,.ve-section-tools,.ve-gallery-actions,.ve-gallery-remove,.ve-order-control',
          ))
      ) {
        return;
      }
      const el = findDirect(e);
      if (!el || el.closest('a,button,label,summary,dialog,[inert],details:not([open]) > :not(summary)')) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      openEditorFor(el);
    };
    const keyDown = (e: KeyboardEvent) => {
      if (target || restorePage || undoConfirmPage || e.key !== 'F2') return;
      const el = findInteractiveOrDirect(e);
      if (!el || el.closest('dialog,[inert],details:not([open]) > :not(summary)')) return;
      e.preventDefault();
      e.stopPropagation();
      openEditorFor(el);
    };
    document.addEventListener('pointerover', hover);
    document.addEventListener('focusin', hover);
    document.addEventListener('click', click, true);
    document.addEventListener('keydown', keyDown, true);
    return () => {
      document.removeEventListener('pointerover', hover);
      document.removeEventListener('focusin', hover);
      document.removeEventListener('click', click, true);
      document.removeEventListener('keydown', keyDown, true);
    };
  }, [editing, admin, pathname, target, restorePage, undoConfirmPage, handleDirtyChange, updateDraft]);

  if (!admin || !mounted || pathname.startsWith('/admin')) return null;

  async function perform(body: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      await save(body);
      setTarget(null);
      updateDraft('');
      handleDirtyChange(false);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function confirmRestorePage() {
    if (!restorePage || restoreInFlight.current) return;
    restoreInFlight.current = true;
    setBusy(true);
    setRestoreError('');
    setError('');
    const pageToRestore = restorePage;
    try {
      await save({ action: 'restore-page', page: pageToRestore });
      setRestorePage(null);
      setTarget(null);
      updateDraft('');
      handleDirtyChange(false);
      setRestoreStatus(
        `${PAGE_LABELS[pageToRestore]} restored to default. Use Undo restore to recover your previous edits.`,
      );
    } catch (e) {
      setRestoreError(e instanceof Error ? e.message : String(e));
    } finally {
      restoreInFlight.current = false;
      setBusy(false);
    }
  }

  async function handleUndoRestore(pageToRecover: PageId, confirmOverwrite = false) {
    if (restoreInFlight.current) return;
    if (!confirmOverwrite && !confirmDiscard()) return;
    restoreInFlight.current = true;
    setBusy(true);
    setError('');
    setUndoError('');
    setRestoreStatus('');
    try {
      await save({
        action: 'undo-restore-page',
        page: pageToRecover,
        confirmOverwrite,
      });
      setUndoConfirmPage(null);
      setTarget(null);
      updateDraft('');
      handleDirtyChange(false);
      setRestoreStatus(`Recovered previous edits for ${PAGE_LABELS[pageToRecover]}.`);
    } catch (e) {
      if (
        !confirmOverwrite &&
        e instanceof VisualActionError &&
        (e.requiresConfirmation || e.status === 409)
      ) {
        setUndoConfirmPage(pageToRecover);
        setUndoError('');
      } else if (confirmOverwrite) {
        setUndoError(e instanceof Error ? e.message : String(e));
      } else {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      restoreInFlight.current = false;
      setBusy(false);
    }
  }

  async function logout() {
    if (!confirmDiscard()) return;
    try {
      sessionStorage.removeItem('nada-editing');
    } catch {}
    try {
      await signOut();
      location.assign('/');
    } catch (e) {
      setError(String(e));
    }
  }

  return createPortal(
    <>
      <div className="ve-toolbar" role="region" aria-label="Website editing controls">
        <span className="ve-mode-label">
          {editing ? 'Editing your website' : 'Visitor preview'}
        </span>
        <button
          onClick={() => {
            if (!confirmDiscard()) return;
            setEditing(!editing);
            setTarget(null);
            updateDraft('');
            handleDirtyChange(false);
            setReorderMode(false);
            delete document.documentElement.dataset.veReorderMode;
          }}
        >
          {editing ? 'Preview' : 'Edit website'}
        </button>
        {editing && (
          <button
            className="ve-move-mode"
            aria-pressed={reorderMode}
            onClick={() => {
              if (!confirmDiscard()) return;
              setTarget(null);
              updateDraft('');
              handleDirtyChange(false);
              setReorderMode(!reorderMode);
              if (reorderMode) delete document.documentElement.dataset.veReorderMode;
              else document.documentElement.dataset.veReorderMode = 'true';
              window.dispatchEvent(new Event('nada-order-mode'));
            }}
          >
            {reorderMode ? 'Done moving' : 'Move items'}
          </button>
        )}
        {editing && currentPage && (
          <button
            ref={restoreOpenerRef}
            type="button"
            className="ve-restore"
            disabled={busy}
            onClick={() => {
              if (!confirmDiscard()) return;
              setTarget(null);
              updateDraft('');
              handleDirtyChange(false);
              setError('');
              setRestoreError('');
              setRestoreStatus('');
              setRestorePage(currentPage);
            }}
          >
            Restore to default
          </button>
        )}
        {editing && canUndoRestore && currentPage && (
          <button
            ref={undoOpenerRef}
            type="button"
            className="ve-undo-restore"
            disabled={busy}
            onClick={() => void handleUndoRestore(currentPage, false)}
          >
            Undo restore
          </button>
        )}
        <Link
          href="/admin/reviews"
          onClick={(e) => {
            if (!confirmDiscard()) e.preventDefault();
          }}
        >
          Reviews
        </Link>
        <Link
          href="/admin"
          onClick={(e) => {
            if (!confirmDiscard()) e.preventDefault();
          }}
        >
          Dashboard
        </Link>
        <button onClick={logout}>Sign out</button>
        {!target && !restorePage && !undoConfirmPage && restoreStatus && (
          <span className="ve-toolbar-status" role="status">
            {restoreStatus}
          </span>
        )}
        {!target && !restorePage && !undoConfirmPage && error && (
          <span className="ve-toolbar-error" role="alert">
            {error}
          </span>
        )}
      </div>
      {editing &&
        !target &&
        !restorePage &&
        !undoConfirmPage &&
        marks.map((m) => (
          <button
            key={`${m.key}-${m.id}`}
            data-ve-key={m.key}
            data-ve-interactive={m.interactive ? 'true' : undefined}
            className={`ve-pencil ${hoverKey === m.key ? 've-pencil-visible' : ''}`}
            style={{ left: m.x, top: m.y }}
            title={m.kind === 'text' ? 'Edit text' : 'Replace image'}
            aria-label={m.kind === 'text' ? 'Edit text' : 'Replace image'}
            onClick={() => {
              openerKey.current = m.key;
              setTarget(m);
              updateDraft(m.kind === 'text' ? m.value : '');
              handleDirtyChange(false);
              setError('');
            }}
          >
            <Pencil />
          </button>
        ))}
      {editing && target && (
        <div
          ref={targetRef}
          className="ve-modal"
          role="dialog"
          aria-modal="true"
          aria-label={target.kind === 'text' ? 'Edit text' : 'Replace image'}
        >
          <div className="ve-panel">
            <button className="ve-x" onClick={closeTarget} aria-label="Close">
              ×
            </button>
            <h2>{target.kind === 'text' ? 'Edit text' : 'Replace photo'}</h2>
            <p>
              {target.kind === 'text'
                ? 'Change the words or formatting below, then save.'
                : 'Choose a photo from your device.'}
            </p>
            {target.kind === 'text' ? (
              <TextControls
                key={target.key}
                field={target.key}
                value={target.value}
                busy={busy}
                onDirtyChange={handleDirtyChange}
                onSave={perform}
              />
            ) : (
              <ImagePicker
                busy={busy}
                draft={draft}
                value={target.value}
                onDraft={updateDraft}
                onError={setError}
                onSave={() => perform({ action: 'image', key: target.key, data: draft })}
                onReset={() => perform({ action: 'reset-image', key: target.key })}
              />
            )}
            {error && <p role="alert">{error}</p>}
          </div>
        </div>
      )}
      {editing && restorePage && (
        <div
          ref={restoreModalRef}
          className="ve-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ve-restore-title"
        >
          <div className="ve-panel ve-restore-panel">
            <button
              type="button"
              className="ve-x"
              disabled={busy}
              onClick={closeRestoreModal}
              aria-label="Close"
            >
              ×
            </button>
            <h2 id="ve-restore-title">Restore {PAGE_LABELS[restorePage]} to default?</h2>
            <p>
              This resets visible edits on the <strong>{PAGE_LABELS[restorePage]}</strong> page
              while keeping hidden sections, uploaded media, and other pages safe.
            </p>
            <div className="ve-restore-summary">
              <div>
                <h3>What will change</h3>
                <ul>
                  <li>
                    Visible text edits, custom formatting, replaced photos, and added gallery
                    photos on <strong>{PAGE_LABELS[restorePage]}</strong> will return to default.
                  </li>
                  <li>
                    Visible added or copied sections and custom section ordering on this page will
                    return to the default page layout.
                  </li>
                </ul>
              </div>
              <div>
                <h3>What stays preserved</h3>
                <ul>
                  <li>
                    Hidden and legacy sections on this page (including hidden Private Gallery Tours
                    sections) and all of their saved content remain preserved.
                  </li>
                  <li>
                    Uploaded image files, client reviews, tour booking requests, contact enquiries,
                    global navigation order, and all other pages stay untouched.
                  </li>
                  <li>
                    A backup of your current edits is saved automatically so you can click{' '}
                    <strong>Undo restore</strong> afterward to recover them.
                  </li>
                </ul>
              </div>
            </div>
            <div className="ve-restore-actions">
              <button
                type="button"
                className="ve-restore-cancel"
                disabled={busy}
                onClick={closeRestoreModal}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ve-restore-confirm"
                disabled={busy}
                onClick={() => void confirmRestorePage()}
              >
                {busy ? 'Restoring…' : `Restore ${PAGE_LABELS[restorePage]}`}
              </button>
            </div>
            {restoreError && <p role="alert">{restoreError}</p>}
          </div>
        </div>
      )}
      {editing && undoConfirmPage && (
        <div
          ref={undoModalRef}
          className="ve-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ve-undo-title"
        >
          <div className="ve-panel ve-restore-panel">
            <button
              type="button"
              className="ve-x"
              disabled={busy}
              onClick={closeUndoModal}
              aria-label="Close"
            >
              ×
            </button>
            <h2 id="ve-undo-title">Overwrite newer edits on {PAGE_LABELS[undoConfirmPage]}?</h2>
            <p>
              Newer changes have been saved on <strong>{PAGE_LABELS[undoConfirmPage]}</strong>{' '}
              since the last restore. Undoing the restore will replace those newer visible edits
              with the earlier pre-restore backup snapshot.
            </p>
            <div className="ve-restore-summary">
              <div>
                <h3>What stays preserved</h3>
                <ul>
                  <li>
                    Hidden and legacy sections, uploaded media files, client reviews, bookings,
                    enquiries, global navigation, and all other pages remain untouched.
                  </li>
                </ul>
              </div>
            </div>
            <div className="ve-restore-actions">
              <button
                type="button"
                className="ve-restore-cancel"
                disabled={busy}
                onClick={closeUndoModal}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ve-restore-confirm"
                disabled={busy}
                onClick={() => void handleUndoRestore(undoConfirmPage, true)}
              >
                {busy ? 'Recovering…' : 'Overwrite and undo restore'}
              </button>
            </div>
            {undoError && <p role="alert">{undoError}</p>}
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}
