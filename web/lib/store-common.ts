// Storage-independent parts of the store: types, admin session cookie and email.
// Shared by both drivers so auth behaves identically whichever one is active.
import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { createTransport, type Transporter } from 'nodemailer';
import { SITE_URL } from '../src/config/env.public';
import { PAGE_DEFAULT_BLOCKS, RESTORE_BACKUP_PREFIX } from '../src/shared/utils/section-copy';
import { buildEmail } from './email-template';
import { logSafeError } from './safe-logging.mjs';
import { getProcessOperationGate, OperationBusyError } from './operation-gate.mjs';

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
  authState?: { sessionVersion: string };
  /** Sticky JSON-driver marker distinguishing a legacy store from lost auth state. */
  authStateInitialized?: true;
  galleryPhotos?: Record<string, string[]>;
  removedPhotos?: Record<string, string[]>;
  restoredPages?: Record<string, boolean>;
  visualCopy?: Record<string, string>;
  visualImages?: Record<string, string>;
  layouts?: Record<string, Block[]>;
};

export type PublicVisualData = Pick<
  Required<Store>,
  | 'copy'
  | 'visualCopy'
  | 'visualImages'
  | 'layouts'
  | 'galleryPhotos'
  | 'removedPhotos'
  | 'restoredPages'
  | 'media'
>;

const DEFAULT_HIDDEN_BLOCKS = new Map(
  Object.entries(PAGE_DEFAULT_BLOCKS).map(([page, blocks]) => [
    page,
    new Set(blocks.filter((block) => block.hidden).map((block) => block.id)),
  ]),
);

/** Keep hidden, removed, and internal restore-backup data out of public page payloads. */
export function publicVisualData(store: Store): PublicVisualData {
  const visibleBlocks = new Map(
    Object.entries(store.layouts ?? {}).map(([page, blocks]) => [
      page,
      new Set(blocks.filter((block) => !block.hidden).map((block) => block.id)),
    ]),
  );
  const isPublicScope = (key: string) => {
    if (key.startsWith(RESTORE_BACKUP_PREFIX)) return false;
    const pageEnd = key.indexOf('/');
    if (pageEnd < 0) return true;
    const page = key.slice(0, pageEnd);
    const blockEnd = key.indexOf('/', pageEnd + 1);
    if (blockEnd < 0) return true;
    const blockId = key.slice(pageEnd + 1, blockEnd);
    const pageBlocks = visibleBlocks.get(page);
    if (pageBlocks) return pageBlocks.has(blockId);
    const defaultHidden = DEFAULT_HIDDEN_BLOCKS.get(page);
    return !defaultHidden || !defaultHidden.has(blockId);
  };
  const visibleRecords = <T,>(record: Record<string, T> | undefined) =>
    Object.fromEntries(
      Object.entries(record ?? {}).filter(([key]) => isPublicScope(key)),
    );

  return {
    copy: store.copy ?? {},
    visualCopy: visibleRecords(store.visualCopy),
    visualImages: visibleRecords(store.visualImages),
    layouts: Object.fromEntries(
      Object.entries(store.layouts ?? {}).map(([page, blocks]) => [
        page,
        blocks.filter((block) => !block.hidden),
      ]),
    ),
    galleryPhotos: visibleRecords(store.galleryPhotos),
    removedPhotos: visibleRecords(store.removedPhotos),
    restoredPages: store.restoredPages ?? {},
    media: store.media ?? {},
  };
}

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

const MAX_SESSION_VERSION = BigInt('9223372036854775807');
const SESSION_VERSION_RE = /^(0|[1-9]\d{0,18})$/;

export class AuthStateUnavailableError extends Error {
  constructor() {
    super('Authentication state is unavailable');
    this.name = 'AuthStateUnavailableError';
  }
}

/** A validly signed session was revoked before its protected write committed. */
export class SessionAuthorizationError extends Error {
  constructor() {
    super('Sign in required');
    this.name = 'SessionAuthorizationError';
  }
}

/**
 * Raised when a SQL commit attempt failed in a way that cannot prove whether
 * the server applied the transaction. Routes must retain any already-uploaded
 * asset in this case instead of deleting an image that may now be referenced.
 */
export class PersistenceUncertainError extends Error {
  constructor(cause?: unknown) {
    super('The save result could not be confirmed.');
    this.name = 'PersistenceUncertainError';
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
  }
}

function validSessionVersion(version: string): boolean {
  if (!SESSION_VERSION_RE.test(version)) return false;
  try {
    return BigInt(version) <= MAX_SESSION_VERSION;
  } catch {
    return false;
  }
}

/** Sign a versioned eight-hour admin token; only its HMAC, nonce and version are stored by the client. */
export function createSessionToken(sessionVersion: string) {
  if (!validSessionVersion(sessionVersion)) throw new AuthStateUnavailableError();
  const body = `${Date.now() + 8 * 3600000}.${randomUUID()}.${sessionVersion}`;
  return body + '.' + sign(body);
}

/** Return a token's authenticated session version, or null for any invalid token. */
export function verifiedSessionVersion(value: string): string | null {
  const parts = value.split('.');
  if (parts.length !== 4) return null;
  const [expiry, nonce, version, mac] = parts;
  if (
    !/^[1-9]\d{0,15}$/.test(expiry) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(nonce) ||
    !validSessionVersion(version) ||
    !/^[0-9a-f]{64}$/i.test(mac)
  )
    return null;
  const exp = Number(expiry);
  if (!Number.isSafeInteger(exp) || exp <= Date.now()) return null;
  return equal(mac, sign(`${expiry}.${nonce}.${version}`)) ? version : null;
}

const bareHostname = (hostname: string) => hostname.toLowerCase().replace(/^\[|\]$/g, '');

const LOOPBACK_HOST = (hostname: string) => {
  const host = bareHostname(hostname);
  return host === 'localhost' || host === '::1' || /^127\./.test(host);
};

function parseStrictOrigin(
  raw: string,
  requireHttps: boolean,
  allowLoopbackOrIp: boolean,
): URL | null {
  const value = raw.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    const host = bareHostname(url.hostname);
    if (
      (url.protocol !== 'https:' && url.protocol !== 'http:') ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      host.includes('*') ||
      (requireHttps && url.protocol !== 'https:') ||
      (!allowLoopbackOrIp && (LOOPBACK_HOST(host) || isIP(host) !== 0))
    ) {
      return null;
    }
    return new URL(url.origin);
  } catch {
    return null;
  }
}

function parseVercelHostOrigin(raw: string | undefined): URL | null {
  const host = raw?.trim().toLowerCase();
  if (!host || /[,\s/@?#\\*]/.test(host) || LOOPBACK_HOST(host) || isIP(host) !== 0) return null;
  try {
    const url = new URL(`https://${host}`);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      url.port ||
      url.hostname !== host ||
      !url.hostname.includes('.') ||
      isIP(url.hostname) !== 0
    ) {
      return null;
    }
    return new URL(url.origin);
  } catch {
    return null;
  }
}

function trustedPreviewOrigins(): URL[] {
  const excluded = new Set<string>(['https://nadaadvisory.com']);
  const productionOrigin = parseVercelHostOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  if (productionOrigin) excluded.add(productionOrigin.origin);

  const allowed = new Map<string, URL>();
  const add = (candidate: URL | null) => {
    if (candidate && !excluded.has(candidate.origin) && !allowed.has(candidate.origin)) {
      allowed.set(candidate.origin, candidate);
    }
  };

  add(parseVercelHostOrigin(process.env.VERCEL_BRANCH_URL));
  add(parseVercelHostOrigin(process.env.VERCEL_URL));

  for (const entry of (process.env.PREVIEW_ALLOWED_ORIGINS || '').split(',')) {
    if (!entry.trim()) continue;
    add(parseStrictOrigin(entry, true, false));
  }

  return [...allowed.values()];
}

function expectedOrigins(req: Request): URL[] {
  // Vercel Preview deployments carry platform-injected deployment/branch
  // hostnames and remain isolated from Production's canonical origin.
  if (process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'preview') {
    return trustedPreviewOrigins();
  }

  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  try {
    if (configured) {
      const url = parseStrictOrigin(configured, process.env.NODE_ENV === 'production', true);
      return url ? [url] : [];
    }

    // Local development can use its loopback request origin when no public
    // origin is configured. Production uses the same approved fallback as SEO.
    const requestUrl = new URL(req.url);
    if (process.env.NODE_ENV !== 'production' && LOOPBACK_HOST(requestUrl.hostname))
      return [new URL(requestUrl.origin)];
    const fallback = new URL(SITE_URL);
    if (fallback.protocol !== 'https:' || fallback.username || fallback.password) return [];
    return [fallback];
  } catch {
    return [];
  }
}

function requestHostMatches(req: Request, expected: URL): boolean {
  const host = req.headers.get('host')?.trim();
  if (!host || /[,\s/@?#\\]/.test(host)) return false;
  try {
    const parsed = new URL(`${expected.protocol}//${host}`);
    return !parsed.username && !parsed.password && parsed.host === expected.host;
  } catch {
    return false;
  }
}

function originMatches(req: Request, expected: URL): boolean {
  const origin = req.headers.get('origin');
  if (origin !== null) {
    try {
      const parsed = new URL(origin);
      // Origin headers serialize to an origin, not a URL with path or userinfo.
      return !parsed.username && !parsed.password && parsed.origin === origin && parsed.origin === expected.origin;
    } catch {
      return false;
    }
  }

  // Fetch Metadata is a browser-controlled fallback only when the configured
  // application host also matches. Forwarded host/proto headers are ignored.
  return req.headers.get('sec-fetch-site') === 'same-origin';
}

export function sameOrigin(req: Request) {
  const allowed = expectedOrigins(req);
  if (!allowed.length) return false;
  return allowed.some(
    (expected) => requestHostMatches(req, expected) && originMatches(req, expected),
  );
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
const smtpGate = getProcessOperationGate('smtp-notifications', 2, 4);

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
    const release = await smtpGate.acquire();
    try {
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
    } finally {
      release();
    }
    return 'Sent';
  } catch (error) {
    if (!(error instanceof OperationBusyError)) logSafeError('notify', 'SMTP send', error);
    else logSafeError('notify', 'SMTP capacity', error);
    return 'Failed';
  }
}
