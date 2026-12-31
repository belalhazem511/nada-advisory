import type { Block } from '../types/visual';
import { HOME_DEFAULTS } from '../constants/home-layout';
import type { SectionType } from '../constants/sections';

export const PAGE_IDS = ['home', 'about', 'services', 'private-gallery-tours', 'contact'] as const;
export type PageId = (typeof PAGE_IDS)[number];

export const RESTORE_BACKUP_PREFIX = 'global/site:restore-backup:';
export const restoreBackupKey = (page: PageId) => `${RESTORE_BACKUP_PREFIX}${page}`;

export const PAGE_LABELS: Record<PageId, string> = {
  home: 'Home',
  about: 'About',
  services: 'Services',
  'private-gallery-tours': 'Private Gallery Tours',
  contact: 'Contact',
};

export const TOURS_DEFAULT_BLOCKS: readonly Block[] = [
  { id: 'private-gallery-tours-1', type: 'private-gallery-tours-1', hidden: true },
  { id: 'private-gallery-tours-2', type: 'private-gallery-tours-2', hidden: true },
  { id: 'private-gallery-tours-3', type: 'private-gallery-tours-3', hidden: false },
  { id: 'private-gallery-tours-4', type: 'private-gallery-tours-4', hidden: true },
  { id: 'private-gallery-tours-5', type: 'private-gallery-tours-5', hidden: true },
];

export const PAGE_DEFAULT_BLOCKS: Record<PageId, readonly Block[]> = {
  home: HOME_DEFAULTS.map((type) => ({ id: type, type, hidden: false })),
  about: ['about-1', 'about-2', 'about-3', 'about-4', 'about-5'].map((type) => ({
    id: type,
    type,
    hidden: false,
  })),
  services: ['services-1', 'services-2', 'services-3', 'services-4'].map((type) => ({
    id: type,
    type,
    hidden: false,
  })),
  'private-gallery-tours': TOURS_DEFAULT_BLOCKS,
  contact: [{ id: 'contact-1', type: 'contact-1', hidden: false }],
};

export function isPageId(value: unknown): value is PageId {
  return typeof value === 'string' && (PAGE_IDS as readonly string[]).includes(value);
}

export function defaultBlocksForPage(page: string): Block[] {
  if (!isPageId(page)) return [];
  return PAGE_DEFAULT_BLOCKS[page].map((block) => ({ ...block }));
}

export function effectiveLayout(
  layouts: Record<string, Block[]> | undefined,
  page: string,
): Block[] {
  return (layouts?.[page] ?? defaultBlocksForPage(page)).map((block) => ({ ...block }));
}

/** Primary page heroes, anchor indexes, and the contact page layout must not be duplicated. */
export const STRUCTURAL_SECTION_TYPES: ReadonlySet<string> = new Set<SectionType>([
  'home-1',
  'about-1',
  'services-1',
  'services-2',
  'private-gallery-tours-1',
  'contact-1',
]);

export function isStructuralSection(type: string): boolean {
  return STRUCTURAL_SECTION_TYPES.has(type);
}

export const COPY_COMPATIBLE_DESTINATIONS: Readonly<Record<string, readonly PageId[]>> = {
  'home-2': ['home', 'about', 'services', 'private-gallery-tours'],
  'home-3': ['home', 'about', 'services', 'private-gallery-tours', 'contact'],
  'home-4': ['home', 'about', 'services', 'private-gallery-tours'],
  'home-5': ['home', 'about', 'services', 'private-gallery-tours'],
  'home-6': ['home', 'about', 'services', 'private-gallery-tours'],
  'home-7': ['home', 'about', 'services'],
  'home-8': ['home', 'about', 'services', 'private-gallery-tours'],
  'about-2': ['home', 'about', 'services', 'private-gallery-tours', 'contact'],
  'about-3': ['home', 'about', 'services', 'private-gallery-tours', 'contact'],
  'about-4': ['home', 'about', 'services', 'private-gallery-tours', 'contact'],
  'about-5': ['home', 'private-gallery-tours'],
  'services-3': ['home', 'about', 'services', 'private-gallery-tours'],
  'services-4': ['home', 'about', 'services', 'private-gallery-tours'],
  'art-perspectives-1': ['home', 'about', 'services', 'private-gallery-tours', 'contact'],
  'art-perspectives-2': ['home', 'about', 'services', 'private-gallery-tours', 'contact'],
  'art-perspectives-3': ['home', 'about', 'services', 'private-gallery-tours'],
  'art-perspectives-4': ['home', 'about', 'services'],
  'private-gallery-tours-2': ['home', 'about', 'services', 'private-gallery-tours', 'contact'],
  'private-gallery-tours-3': ['home', 'about', 'services', 'private-gallery-tours'],
  'private-gallery-tours-4': ['home', 'about', 'services', 'private-gallery-tours'],
  'private-gallery-tours-5': ['home', 'about', 'services', 'private-gallery-tours'],
};

export function compatibleDestinations(type: string): readonly PageId[] {
  if (isStructuralSection(type)) return [];
  return COPY_COMPATIBLE_DESTINATIONS[type] ?? [];
}

export function isCopyCompatible(type: string, destination: string): destination is PageId {
  return isPageId(destination) && compatibleDestinations(type).includes(destination);
}

/** Legacy store.copy field IDs owned by each section type so copy-section preserves
 *  only that section's text without importing unrelated keys from other pages. */
export const SECTION_LEGACY_COPY_IDS: Readonly<Record<string, readonly string[]>> = {
  'home-2': [
    'components/gallery-v4:1',
    'components/gallery-v4:2',
    'components/gallery-v4:3',
    'components/gallery-v4:4',
    'components/gallery-v4:5',
    'components/gallery-v4:6',
    'components/gallery-v4:7',
  ],
  'home-3': ['app/page:7', 'app/page:8', 'app/page:9'],
  'home-4': ['app/page:10', 'app/page:11', 'app/page:12', 'app/page:13', 'app/page:14'],
  'home-5': [
    'app/page:15',
    'app/page:16',
    'app/page:17',
    'app/page:18',
    'service.0.title',
    'service.0.body',
    'service.1.title',
    'service.1.body',
    'service.2.title',
    'service.2.body',
    'components/gallery-v4:8',
  ],
  'home-6': ['app/page:19', 'app/page:20', 'app/page:21'],
  'home-7': ['app/page:23', 'app/page:24', 'app/page:25'],
  'home-8': ['app/page:26', 'app/page:28', 'app/page:29', 'app/page:30'],
  'about-2': ['app/about/page:1', 'app/about/page:2', 'app/about/page:3'],
  'about-3': [
    'app/about/page:4',
    'app/about/page:5',
    'app/about/page:6',
    'app/about/page:7',
    'app/about/page:8',
    'app/about/page:9',
    'app/about/page:10',
  ],
  'about-4': ['app/about/page:11', 'app/about/page:12', 'app/about/page:13'],
  'services-3': [
    'app/services/page:1',
    'service.0.title',
    'service.0.body',
    'service.0.detail',
    'service.1.title',
    'service.1.body',
    'service.1.detail',
    'service.2.title',
    'service.2.body',
    'service.2.detail',
  ],
  'art-perspectives-1': ['hero.03.title', 'hero.03.accent', 'hero.03.description'],
  'art-perspectives-2': ['app/art-perspectives/page:1', 'app/art-perspectives/page:2'],
  'art-perspectives-3': ['app/art-perspectives/page:3', 'app/art-perspectives/page:4'],
  'private-gallery-tours-2': [
    'app/private-gallery-tours/page:5',
    'app/private-gallery-tours/page:6',
    'app/private-gallery-tours/page:7',
    'app/private-gallery-tours/page:8',
  ],
  'private-gallery-tours-3': ['app/private-gallery-tours/page:9', 'app/private-gallery-tours/page:10'],
  'private-gallery-tours-4': ['app/private-gallery-tours/page:11', 'app/private-gallery-tours/page:12'],
};
