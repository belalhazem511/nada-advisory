import { NextResponse as R } from 'next/server';
import {
  FixedWindowRateLimiter,
  readJsonObject,
  requestRateLimitKey,
  RequestBodyError,
  SUBMISSION_BODY_LIMIT_BYTES,
} from '../../../../lib/api-guards';
import { change, notify, read, sameOrigin, type Entry } from '../../../../lib/store';
import { randomUUID } from 'node:crypto';
import { OperationBusyError } from '../../../../lib/operation-gate.mjs';
export const runtime = 'nodejs';
const limits = new FixedWindowRateLimiter(8, 600000);

function isCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return R.json({ error: 'Invalid origin' }, { status: 403 });
  const limit = limits.consume(requestRateLimitKey(req));
  if (!limit.allowed)
    return R.json(
      { error: 'Please try again later.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } },
    );
  try {
    const b = await readJsonObject<Record<string, any>>(req, SUBMISSION_BODY_LIMIT_BYTES);
    const str = (k: string) => (typeof b[k] === 'string' ? b[k].trim() : '');
    const kind = b.kind;
    if (
      !['contact', 'tour', 'review'].includes(kind) ||
      !str('name') ||
      str('name').length > 120 ||
      !/^\S+@\S+\.\S+$/.test(str('email')) ||
      str('email').length > 254 ||
      str('topic').length > 150 ||
      str('message').length > 5000 ||
      (!str('message') && kind !== 'tour') ||
      b.consent !== true ||
      str('website')
    )
      return R.json({ error: 'Please check the required fields.' }, { status: 400 });
    if (
      kind === 'tour' &&
      (!isCalendarDate(str('date')) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(str('time')) ||
        str('date') <
          new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Toronto',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date()))
    )
      return R.json({ error: 'Choose a valid future date and time.' }, { status: 400 });
    const e: Entry = {
      id: randomUUID(),
      kind,
      name: str('name'),
      email: str('email'),
      message: str('message'),
      date: str('date'),
      time: str('time'),
      topic: str('topic'),
      created: new Date().toISOString(),
      status: kind === 'review' ? 'Pending' : 'New',
      delivery: 'Pending',
    };
    await change((s) => {
      s.entries.unshift(e);
    });
    const delivery = await notify(e);
    await change((s) => {
      const row = s.entries.find((x) => x.id === e.id);
      if (row) row.delivery = delivery;
    });
    return R.json({ ok: true });
  } catch (error) {
    if (error instanceof OperationBusyError)
      return R.json(
        { error: error.message },
        { status: 503, headers: { 'Retry-After': String(error.retryAfterSeconds) } },
      );
    if (error instanceof RequestBodyError)
      return R.json({ error: error.message }, { status: error.status });
    return R.json({ error: 'Unable to save your request. Please try again.' }, { status: 500 });
  }
}
export async function GET() {
  const s = await read();
  return R.json(
    s.entries
      .filter((e) => e.kind === 'review' && e.status === 'Published')
      .map(({ id, name, message, showName }) => ({
        id,
        name: showName === false ? '' : name,
        message,
      })),
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
