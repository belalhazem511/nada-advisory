#!/usr/bin/env node
/**
 * Offline, strictly local JSON homepage recovery utility (Phase 08.7).
 *
 * Reads a recovery candidate JSON file (e.g. artifacts/recovery/NADA_Home_Recovery_Candidate.json),
 * validates every layout block, section type, key, and order value, and merges ONLY the intended
 * homepage fields into an isolated local JSON store without overwriting unrelated pages, entries,
 * auth state, restoredPages, or media references.
 *
 * SAFETY INTERLOCKS:
 *  - Never connects to SQL Server, Cloudinary, or SMTP.
 *  - Refuses to execute if DATABASE_CONNECTION_STRING is set or STORE_DRIVER indicates sqlserver.
 *  - Never invoked during normal Next.js startup.
 *
 * Usage:
 *   node web/scripts/apply-home-recovery.mjs \
 *     --candidate artifacts/recovery/NADA_Home_Recovery_Candidate.json \
 *     --target <isolated-dir>/store.json \
 *     [--include-reviewed] [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VALID_SECTION_TYPES = new Set(
  JSON.parse(fs.readFileSync(path.join(__dirname, '../lib/section-types.json'), 'utf8')),
);

const BLOCK_ID_RE = /^[a-zA-Z0-9_-]{1,100}$/;
const FIELD_KEY_RE = /^[\w./:-]+$/;
const ORDER_KEY_RE = /^home\/[\w-]{1,100}\/order:[\w.-]{1,120}$/;

function assertPlainObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object.`);
  }
}

export function validateLayoutBlocks(blocks, label = 'candidateOverlay.layouts.home') {
  if (!Array.isArray(blocks) || blocks.length === 0 || blocks.length > 50) {
    throw new Error(`${label} must be a non-empty array of at most 50 blocks.`);
  }
  const seen = new Set();
  return blocks.map((item, idx) => {
    assertPlainObject(item, `${label}[${idx}]`);
    const { id, type, hidden } = item;
    if (typeof id !== 'string' || !BLOCK_ID_RE.test(id)) {
      throw new Error(`${label}[${idx}].id "${String(id)}" is invalid.`);
    }
    if (typeof type !== 'string' || !VALID_SECTION_TYPES.has(type)) {
      throw new Error(`${label}[${idx}].type "${String(type)}" is not a supported section type.`);
    }
    if (typeof hidden !== 'boolean') {
      throw new Error(`${label}[${idx}].hidden must be a boolean.`);
    }
    if (seen.has(id)) {
      throw new Error(`${label} contains duplicate block id "${id}".`);
    }
    seen.add(id);
    return { id, type, hidden };
  });
}

export function validateHomeVisualCopy(record, label = 'candidateOverlay.visualCopy') {
  assertPlainObject(record, label);
  const validated = {};
  for (const [key, value] of Object.entries(record)) {
    if (typeof key !== 'string' || key.length > 350 || !FIELD_KEY_RE.test(key)) {
      throw new Error(`${label} key "${String(key)}" is invalid.`);
    }
    if (!key.startsWith('home/')) {
      throw new Error(`${label} key "${key}" is outside the homepage ("home/") scope.`);
    }
    if (typeof value !== 'string' || value.length > 10000) {
      throw new Error(`${label}[${key}] must be a string <= 10000 chars.`);
    }
    if (key.includes('/order:')) {
      if (!ORDER_KEY_RE.test(key)) {
        throw new Error(`${label} order key "${key}" does not match allowed pattern.`);
      }
      let items;
      try {
        items = JSON.parse(value);
      } catch {
        throw new Error(`${label}[${key}] must be valid JSON array text.`);
      }
      if (
        !Array.isArray(items) ||
        items.length > 100 ||
        items.some((x) => typeof x !== 'string' || x.length > 120 || !FIELD_KEY_RE.test(x)) ||
        new Set(items).size !== items.length
      ) {
        throw new Error(`${label}[${key}] contains invalid order items.`);
      }
    }
    validated[key] = value;
  }
  return validated;
}

export function validateHomeImageMap(record, label) {
  if (record === undefined) return {};
  assertPlainObject(record, label);
  const validated = {};
  for (const [key, value] of Object.entries(record)) {
    if (typeof key !== 'string' || key.length > 350 || !key.startsWith('home/')) {
      throw new Error(`${label} key "${String(key)}" must be scoped to home/ (<= 350 chars).`);
    }
    if (typeof value !== 'string' || !value.trim() || value.length > 400) {
      throw new Error(`${label}[${key}] must be a non-empty image URL/reference <= 400 chars.`);
    }
    validated[key] = value.trim();
  }
  return validated;
}

/**
 * Derive verified component-level CMS mappings from `reviewOnly` when explicitly requested.
 * Does NOT invent text: reads exclusively from candidate.reviewOnly.
 */
export function buildReviewedVisualCopy(candidate, layout) {
  const reviewOnly = candidate?.reviewOnly;
  if (!reviewOnly) return {};
  assertPlainObject(reviewOnly, 'reviewOnly');
  const out = {};

  const perspectivesBlock = layout.find((b) => b.type === 'art-perspectives-2');
  if (perspectivesBlock) {
    const scope = `home/${perspectivesBlock.id}`;
    if (Array.isArray(reviewOnly.perspectivesHeading) && reviewOnly.perspectivesHeading.length === 2) {
      const [eyebrow, heading] = reviewOnly.perspectivesHeading;
      if (typeof eyebrow !== 'string' || typeof heading !== 'string') {
        throw new Error('reviewOnly.perspectivesHeading entries must be strings.');
      }
      // Split heading at the final word so the approved serif + italic <em> emphasis is preserved.
      const trimmedHeading = heading.trim();
      const lastSpace = trimmedHeading.lastIndexOf(' ');
      out[`${scope}/app/art-perspectives/page:1`] = eyebrow.trim();
      if (lastSpace > 0) {
        out[`${scope}/app/art-perspectives/page:2`] = trimmedHeading.slice(0, lastSpace + 1);
        out[`${scope}/app.art-perspectives.page.extra.1`] = trimmedHeading.slice(lastSpace + 1);
      } else {
        out[`${scope}/app/art-perspectives/page:2`] = trimmedHeading;
        out[`${scope}/app.art-perspectives.page.extra.1`] = '';
      }
    }

    if (Array.isArray(reviewOnly.interestOrder) && reviewOnly.interestOrder.length === 5) {
      for (let i = 0; i < reviewOnly.interestOrder.length; i += 1) {
        const label = reviewOnly.interestOrder[i];
        if (typeof label !== 'string' || !label.trim()) {
          throw new Error(`reviewOnly.interestOrder[${i}] must be a non-empty string.`);
        }
        out[`${scope}/interest.${i}`] = label.trim();
      }
    }
  }

  return validateHomeVisualCopy(out, 'reviewOnly');
}

/**
 * Pure, non-destructive merge of validated homepage recovery records into an existing store object.
 * Never alters unrelated pages, entries, authState, copy, media, or restoredPages flags.
 */
export function mergeHomeRecovery(baseStore, candidate, options = {}) {
  assertPlainObject(candidate, 'candidate');
  assertPlainObject(candidate.candidateOverlay, 'candidateOverlay');
  assertPlainObject(candidate.candidateOverlay.layouts, 'candidateOverlay.layouts');

  const homeLayout = validateLayoutBlocks(candidate.candidateOverlay.layouts.home);
  if (homeLayout.some((b) => b.type === 'art-perspectives-3' && !b.hidden)) {
    throw new Error('art-perspectives-3 must not be visible on the reconstructed homepage.');
  }

  const overlayCopy = validateHomeVisualCopy(candidate.candidateOverlay.visualCopy ?? {});
  const reviewedCopy = options.includeReviewed
    ? buildReviewedVisualCopy(candidate, homeLayout)
    : {};
  const overlayImages = validateHomeImageMap(
    candidate.candidateOverlay.visualImages,
    'candidateOverlay.visualImages',
  );

  const next = structuredClone({
    entries: [],
    copy: {},
    media: {},
    galleryPhotos: {},
    removedPhotos: {},
    restoredPages: {},
    visualCopy: {},
    visualImages: {},
    layouts: {},
    ...(baseStore ?? {}),
  });

  next.layouts = { ...(next.layouts ?? {}), home: homeLayout };
  next.visualCopy = {
    ...(next.visualCopy ?? {}),
    // Preserve migration markers so read-time migrations do not alter the recovered layout.
    'global/site:perspectives-merged-v1':
      next.visualCopy?.['global/site:perspectives-merged-v1'] ?? '1',
    'global/site:client-revisions-v1':
      next.visualCopy?.['global/site:client-revisions-v1'] ?? '1',
    ...overlayCopy,
    ...reviewedCopy,
  };
  if (Object.keys(overlayImages).length > 0) {
    next.visualImages = { ...(next.visualImages ?? {}), ...overlayImages };
  }
  // Keep restoredPages untouched (including restoredPages.home) per candidate safety rules.

  return {
    store: next,
    summary: {
      layoutBlocks: homeLayout.length,
      visibleBlocks: homeLayout.filter((b) => !b.hidden).map((b) => `${b.id} (${b.type})`),
      hiddenBlocks: homeLayout.filter((b) => b.hidden).map((b) => `${b.id} (${b.type})`),
      appliedOverlayCopyKeys: Object.keys(overlayCopy),
      appliedReviewedCopyKeys: Object.keys(reviewedCopy),
      appliedImageKeys: Object.keys(overlayImages),
      restoredPagesPreserved: next.restoredPages,
    },
  };
}

export function assertLocalIsolation(env = process.env) {
  const driver = String(env.STORE_DRIVER || '').trim().toLowerCase();
  if (driver && driver !== 'json') {
    throw new Error(`Refusing to run recovery utility with STORE_DRIVER="${driver}". Must be "json".`);
  }
  if (String(env.DATABASE_CONNECTION_STRING || '').trim()) {
    throw new Error('Refusing to run recovery utility while DATABASE_CONNECTION_STRING is set.');
  }
}

function parseCliArgs(argv) {
  const args = { candidate: '', target: '', includeReviewed: false, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--candidate') args.candidate = argv[++i] || '';
    else if (token === '--target') args.target = argv[++i] || '';
    else if (token === '--include-reviewed') args.includeReviewed = true;
    else if (token === '--dry-run') args.dryRun = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  if (!args.candidate || !args.target) {
    throw new Error('Required arguments: --candidate <json> --target <store.json>');
  }
  return args;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    assertLocalIsolation(process.env);
    const args = parseCliArgs(process.argv.slice(2));
    const candidatePath = path.resolve(args.candidate);
    const targetPath = path.resolve(args.target);
    const candidate = JSON.parse(fs.readFileSync(candidatePath, 'utf8'));
    const existing = fs.existsSync(targetPath)
      ? JSON.parse(fs.readFileSync(targetPath, 'utf8'))
      : {};
    const { store, summary } = mergeHomeRecovery(existing, candidate, {
      includeReviewed: args.includeReviewed,
    });
    if (!args.dryRun) {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      const tmp = `${targetPath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
      fs.renameSync(tmp, targetPath);
    }
    console.log(
      JSON.stringify(
        {
          mode: args.dryRun ? 'dry-run' : 'applied-local-json',
          candidatePath,
          targetPath,
          summary,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.error('Recovery utility failed:', err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
