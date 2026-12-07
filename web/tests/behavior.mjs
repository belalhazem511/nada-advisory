// Behaviour parity harness. Runs the same flows against a running build and
// prints JSON, so two builds can be diffed. Mutation endpoints that would write
// to the database are mocked with route interception, except login/logout.
//
//   BASE_URL=http://127.0.0.1:3100 ADMIN_PASSWORD=... node tests/behavior.mjs
import fs from 'node:fs';
import { chromium } from '@playwright/test';

function adminPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  const line = fs
    .readFileSync(new URL('../.env', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .find((l) => l.trim().startsWith('ADMIN_PASSWORD='));
  return line ? line.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '') : '';
}

const BASE = process.env.BASE_URL;
const PASSWORD = adminPassword();
if (!BASE) throw new Error('BASE_URL is required');

const out = [];
const add = (k, v) =>
  out.push({ k, v: typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 300) : v });

const requests = [];
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  reducedMotion: 'reduce',
});
context.on('request', (request) => {
  const url = request.url();
  if (!url.includes('/api/')) return;
  const path = new URL(url).pathname;
  const raw = request.postData() || '';
  requests.push({
    method: request.method(),
    path,
    contentType: request.headers()['content-type'] || '',
    // Never let the admin password (sent by the login flow) reach the log.
    body: (PASSWORD ? raw.split(PASSWORD).join('***') : raw).slice(0, 400),
  });
});
const page = await context.newPage();
const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const REVIEWS = [
  { id: 'r1', name: 'Alice', message: 'First review body' },
  { id: 'r2', name: 'Bob', message: 'Second review body' },
];

async function submitTour(responseBody, status) {
  await page.route('**/api/submissions', (route) =>
    route.request().method() === 'POST' ? json(route, responseBody, status) : json(route, []),
  );
  await page.goto(BASE + '/private-gallery-tours', { waitUntil: 'domcontentloaded' });
  await page.fill('#tour-request input[name="name"]', 'Behaviour Test');
  await page.fill('#tour-request input[name="email"]', 'behaviour@example.com');
  await page.fill('#tour-request input[name="date"]', '2099-06-01');
  await page.fill('#tour-request input[name="time"]', '11:00');
  await page.check('#tour-request input[name="consent"]');
  await page.click('#tour-request button[type="submit"]');
  await page.waitForTimeout(600);
  const feedback = await page
    .locator('#tour-request .form-feedback')
    .innerText()
    .catch(() => '(missing)');
  await page.unroute('**/api/submissions');
  return feedback;
}

async function submitContact(responseBody, status) {
  await page.route('**/api/submissions', (route) =>
    route.request().method() === 'POST' ? json(route, responseBody, status) : json(route, []),
  );
  await page.goto(BASE + '/contact', { waitUntil: 'domcontentloaded' });
  await page.fill('.ed-form-panel input[name="name"]', 'Behaviour Test');
  await page.fill('.ed-form-panel input[name="email"]', 'behaviour@example.com');
  await page.fill('.ed-form-panel textarea[name="message"]', 'Hello from the parity harness.');
  await page.check('.ed-form-panel input[name="consent"]');
  await page.click('.ed-form-panel button[type="submit"]');
  await page.waitForTimeout(600);
  const feedback = await page
    .locator('.ed-form-panel .form-feedback')
    .innerText()
    .catch(() => '(missing)');
  await page.unroute('**/api/submissions');
  return feedback;
}

try {
  add('tour.success', await submitTour({ ok: true }, 200));
  add('tour.serverError', await submitTour({ error: 'Server said no' }, 500));
  add('contact.fallbackError', await submitContact({}, 500));

  // Published reviews render and paginate.
  await page.route('**/api/submissions', (route) => json(route, REVIEWS));
  await page.goto(BASE + '/private-gallery-tours', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.review-deck-live', { timeout: 5000 }).catch(() => {});
  add('reviews.first', await page.locator('.review-deck-live').innerText().catch(() => '(missing)'));
  await page
    .locator('button[aria-label="Next review"]')
    .click()
    .catch(() => {});
  await page.waitForTimeout(400);
  add('reviews.second', await page.locator('.review-deck-live').innerText().catch(() => '(missing)'));
  await page.unroute('**/api/submissions');

  // Admin: login, inbox, logout.
  await page.goto(BASE + '/admin', { waitUntil: 'domcontentloaded' });
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"], .owner-primary');
  await page.waitForTimeout(1200);
  add('admin.afterLoginPath', new URL(page.url()).pathname);

  await page.goto(BASE + '/admin', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  add('admin.heading', await page.locator('h1').first().innerText().catch(() => '(missing)'));
  const adminBody = await page.locator('body').innerText();
  add('admin.bodyHasOverview', adminBody.includes('Overview'));
  add('admin.bodyLength', adminBody.replace(/\s+/g, ' ').trim().length);

  // Review moderation and any other admin action are mocked, so no DB writes.
  // Synthetic pending review so moderation can be driven without touching the DB.
  await page.route('**/api/admin', (route) => {
    if (route.request().method() === 'GET') {
      return json(route, {
        entries: [
          {
            id: 'rev-synthetic',
            kind: 'review',
            name: 'Test Client',
            showName: true,
            email: 'client@example.com',
            message: 'Synthetic review for the parity harness.',
            date: '',
            time: '',
            topic: '',
            status: 'Pending',
            created: '2026-01-01T12:00:00.000Z',
            delivery: 'Not applicable',
          },
        ],
      });
    }
    return json(route, { ok: true });
  });
  await page.goto(BASE + '/admin/reviews', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  add('reviews.heading', await page.locator('h1').first().innerText().catch(() => '(missing)'));
  add('reviews.filterCount', await page.locator('.owner-review-filters button').count());
  add('reviews.visibleBody', await page.locator('.owner-main').innerText().catch(() => '(missing)'));
  const publish = page.locator('button').filter({ hasText: /publish/i }).first();
  const hadPublish = await publish.count();
  add('reviews.publishButton', hadPublish);
  if (hadPublish) {
    await publish.click().catch(() => {});
    await page.waitForTimeout(700);
  }
  add('reviews.notice', await page.locator('.owner-feedback').first().innerText().catch(() => '(none)'));
  await page.unroute('**/api/admin');

  // Visual editor: enter edit mode and save a text change (POST mocked).
  await page.route('**/api/visual', (route) =>
    json(route, {
      copy: {},
      visualCopy: {},
      visualImages: {},
      layouts: {},
      galleryPhotos: {},
      removedPhotos: {},
      restoredPages: {},
      media: {},
    }),
  );
  await page.goto(BASE + '/?edit=1', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  add('editor.textTargets', await page.locator('[data-ve-text]').count());
  const firstKey = await page.locator('[data-ve-text]').first().getAttribute('data-ve-text');
  add('editor.firstKey', firstKey || '(none)');
  // The pencil buttons dispatch this same event; using it directly avoids
  // depending on their animated position.
  await page.evaluate((detail) => {
    window.dispatchEvent(new CustomEvent('nada-edit-image', { detail }));
  }, { key: firstKey, kind: 'text', value: 'Behaviour test copy' });
  await page.waitForTimeout(700);
  const editorTextarea = page.locator('textarea').first();
  const hadTextarea = await editorTextarea.count();
  add('editor.panelTextarea', hadTextarea);
  if (hadTextarea) {
    await editorTextarea.fill('Behaviour test copy');
    const saveButton = page.locator('button').filter({ hasText: /save|apply|done/i }).first();
    if (await saveButton.count()) {
      await saveButton.click().catch(() => {});
    } else {
      await page.locator('.ve-panel button, .ve-modal button').last().click().catch(() => {});
    }
    await page.waitForTimeout(800);
    add('editor.textareaClosed', (await page.locator('textarea').count()) === 0);
  }
  add('editor.postedVisualSave', requests.some((r) => r.path === '/api/visual' && r.method === 'POST'));
  await page.unroute('**/api/visual');
} catch (error) {
  add('harness.error', String(error).slice(0, 300));
} finally {
  await browser.close();
}

console.log(JSON.stringify({ observations: out, requests }, null, 1));
