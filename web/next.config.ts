import type { NextConfig } from 'next';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // nodemailer is a CommonJS package with optional requires; leave it to Node.
  serverExternalPackages: ['nodemailer'],
  // mediaRoot() resolves a runtime MEDIA_ROOT, so Turbopack traces the whole
  // project into server output. Keep documentation and temporary QA artifacts
  // out of that trace; runtime code, Sharp natives, and media paths remain.
  // The `*` route key applies to every server trace, including next-server.
  outputFileTracingExcludes: {
    '*': ['**/*.md', 'tmp_712a_*'],
  },
  images: { formats: ['image/avif', 'image/webp'] },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
    ];
  },
};

export default nextConfig;
