// Public runtime configuration.
//
// NEXT_PUBLIC_* values are inlined at build time. The fallback is the same
// string the three call sites used before, and nothing here throws or validates,
// so a missing variable behaves exactly as it did inline.
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://nadaadvisory.com';

// Optional Senvadro developer credit destination. Set NEXT_PUBLIC_SENVADRO_URL
// (e.g. "https://senvadro.com") when the official URL is ready; when empty or
// invalid, the footer credit renders non-interactively without a link.
export const DEVELOPER_CREDIT_URL = (process.env.NEXT_PUBLIC_SENVADRO_URL ?? '').trim();
