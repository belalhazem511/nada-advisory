// Section type ids, in catalog order. These strings are persisted in saved page
// layouts and sent to /api/visual, so they must never drift from
// lib/section-types.json; tests/api-smoke.cjs asserts the two are equal.
export const SECTION_TYPES = [
  'home-1',
  'home-2',
  'home-3',
  'home-4',
  'home-5',
  'home-6',
  'home-7',
  'home-8',
  'about-1',
  'about-2',
  'about-3',
  'about-4',
  'about-5',
  'services-1',
  'services-2',
  'services-3',
  'services-4',
  'art-perspectives-1',
  'art-perspectives-2',
  'art-perspectives-3',
  'art-perspectives-4',
  'private-gallery-tours-1',
  'private-gallery-tours-2',
  'private-gallery-tours-3',
  'private-gallery-tours-4',
  'private-gallery-tours-5',
  'contact-1',
] as const;

export type SectionType = (typeof SECTION_TYPES)[number];
