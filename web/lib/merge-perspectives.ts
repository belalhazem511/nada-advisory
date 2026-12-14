import type { Store, Block } from './store-common';
import {
  HOME_BEFORE_MERGE,
  PERSPECTIVES_DEFAULTS,
  HOME_NAV,
} from '../src/shared/constants/home-layout';

const marker = 'global/site:perspectives-merged-v1';
const defaults = (types: string[]): Block[] =>
  types.map((type) => ({ id: type, type, hidden: false }));
/** Runs on reads, and is persisted with the next ordinary store transaction.
 * Preserve the old page data as a backup; migrate scoped edits with block IDs.
 * A persisted marker prevents resurrecting sections the owner later removes. */
export function mergePerspectives(s: Store): Store {
  const visual = (s.visualCopy ??= {});
  if (visual[marker] === '1') return s;
  const layouts = (s.layouts ??= {});
  const home = [...(layouts.home ?? defaults(HOME_BEFORE_MERGE))];
  const old = layouts['art-perspectives'] ?? defaults(PERSPECTIVES_DEFAULTS);
  const records = [
    visual,
    (s.visualImages ??= {}),
    (s.galleryPhotos ??= {}),
    (s.removedPhotos ??= {}),
  ] as Record<string, string | string[]>[];
  const ids = new Set(home.map((b) => b.id));
  const moved: Block[] = [];
  for (const b of old) {
    // Closing CTA is consolidated into the invitation; keep it hidden in the editor.
    let id = b.id;
    if (ids.has(id)) {
      let n = 1;
      while (ids.has(`perspectives-${n}`)) n++;
      id = `perspectives-${n}`;
    }
    ids.add(id);
    moved.push({ ...b, id, hidden: b.hidden || b.type === 'art-perspectives-4' });
    const from = `art-perspectives/${b.id}/`,
      to = `home/${id}/`;
    for (const record of records)
      for (const [key, value] of Object.entries(record))
        if (key.startsWith(from)) record[to + key.slice(from.length)] = value;
  }
  if (!home.some((b) => b.type === 'home-6' && !b.hidden)) {
    let id = 'home-6';
    let n = 1;
    while (ids.has(id)) id = `home-discovery-${n++}`;
    const at = home.findIndex((b) => b.type === 'home-7' || b.type === 'home-8');
    home.splice(at < 0 ? home.length : at, 0, { id, type: 'home-6', hidden: false });
    ids.add(id);
  }
  let insert = home.findIndex((b) => b.type === 'home-7' || b.type === 'home-8');
  if (insert < 0) insert = home.length;
  home.splice(insert, 0, ...moved);
  if (!home.some((b) => b.type === 'home-7' && !b.hidden)) {
    let id = 'home-7';
    let n = 1;
    while (ids.has(id)) id = `home-tour-${n++}`;
    const at = home.findIndex((b) => b.type === 'home-8');
    home.splice(at < 0 ? home.length : at, 0, { id, type: 'home-7', hidden: false });
  }
  for (const b of home.filter((b) => b.type === 'home-7')) {
    const prefix = `home/${b.id}/`;
    visual[prefix + 'app.page.extra.17'] = 'Experience art at';
    visual[prefix + 'app.page.extra.18'] = 'your local galleries.';
    visual[prefix + 'app/page:25'] = 'Discover private tours';
  }
  for (const b of home.filter((b) => b.type === 'home-6'))
    visual[`home/${b.id}/app/page:22`] = 'EXPLORE THE COLLECTION';
  layouts.home = home;
  visual['global/order:navigation'] = JSON.stringify(HOME_NAV);
  visual[marker] = '1';
  return s;
}
