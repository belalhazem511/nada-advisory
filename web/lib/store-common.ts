// Storage-independent parts of the store: types, admin session cookie and email.
// Shared by both drivers so auth behaves identically whichever one is active.
import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { createTransport, type Transporter } from 'nodemailer';
import { buildEmail } from './email-template';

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

type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  from: string;
  to: string;
};

function smtpConfig(): SmtpConfig | null {
  const host = (process.env.SMTP_HOST || '').trim();
  const from = (process.env.NOTIFY_FROM || '').trim();
  const to = (process.env.NOTIFY_TO || '').trim();
  const port = Number((process.env.SMTP_PORT || '587').trim());
  if (!host || !from || !to || !Number.isInteger(port) || port <= 0 || port > 65535) return null;
  return {
    host,
    port,
    secure: (process.env.SMTP_SECURE || '').trim().toLowerCase() === 'true' || port === 465,
    user: (process.env.SMTP_USER || '').trim(),
    password:
      process.env.SMTP_PASSWORD || process.env.APP_PASSWORD || process.env.SMTP_PASS || '',
    from,
    to,
  };
}

let transport: { key: string; client: Transporter } | null = null;

function smtpClient(config: SmtpConfig) {
  const key = `${config.host}:${config.port}:${config.secure}:${config.user}:${config.from}`;
  if (transport?.key === key) return transport.client;
  const client = createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.user ? { user: config.user, pass: config.password } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    tls: { minVersion: 'TLSv1.2' },
  });
  transport = { key, client };
  return client;
}

/**
 * Dashboard link for the notification. Returns '' for loopback/private hosts:
 * a mail client cannot open 127.0.0.1, and a link to a private address is a
 * strong spam/phishing signal for Gmail and Outlook.
 */
function adminUrl() {
  const base = (process.env.APP_URL || process.env.NEXT_PUBLIC_SITE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (!base) return '';
  try {
    const url = new URL(base);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const isPrivate =
      host === 'localhost' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.localhost') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host);
    return isPrivate ? '' : `${base}/admin`;
  } catch {
    return '';
  }
}

/** Sends the owner notification. Reviews are not emailed ('Not applicable'). */
export async function notify(e: Entry) {
  if (e.kind === 'review') return 'Not applicable';
  const config = smtpConfig();
  if (!config) {
    const missing = ['SMTP_HOST', 'NOTIFY_FROM', 'NOTIFY_TO'].filter((key) => !(process.env[key] || '').trim());
    if (
      !missing.length &&
      (process.env.SMTP_USER || '').trim() &&
      !(process.env.SMTP_PASSWORD || process.env.APP_PASSWORD || process.env.SMTP_PASS || '')
    ) {
      missing.push('APP_PASSWORD');
    }
    console.warn(
      `[notify] SMTP is not configured, so this ${e.kind} request was saved but not emailed. ` +
        `Missing in web/.env: ${missing.length ? missing.join(', ') : 'SMTP_PORT is invalid'}.`,
    );
    return 'Not configured';
  }
  try {
    const mail = buildEmail(e, adminUrl());
    await smtpClient(config).sendMail({
      // A display name and a bare X-Mailer are small but real spam-score inputs.
      from: { name: 'Nada Advisory Website', address: config.from },
      to: config.to,
      replyTo: e.email ? { name: e.name, address: e.email } : undefined,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      xMailer: false,
      headers: { 'X-Nada-Request-Id': e.id },
    });
    return 'Sent';
  } catch (error) {
    console.error('[notify] SMTP send failed:', error instanceof Error ? error.message : error);
    return 'Failed';
  }
}
