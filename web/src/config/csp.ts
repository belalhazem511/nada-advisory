const cloudinaryOrigin = 'https://res.cloudinary.com';

function approvedImageOrigins(configured: string | undefined): string[] {
  const origins = new Set([cloudinaryOrigin]);
  for (const candidate of configured?.split(',') ?? []) {
    const value = candidate.trim();
    if (!value) continue;
    try {
      const url = new URL(value);
      if (
        url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        url.pathname === '/' &&
        !url.search &&
        !url.hash &&
        value.replace(/\/$/, '') === url.origin
      ) {
        origins.add(url.origin);
      }
    } catch {
      // Ignore malformed deployment configuration rather than broadening CSP.
    }
  }
  return [...origins];
}

export function createNonceCsp(
  nonce: string,
  options: { development?: boolean; cloudinaryDeliveryOrigins?: string } = {},
): string {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(nonce)) throw new Error('Invalid CSP nonce');

  const developmentScriptSource = options.development ? " 'unsafe-eval'" : '';
  const imageSources = approvedImageOrigins(options.cloudinaryDeliveryOrigins).join(' ');
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${developmentScriptSource}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${imageSources}`,
    "font-src 'self' data:",
    "connect-src 'self'",
  ].join('; ');
}

export const enforcedBaselineCsp =
  "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
