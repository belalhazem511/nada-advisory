// Renders the owner notification for a new submission. Kept separate from
// store-common so the transport code stays short and this stays pure/testable.
import type { Entry } from './store-common';

export type EmailContent = { subject: string; text: string; html: string };

const TIME_ZONE = 'America/Toronto';

const KIND_LABEL: Record<Entry['kind'], string> = {
  tour: 'Private gallery tour request',
  contact: 'General enquiry',
  review: 'Client review',
};

const HEADLINE: Record<Entry['kind'], string> = {
  tour: 'New private tour request',
  contact: 'New enquiry',
  review: 'New client review',
};

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character,
  );
}

/** 'YYYY-MM-DD' -> 'Thursday 4 March 2027' (UTC-noon anchor avoids day shifts). */
export function longDate(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function shortDate(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/** ISO instant -> 'Sat, Dec 6, 2026, 16:42 EST'. */
export function montrealStamp(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-CA', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: TIME_ZONE,
    timeZoneName: 'short',
  }).format(date);
}

function subjectFor(entry: Entry) {
  if (entry.kind === 'tour') {
    const when = [entry.date ? shortDate(entry.date) : '', entry.time ? `${entry.time} (Montreal)` : '']
      .filter(Boolean)
      .join(', ');
    return `${HEADLINE.tour} — ${entry.name}${when ? ` — ${when}` : ''}`;
  }
  if (entry.kind === 'contact') {
    return `${HEADLINE.contact} — ${entry.name}${entry.topic ? ` — ${entry.topic}` : ''}`;
  }
  return `${HEADLINE.review} — ${entry.name}${entry.showName === false ? ' (name hidden on site)' : ''}`;
}

function details(entry: Entry): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    ['Type', KIND_LABEL[entry.kind]],
    ['Name', entry.name],
    ['Email', entry.email],
  ];
  if (entry.kind === 'contact' && entry.topic) rows.push(['Service or topic', entry.topic]);
  if (entry.date) rows.push(['Preferred date', longDate(entry.date)]);
  if (entry.time) rows.push(['Preferred time', `${entry.time} (Montreal)`]);
  rows.push(['Submitted', montrealStamp(entry.created)]);
  rows.push(['Request ID', entry.id]);
  return rows;
}

/**
 * @param adminUrl dashboard link, or '' to omit it (loopback/unknown host).
 *   A missing link is better than a link a mail client cannot open.
 */
export function buildEmail(entry: Entry, adminUrl: string): EmailContent {
  const rows = details(entry);
  const notes = entry.message.trim();
  const notesLabel = entry.kind === 'tour' ? 'Additional notes' : entry.kind === 'review' ? 'Review' : 'Message';
  const name = entry.name;

  const text = [
    HEADLINE[entry.kind],
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    `${notesLabel}:`,
    notes || '(none provided)',
    '',
    '—',
    `Reply to this email to answer ${name} directly${entry.email ? ` (${entry.email})` : ''}.`,
    ...(adminUrl ? [`Open in dashboard: ${adminUrl}`] : []),
  ].join('\n');

  const rowHtml = rows
    .map(
      ([label, value]) => `<tr>
        <td style="padding:6px 16px 6px 0;color:#6b6b6b;font-size:13px;white-space:nowrap;vertical-align:top">${escapeHtml(label)}</td>
        <td style="padding:6px 0;color:#111111;font-size:14px;vertical-align:top">${escapeHtml(value)}</td>
      </tr>`,
    )
    .join('');

  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f2ee;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e4e0d8">
    <tr><td style="padding:24px 24px 8px">
      <p style="margin:0 0 4px;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#8a8578">Nada Advisory</p>
      <h1 style="margin:0;font-size:20px;font-weight:600;color:#111111">${escapeHtml(HEADLINE[entry.kind])}</h1>
      <p style="margin:6px 0 0;font-size:13px;color:#6b6b6b">${escapeHtml(montrealStamp(entry.created))} · Montreal</p>
    </td></tr>
    <tr><td style="padding:8px 24px 0">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowHtml}</table>
    </td></tr>
    <tr><td style="padding:20px 24px 4px">
      <p style="margin:0 0 6px;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#8a8578">${escapeHtml(notesLabel)}</p>
      <div style="padding:14px 16px;background:#faf8f4;border-left:2px solid #c9c2b4;font-size:14px;line-height:1.55;color:#222222;white-space:pre-wrap">${escapeHtml(notes || '(none provided)')}</div>
    </td></tr>
    <tr><td style="padding:20px 24px 24px">
      <p style="margin:0;font-size:12px;color:#6b6b6b">Reply to this email to answer ${escapeHtml(name)} directly.</p>
      ${adminUrl ? `<p style="margin:10px 0 0"><a href="${escapeHtml(adminUrl)}" style="color:#111111;font-size:12px">Open in dashboard</a></p>` : ''}
    </td></tr>
  </table>
  <p style="max-width:560px;margin:14px auto 0;font-size:11px;color:#8a8578;text-align:center">Sent automatically by the Nada Advisory website forms.</p>
</body></html>`;

  return { subject: subjectFor(entry), text, html };
}
