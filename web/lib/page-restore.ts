import type { Block, Store } from './store-common';
import types from './section-types.json';
import {
  RESTORE_BACKUP_PREFIX,
  SECTION_LEGACY_COPY_IDS,
  defaultBlocksForPage,
  effectiveLayout,
  isPageId,
  restoreBackupKey,
  type PageId,
} from '../src/shared/utils/section-copy';

export { RESTORE_BACKUP_PREFIX, restoreBackupKey };

export function isRestoreBackupKey(key: string): boolean {
  return key.startsWith(RESTORE_BACKUP_PREFIX);
}

/**
 * Legacy sections that remain hidden by default on Private Gallery Tours and
 * must never be wiped when restoring visible page defaults.
 */
export const PROTECTED_LEGACY_SECTION_TYPES: Readonly<Partial<Record<PageId, ReadonlySet<string>>>> =
  {
    'private-gallery-tours': new Set([
      'private-gallery-tours-1',
      'private-gallery-tours-2',
      'private-gallery-tours-4',
      'private-gallery-tours-5',
    ]),
  };

/** Additional legacy store.copy IDs for hidden legacy sections not already listed in SECTION_LEGACY_COPY_IDS. */
const EXTRA_PROTECTED_LEGACY_COPY_IDS: Readonly<Record<string, readonly string[]>> = {
  'private-gallery-tours-1': [
    'app/private-gallery-tours/page:1',
    'app.private-gallery-tours.page.extra.2',
    'app/private-gallery-tours/page:2',
    'app/private-gallery-tours/page:3',
    'app/private-gallery-tours/page:4',
    'app.private-gallery-tours.page.extra.3',
  ],
  'private-gallery-tours-4': [
    'app/private-gallery-tours/page:11',
    'app.private-gallery-tours.page.extra.8',
    'app.private-gallery-tours.page.extra.9',
    'app/private-gallery-tours/page:12',
  ],
  'private-gallery-tours-5': ['components.editorial.extra.5', 'end.title', 'end.link'],
};

/** Legacy artwork slots rendered inside preserved hidden legacy sections. */
const PROTECTED_LEGACY_MEDIA_SLOTS: Readonly<
  Record<string, ReadonlyArray<{ field: string; slot: string }>>
> = {
  'private-gallery-tours-1': [{ field: 'app.private-gallery-tours.page.image.1', slot: '7' }],
  'private-gallery-tours-2': [{ field: 'app.private-gallery-tours.page.image.4', slot: '3' }],
};

export type PageRestoreBackup = {
  version: 1;
  page: PageId;
  savedAt: string;
  hadLayout: boolean;
  layout: Block[] | null;
  restoredBefore: boolean;
  visualCopy: Record<string, string>;
  visualImages: Record<string, string>;
  galleryPhotos: Record<string, string[]>;
  removedPhotos: Record<string, string[]>;
};

export class UndoOverwriteConfirmationError extends Error {
  readonly requiresConfirmation = true;
  constructor(page: PageId) {
    super(
      `Newer saved edits exist on this page (${page}). Confirm overwrite before undoing the restore.`,
    );
    this.name = 'UndoOverwriteConfirmationError';
  }
}

export function isMeaningfulRestoreBackup(backup: PageRestoreBackup): boolean {
  return (
    Object.keys(backup.visualCopy).length > 0 ||
    Object.keys(backup.visualImages).length > 0 ||
    Object.keys(backup.galleryPhotos).length > 0 ||
    Object.keys(backup.removedPhotos).length > 0 ||
    backup.hadLayout ||
    !backup.restoredBefore
  );
}

/**
 * Returns true when non-protected visible customizations have been saved on `page`
 * since the last restore (meaning Undo Restore would overwrite newer edits).
 */
export function hasPostRestoreEdits(s: Store, page: PageId): boolean {
  const prefix = `${page}/`;
  const currentBlocks = effectiveLayout(s.layouts, page);
  const protectedIds = collectProtectedBlockIds(page, currentBlocks);

  const isNonProtectedPageKey = (key: string) => {
    if (!key.startsWith(prefix)) return false;
    const blockId = blockIdFromScopedKey(key, prefix);
    return blockId === null || !protectedIds.has(blockId);
  };

  for (const record of [
    s.visualCopy ?? {},
    s.visualImages ?? {},
    s.galleryPhotos ?? {},
    s.removedPhotos ?? {},
  ]) {
    if (Object.keys(record).some(isNonProtectedPageKey)) return true;
  }

  if (Object.prototype.hasOwnProperty.call(s.layouts ?? {}, page)) {
    const defaultVisible = defaultBlocksForPage(page).filter((b) => !isProtectedBlock(page, b));
    const currentVisible = (s.layouts?.[page] ?? []).filter((b) => !isProtectedBlock(page, b));
    if (!blocksEqual(currentVisible, defaultVisible)) return true;
  }

  return false;
}

const VALID_TYPES = new Set<string>(types);

function blockIdFromScopedKey(key: string, prefix: string): string | null {
  if (!key.startsWith(prefix)) return null;
  const rest = key.slice(prefix.length);
  const slash = rest.indexOf('/');
  return slash < 0 ? null : rest.slice(0, slash);
}

function isProtectedBlock(page: PageId, block: Block): boolean {
  return Boolean(block.hidden || PROTECTED_LEGACY_SECTION_TYPES[page]?.has(block.type));
}

function collectProtectedBlockIds(page: PageId, blocks: readonly Block[]): Set<string> {
  const protectedIds = new Set<string>();
  for (const block of blocks) {
    if (isProtectedBlock(page, block)) protectedIds.add(block.id);
  }
  for (const def of defaultBlocksForPage(page)) {
    if (isProtectedBlock(page, def)) protectedIds.add(def.id);
  }
  return protectedIds;
}

function blocksEqual(a: readonly Block[], b: readonly Block[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (block, index) =>
        block.id === b[index].id &&
        block.type === b[index].type &&
        Boolean(block.hidden) === Boolean(b[index].hidden),
    )
  );
}

function materializeLegacyForProtectedBlocks(
  s: Store,
  page: PageId,
  protectedBlocks: readonly Block[],
) {
  if (s.restoredPages?.[page]) return;
  const visualCopy = (s.visualCopy ??= {});
  const visualImages = (s.visualImages ??= {});

  for (const block of protectedBlocks) {
    const prefix = `${page}/${block.id}/`;
    const legacyCopyIds = new Set<string>([
      ...(SECTION_LEGACY_COPY_IDS[block.type] ?? []),
      ...(EXTRA_PROTECTED_LEGACY_COPY_IDS[block.type] ?? []),
    ]);
    for (const field of legacyCopyIds) {
      if (s.copy[field] === undefined) continue;
      const key = prefix + field;
      if (key.length <= 350 && visualCopy[key] === undefined) {
        visualCopy[key] = s.copy[field];
      }
    }
    for (const { field, slot } of PROTECTED_LEGACY_MEDIA_SLOTS[block.type] ?? []) {
      const legacyUrl = s.media?.[slot];
      if (!legacyUrl) continue;
      const key = `${prefix}${field}//api/art/${slot}`;
      if (key.length <= 350 && visualImages[key] === undefined) {
        visualImages[key] = legacyUrl;
      }
    }
  }
}

/**
 * Safely restore a page's visible content and layout to defaults while:
 * 1. Preserving all hidden sections (including private-gallery-tours-1/-2/-4/-5
 *    and any hidden/archived section on any supported page) along with their
 *    scoped text, formatting, images, galleries, removed photo lists, and legacy fallbacks.
 * 2. Storing a recoverable pre-restore snapshot in VisualText under a reserved
 *    key (without overwriting an existing snapshot on repeated no-op restores).
 * 3. Leaving unrelated pages, global records, entries, and uploaded media intact.
 */
export function restorePageSafely(s: Store, page: PageId): void {
  const prefix = `${page}/`;
  const hadLayout = Object.prototype.hasOwnProperty.call(s.layouts ?? {}, page);
  const previousLayout = hadLayout ? (s.layouts![page] ?? []).map((b) => ({ ...b })) : null;
  const currentBlocks = effectiveLayout(s.layouts, page);
  const defaultBlocks = defaultBlocksForPage(page);
  const protectedIds = collectProtectedBlockIds(page, currentBlocks);

  const isClearedKey = (key: string) => {
    if (!key.startsWith(prefix)) return false;
    const blockId = blockIdFromScopedKey(key, prefix);
    return blockId === null || !protectedIds.has(blockId);
  };

  const backup: PageRestoreBackup = {
    version: 1,
    page,
    savedAt: new Date().toISOString(),
    hadLayout,
    layout: previousLayout,
    restoredBefore: Boolean(s.restoredPages?.[page]),
    visualCopy: {},
    visualImages: {},
    galleryPhotos: {},
    removedPhotos: {},
  };

  const visualCopy = (s.visualCopy ??= {});
  const visualImages = (s.visualImages ??= {});
  const galleryPhotos = (s.galleryPhotos ??= {});
  const removedPhotos = (s.removedPhotos ??= {});

  let clearedCount = 0;

  for (const [key, value] of Object.entries(visualCopy)) {
    if (!isClearedKey(key)) continue;
    backup.visualCopy[key] = value;
    clearedCount += 1;
  }
  for (const [key, value] of Object.entries(visualImages)) {
    if (!isClearedKey(key)) continue;
    backup.visualImages[key] = value;
    clearedCount += 1;
  }
  for (const [key, value] of Object.entries(galleryPhotos)) {
    if (!isClearedKey(key)) continue;
    backup.galleryPhotos[key] = [...value];
    clearedCount += 1;
  }
  for (const [key, value] of Object.entries(removedPhotos)) {
    if (!isClearedKey(key)) continue;
    backup.removedPhotos[key] = [...value];
    clearedCount += 1;
  }

  // Build restored layout preserving hidden sections and protected legacy sections.
  const currentById = new Map(currentBlocks.map((b) => [b.id, b]));
  const nextBlocks: Block[] = defaultBlocks.map((def) => {
    const existing = currentById.get(def.id);
    const keepHidden = Boolean(
      def.hidden || existing?.hidden || PROTECTED_LEGACY_SECTION_TYPES[page]?.has(def.type),
    );
    return { id: def.id, type: def.type, hidden: keepHidden };
  });
  const nextIds = new Set(nextBlocks.map((b) => b.id));
  for (const block of currentBlocks) {
    if (nextIds.has(block.id)) continue;
    if (isProtectedBlock(page, block)) {
      nextBlocks.push({ id: block.id, type: block.type, hidden: true });
      nextIds.add(block.id);
    }
  }

  const matchesDefault = blocksEqual(nextBlocks, defaultBlocks);
  const layoutChanged = matchesDefault
    ? hadLayout
    : !hadLayout || !blocksEqual(previousLayout ?? [], nextBlocks);
  const legacyAffected =
    !s.restoredPages?.[page] &&
    (Object.keys(s.copy ?? {}).length > 0 || Object.keys(s.media ?? {}).length > 0);
  const hasRestorableChanges = clearedCount > 0 || layoutChanged || legacyAffected;

  // Materialize legacy copy/media for protected hidden blocks before setting restoredPages[page].
  const protectedBlocksToKeep = nextBlocks.filter((b) => isProtectedBlock(page, b));
  materializeLegacyForProtectedBlocks(s, page, protectedBlocksToKeep);

  // Clear only non-protected scoped records on the target page.
  for (const key of Object.keys(backup.visualCopy)) delete visualCopy[key];
  for (const key of Object.keys(backup.visualImages)) delete visualImages[key];
  for (const key of Object.keys(backup.galleryPhotos)) delete galleryPhotos[key];
  for (const key of Object.keys(backup.removedPhotos)) delete removedPhotos[key];

  // Apply restored layout.
  const layouts = (s.layouts ??= {});
  if (matchesDefault) {
    delete layouts[page];
  } else {
    layouts[page] = nextBlocks;
  }

  (s.restoredPages ??= {})[page] = true;

  // Save pre-restore backup snapshot ONLY when meaningful customizations were
  // actually cleared or changed. Never create an empty snapshot and never
  // overwrite an existing useful backup with an empty/no-op restore.
  const bKey = restoreBackupKey(page);
  if (hasRestorableChanges && isMeaningfulRestoreBackup(backup)) {
    visualCopy[bKey] = JSON.stringify(backup);
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateBlockList(blocks: unknown): blocks is Block[] {
  if (!Array.isArray(blocks) || blocks.length > 50) return false;
  const ids = new Set<string>();
  for (const item of blocks) {
    if (!isPlainRecord(item)) return false;
    if (
      typeof item.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(item.id) ||
      typeof item.type !== 'string' ||
      !VALID_TYPES.has(item.type) ||
      typeof item.hidden !== 'boolean' ||
      ids.has(item.id)
    ) {
      return false;
    }
    ids.add(item.id);
  }
  return true;
}

function validateStringRecord(
  record: unknown,
  prefix: string,
): record is Record<string, string> {
  if (!isPlainRecord(record)) return false;
  for (const [key, value] of Object.entries(record)) {
    if (!key.startsWith(prefix) || key.length > 350 || typeof value !== 'string') return false;
  }
  return true;
}

function validateStringArrayRecord(
  record: unknown,
  prefix: string,
): record is Record<string, string[]> {
  if (!isPlainRecord(record)) return false;
  for (const [key, value] of Object.entries(record)) {
    if (
      !key.startsWith(prefix) ||
      key.length > 350 ||
      !Array.isArray(value) ||
      value.some((item) => typeof item !== 'string')
    ) {
      return false;
    }
  }
  return true;
}

export function parseRestoreBackup(raw: string | undefined, page: PageId): PageRestoreBackup | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainRecord(parsed)) return null;
  if (
    parsed.version !== 1 ||
    parsed.page !== page ||
    typeof parsed.savedAt !== 'string' ||
    typeof parsed.hadLayout !== 'boolean' ||
    typeof parsed.restoredBefore !== 'boolean'
  ) {
    return null;
  }
  if (parsed.hadLayout) {
    if (!validateBlockList(parsed.layout)) return null;
  } else if (parsed.layout !== null) {
    return null;
  }
  const prefix = `${page}/`;
  if (
    !validateStringRecord(parsed.visualCopy, prefix) ||
    !validateStringRecord(parsed.visualImages, prefix) ||
    !validateStringArrayRecord(parsed.galleryPhotos, prefix) ||
    !validateStringArrayRecord(parsed.removedPhotos, prefix)
  ) {
    return null;
  }
  return parsed as PageRestoreBackup;
}

/**
 * Recover the exact pre-restore page state captured by restorePageSafely().
 * Preserves all protected hidden sections and unrelated pages.
 * Requires explicit `confirmOverwrite: true` when newer saved edits exist on the page.
 */
export function undoPageRestore(
  s: Store,
  page: PageId,
  options: { confirmOverwrite?: boolean } = {},
): void {
  if (!isPageId(page)) throw new Error('Invalid page');
  const bKey = restoreBackupKey(page);
  const backup = parseRestoreBackup(s.visualCopy?.[bKey], page);
  if (!backup || !isMeaningfulRestoreBackup(backup)) {
    throw new Error('No restore backup is available for this page');
  }
  if (hasPostRestoreEdits(s, page) && options.confirmOverwrite !== true) {
    throw new UndoOverwriteConfirmationError(page);
  }

  const prefix = `${page}/`;
  const currentProtected = collectProtectedBlockIds(page, effectiveLayout(s.layouts, page));
  const backupProtected = collectProtectedBlockIds(
    page,
    backup.hadLayout && backup.layout ? backup.layout : defaultBlocksForPage(page),
  );
  const protectedIds = new Set<string>([...currentProtected, ...backupProtected]);

  const isNonProtectedPageKey = (key: string) => {
    if (!key.startsWith(prefix)) return false;
    const blockId = blockIdFromScopedKey(key, prefix);
    return blockId === null || !protectedIds.has(blockId);
  };

  const visualCopy = (s.visualCopy ??= {});
  const visualImages = (s.visualImages ??= {});
  const galleryPhotos = (s.galleryPhotos ??= {});
  const removedPhotos = (s.removedPhotos ??= {});

  // Clear any non-protected post-restore edits before reapplying the snapshot.
  for (const record of [visualCopy, visualImages, galleryPhotos, removedPhotos]) {
    for (const key of Object.keys(record)) {
      if (isNonProtectedPageKey(key)) delete record[key];
    }
  }

  for (const [key, value] of Object.entries(backup.visualCopy)) {
    if (isNonProtectedPageKey(key)) visualCopy[key] = value;
  }
  for (const [key, value] of Object.entries(backup.visualImages)) {
    if (isNonProtectedPageKey(key)) visualImages[key] = value;
  }
  for (const [key, value] of Object.entries(backup.galleryPhotos)) {
    if (isNonProtectedPageKey(key)) galleryPhotos[key] = [...value];
  }
  for (const [key, value] of Object.entries(backup.removedPhotos)) {
    if (isNonProtectedPageKey(key)) removedPhotos[key] = [...value];
  }

  const layouts = (s.layouts ??= {});
  if (backup.hadLayout && backup.layout) {
    layouts[page] = backup.layout.map((block) => ({ ...block }));
  } else {
    delete layouts[page];
  }

  const restoredPages = (s.restoredPages ??= {});
  if (backup.restoredBefore) {
    restoredPages[page] = true;
  } else {
    delete restoredPages[page];
  }

  delete visualCopy[bKey];
}
