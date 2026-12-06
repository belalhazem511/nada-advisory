// Storage-independent parts of the store: types, admin session cookie and email.
// Shared by both drivers so auth behaves identically whichever one is active.
import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

export type EntryKind = 'contact' | 'tour' | 'review';
export type Entry = {
  id: string;
  kind: EntryKind;
  name: string;
  showName?: boolean;
  email: string;
  message: string;
  date: string;
  time: string;
  topic: string;
  status: string;
  created: string;
  delivery: string;
};
export type Block = { id: string; type: string; hidden: boolean };
export type Store = {
  entries: Entry[];
  copy: Record<string, string>;
  media: Record<string, string>;
  galleryPhotos?: Record<string, string[]>;
  removedPhotos?: Record<string, string[]>;
  restoredPages?: Record<string, boolean>;
  visualCopy?: Record<string, string>;
  visualImages?: Record<string, string>;
  layouts?: Record<string, Block[]>;
};

export function equal(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const sign = (value: string) =>
  createHmac('sha256', process.env.ADMIN_SESSION_SECRET || '').update(value).digest('hex');

export function configured() {
  return (
    !!process.env.ADMIN_PASSWORD &&
    process.env.ADMIN_PASSWORD.length >= 12 &&
    (process.env.ADMIN_SESSION_SECRET || '').length >= 32
  );
}

export function session() {
  const body = String(Date.now() + 8 * 3600000) + '.' + randomUUID();
  return body + '.' + sign(body);
}

export async function authorized() {
  if (!configured()) return false;
  const value = (await cookies()).get('nada_admin')?.value || '';
  const [expiry, nonce, mac] = value.split('.');
  if (!expiry || !nonce || !mac) return false;
  const exp = Number(expiry);
  if (!Number.isFinite(exp) || exp <= Date.now()) return false;
  return equal(mac, sign(expiry + '.' + nonce));
}

export function sameOrigin(req: Request) {
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host');
  if (origin) {
    try {
      return !!host && new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  const secFetch = req.headers.get('sec-fetch-site');
  if (secFetch) return secFetch === 'same-origin';
  return false;
}

export async function notify(e: Entry) {
  if (!process.env.RESEND_API_KEY || !process.env.NOTIFY_TO || !process.env.NOTIFY_FROM)
    return 'Not configured';
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.NOTIFY_FROM,
        to: [process.env.NOTIFY_TO],
        reply_to: e.email || undefined,
        subject: `Nada Advisory: ${e.kind} request`,
        text: [
          `Kind: ${e.kind}`,
          `Name: ${e.name}`,
          `Email: ${e.email}`,
          e.topic ? `Topic: ${e.topic}` : '',
          e.date ? `Date: ${e.date}` : '',
          e.time ? `Time: ${e.time}` : '',
          '',
          e.message,
        ]
          .filter(Boolean)
          .join('\n'),
      }),
      signal: AbortSignal.timeout(10000),
    });
    return res.ok ? 'Sent' : 'Failed';
  } catch {
    return 'Failed';
  }
}
