import type { Store } from './store-common';

const marker = 'global/site:client-revisions-v1';
const toursBookingLegacyIds = [
  'app/private-gallery-tours/page:9',
  'app.private-gallery-tours.page.extra.5',
  'app.private-gallery-tours.page.extra.6',
  'app/private-gallery-tours/page:10',
];

function copyScopedPrefix(
  s: Store,
  fromPrefix: string,
  toPrefix: string,
) {
  const records = [
    (s.visualCopy ??= {}),
    (s.visualImages ??= {}),
    (s.galleryPhotos ??= {}),
    (s.removedPhotos ??= {}),
  ] as Record<string, string | string[]>[];

  for (const record of records) {
    for (const [key, value] of Object.entries(record)) {
      if (!key.startsWith(fromPrefix)) continue;
      const targetKey = toPrefix + key.slice(fromPrefix.length);
      if (targetKey.length <= 350 && record[targetKey] === undefined) {
        record[targetKey] = Array.isArray(value) ? [...value] : value;
      }
    }
  }
}

/**
 * Runs on reads/mutations once per store (persisted with the next ordinary write).
 * 1) Inserts the shared booking section into custom Home layouts after home-7 and
 *    copies any existing tours booking customizations into an independent scope.
 * 2) Hides non-booking blocks in custom Private Gallery Tours layouts without deleting
 *    any stored CMS text, layouts, or media references.
 */
export function applyClientRevisions(s: Store): Store {
  const visual = (s.visualCopy ??= {});
  if (visual[marker] === '1') return s;

  const toursLayout = s.layouts?.['private-gallery-tours'];
  const toursBookingBlock = toursLayout?.find((b) => b.type === 'private-gallery-tours-3');
  const toursBookingId = toursBookingBlock?.id ?? 'private-gallery-tours-3';
  const fromPrefix = `private-gallery-tours/${toursBookingId}/`;

  const homeLayout = s.layouts?.home;
  if (
    homeLayout &&
    homeLayout.length > 0 &&
    !homeLayout.some((b) => b.type === 'private-gallery-tours-3')
  ) {
    const tourIdx = homeLayout.findIndex((b) => b.type === 'home-7');
    const reviewIdx = homeLayout.findIndex((b) => b.type === 'home-8');
    if (tourIdx >= 0 || reviewIdx >= 0) {
      const insertAt = tourIdx >= 0 ? tourIdx + 1 : reviewIdx;
      const ids = new Set(homeLayout.map((b) => b.id));
      let homeBookingId = 'home-booking';
      while (ids.has(homeBookingId)) homeBookingId += '-copy';
      const nextHome = [...homeLayout];
      nextHome.splice(insertAt, 0, {
        id: homeBookingId,
        type: 'private-gallery-tours-3',
        hidden: false,
      });
      s.layouts!.home = nextHome;
      const toPrefix = `home/${homeBookingId}/`;
      copyScopedPrefix(s, fromPrefix, toPrefix);
      if (!s.restoredPages?.['private-gallery-tours']) {
        for (const id of toursBookingLegacyIds) {
          if (s.copy[id] !== undefined && visual[toPrefix + id] === undefined) {
            visual[toPrefix + id] = s.copy[id];
          }
        }
      }
    }
  } else if (homeLayout === undefined) {
    // Default Home layout uses HOME_DEFAULTS, whose booking block ID is 'private-gallery-tours-3'.
    copyScopedPrefix(s, fromPrefix, 'home/private-gallery-tours-3/');
  }

  if (toursLayout && toursLayout.length > 0) {
    s.layouts!['private-gallery-tours'] = toursLayout.map((b) =>
      b.type === 'private-gallery-tours-3'
        ? { ...b, hidden: false }
        : { ...b, hidden: true },
    );
  }

  visual[marker] = '1';
  return s;
}
