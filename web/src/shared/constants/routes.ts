// Public pages, in sitemap order. Values are the real URLs; changing one
// changes the generated sitemap, so this tuple is the single source of truth.
export const PUBLIC_ROUTES = [
  '/',
  '/about',
  '/services',
  '/art-perspectives',
  '/private-gallery-tours',
  '/contact',
] as const;

export type PublicRoute = (typeof PUBLIC_ROUTES)[number];
