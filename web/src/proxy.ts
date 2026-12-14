import { NextResponse, type NextRequest } from 'next/server';
import { createNonceCsp, enforcedBaselineCsp } from './config/csp';

export function proxy(request: NextRequest) {
  const random = new Uint8Array(16);
  crypto.getRandomValues(random);
  const nonce = btoa(Array.from(random, (byte) => String.fromCharCode(byte)).join(''));
  const isDevelopment = process.env.NODE_ENV !== 'production';
  const candidateCsp = createNonceCsp(nonce, {
    development: isDevelopment,
    cloudinaryDeliveryOrigins: process.env.CLOUDINARY_DELIVERY_ORIGINS,
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  // Next.js reads this request policy and applies its nonce to framework scripts
  // and styles during the dynamic render. Proxy overwrites any client value.
  requestHeaders.set('Content-Security-Policy', candidateCsp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(
    'Content-Security-Policy',
    isDevelopment ? enforcedBaselineCsp : candidateCsp,
  );
  if (isDevelopment) response.headers.set('Content-Security-Policy-Report-Only', candidateCsp);
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
