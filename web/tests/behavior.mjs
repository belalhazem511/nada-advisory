// Behaviour parity harness. Runs the same flows against a running build and
// prints JSON, so two builds can be diffed. Mutation endpoints that would write
// to the database are mocked with route interception, except login/logout.
//
//   BASE_URL=http://127.0.0.1:3100 ADMIN_PASSWORD=... node tests/behavior.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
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
const browser = await chromium.launch(
  process.env.PW_EXECUTABLE_PATH
    ? { executablePath: process.env.PW_EXECUTABLE_PATH }
    : process.env.PW_CHANNEL
      ? { channel: process.env.PW_CHANNEL }
      : { channel: 'msedge' },
);
const context = await browser.newContext({
  ignoreHTTPSErrors: process.env.AUTH_QA === '1',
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
  if (process.env.AUTH_QA === '1') {
    const api = BASE + '/api/admin';
    assert.equal((await context.request.get(api)).status(), 401);
    assert.equal((await context.request.post(api, { headers: { Origin: 'https://untrusted.example' }, data: { action: 'login', password: PASSWORD } })).status(), 403);
    assert.equal((await context.request.post(api, { headers: { Origin: BASE }, data: { action: 'login', password: 'incorrect' } })).status(), 401);
    await page.goto(BASE + '/admin');
    await page.locator('input[type=password]').fill(PASSWORD);
    const loginResponse = page.waitForResponse(r => r.url() === api && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    assert.equal((await loginResponse).status(), 200);
    await page.getByRole('heading', { name: 'Your website at a glance' }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/admin');
    const cookie = (await context.cookies()).find(c => c.name === 'nada_admin');
    assert.ok(cookie);
    assert.ok(cookie.httpOnly && cookie.secure && cookie.sameSite === 'Strict' && cookie.path === '/');
    await page.reload();
    await page.getByRole('heading', { name: 'Your website at a glance' }).waitFor();
    assert.equal((await context.request.get(api)).status(), 200);
    await page.goto(BASE + '/admin/reviews');
    await page.locator('.owner-review-filters').waitFor();
    assert.equal(new URL(page.url()).pathname, '/admin/reviews');
    await page.goto(BASE + '/admin');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.waitForURL(BASE + '/');
    assert.equal((await context.request.get(api)).status(), 401);
    await context.addCookies([cookie]);
    assert.equal((await context.request.get(api)).status(), 401);
    console.log('PASS production browser login, redirect, secure cookie, refresh, reviews, API, logout and revoked replay');
  } else {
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
  await page.waitForURL('**/admin');
  await page.getByRole('heading', { name: 'Your website at a glance' }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/admin');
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

  // Visual editor: enter edit mode, then exercise reorder, hide/show, the image
  // picker and the modal focus trap before the text save. Saves are mocked.
  const visualPosts = [];
  const VISUAL_DATA = {
    copy: {},
    visualCopy: {},
    visualImages: {},
    layouts: {},
    galleryPhotos: {},
    removedPhotos: {},
    restoredPages: {},
    media: {},
  };
  await page.route('**/api/visual', (route) => {
    let posted = {};
    if (route.request().method() === 'POST') {
      try {
        posted = JSON.parse(route.request().postData() || '{}');
      } catch {
        posted = {};
      }
      visualPosts.push(posted);
    }
    // Echo the posted layout so the editor keeps the state it just saved.
    const data = { ...VISUAL_DATA };
    if (posted.action === 'layout' && posted.page) data.layouts = { [posted.page]: posted.blocks };
    return json(route, data);
  });
  const lastPost = () => visualPosts[visualPosts.length - 1] || {};
  const guarded = async (name, fn) => {
    try {
      await fn();
    } catch (error) {
      add(name + '.error', String(error).slice(0, 120));
    }
  };

  await page.goto(BASE + '/?edit=1', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  add('editor.textTargets', await page.locator('[data-ve-text]').count());
  add('editor.blockCount', await page.locator('.ve-block').count());
  add('editor.toolsPerBlock', await page.locator('.ve-block').first().locator('.ve-section-tools button').count());
  const firstName = (await page.locator('.ve-block .ve-section-tools span').first().innerText()).split(' · ')[0];
  add('editor.firstBlock', firstName);
  add('editor.layoutBefore', visualPosts.length);

  // Drag the first section onto the second using real HTML5 drag events.
  await guarded('editor.drag', async () => {
    await page.evaluate(() => {
      const blocks = [...document.querySelectorAll('.ve-block')];
      const grip = blocks[0].querySelector('button[aria-label="Drag to reorder"]');
      const data = new DataTransfer();
      grip.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: data }));
      blocks[1].dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data }));
      blocks[1].dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
      grip.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: data }));
    });
    await page.waitForTimeout(700);
    add('editor.dragAction', lastPost().action || '(none)');
    add('editor.layoutOrder', (lastPost().blocks || []).map((b) => b.type).join(','));
    add('editor.layoutLabels', (await page.locator('.ve-block .ve-section-tools span').allInnerTexts()).map((t) => t.split(' · ')[0]).join(','));
  });

  // Hide, then show, the first section.
  await guarded('editor.hide', async () => {
    await page.locator('.ve-block').first().locator('button[aria-label="Hide section"]').click();
    await page.waitForTimeout(600);
    add('editor.hideAction', lastPost().action || '(none)');
    add('editor.hideFlag', (lastPost().blocks || [])[0]?.hidden);
    add('editor.hiddenClass', await page.locator('.ve-block').first().getAttribute('class'));
    await page.locator('.ve-block').first().locator('button[aria-label="Show section"]').click();
    await page.waitForTimeout(600);
    add('editor.showFlag', (lastPost().blocks || [])[0]?.hidden);
  });

  // Image picker: invalid file, then a valid PNG, save, then restore original.
  await guarded('editor.image', async () => {
    // Pencils are absolutely positioned over the page, so a pointer click can
    // land on whatever sits on top of them; dispatch the click on the element.
    await page.locator('.ve-pencil[aria-label="Replace image"]').first().dispatchEvent('click');
    await page.waitForTimeout(600);
    add('editor.imageDialog', await page.locator('[role="dialog"]').first().getAttribute('aria-label'));
    await page.setInputFiles('#ve-photo-file', {
      name: 'note.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not an image'),
    });
    await page.waitForTimeout(300);
    add('editor.invalidFileError', await page.locator('[role="dialog"] p[role="alert"]').innerText().catch(() => '(none)'));
    const savePhoto = page.locator('button').filter({ hasText: /^Save photo$/ }).first();
    add('editor.savePhotoDisabledBefore', await savePhoto.isDisabled());
    await page.setInputFiles('#ve-photo-file', {
      name: 'dot.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      ),
    });
    await page.waitForTimeout(600);
    add('editor.savePhotoDisabledAfter', await savePhoto.isDisabled());
    add('editor.previewShown', await page.locator('.ve-preview-img').count());
    await savePhoto.click();
    await page.waitForTimeout(700);
    add('editor.imageAction', lastPost().action || '(none)');
    add('editor.imageDataPrefix', String(lastPost().data || '').slice(0, 22));
    add('editor.imageDialogClosed', (await page.locator('[role="dialog"]').count()) === 0);
  });

  // Focus trap: initial focus, Tab/Shift+Tab containment, Escape, focus return.
  await guarded('editor.focus', async () => {
    const pencil = page.locator('.ve-pencil[aria-label="Edit text"]').first();
    const key = await pencil.getAttribute('data-ve-key');
    await pencil.dispatchEvent('click');
    await page.waitForTimeout(600);
    add('editor.focusInitial', await page.evaluate(() => {
      const el = document.activeElement;
      return el ? `${el.tagName.toLowerCase()}${el.getAttribute('aria-label') ? '[' + el.getAttribute('aria-label') + ']' : ''}` : 'none';
    }));
    let stays = true;
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      stays = stays && (await page.evaluate(() => !!document.activeElement?.closest('.ve-modal')));
    }
    add('editor.tabStaysInDialog', stays);
    await page.keyboard.press('Shift+Tab');
    add('editor.shiftTabStaysInDialog', await page.evaluate(() => !!document.activeElement?.closest('.ve-modal')));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    add('editor.escapeClosed', (await page.locator('[role="dialog"]').count()) === 0);
    add('editor.focusReturnedKey', await page.evaluate(() => document.activeElement?.getAttribute('data-ve-key') || 'none'));
    add('editor.focusReturnedMatches', (await page.evaluate(() => document.activeElement?.getAttribute('data-ve-key') || 'none')) === key);
  });

  // Text save through the pencil-triggered modal.
  const firstKey = await page.locator('[data-ve-text]').first().getAttribute('data-ve-text');
  add('editor.firstKey', firstKey || '(none)');
  await page.evaluate((detail) => {
    window.dispatchEvent(new CustomEvent('nada-edit-image', { detail }));
  }, { key: firstKey, kind: 'text', value: 'Behaviour test copy' });
  await page.waitForTimeout(700);
  const editorTextarea = page.locator('textarea').first();
  const hadTextarea = await editorTextarea.count();
  add('editor.panelTextarea', hadTextarea);
  if (hadTextarea) {
    await editorTextarea.fill('Behaviour test copy');
    const saveButton = page.locator('[role="dialog"] button').filter({ hasText: /^Save text$/ }).first();
    if (await saveButton.count()) {
      await saveButton.click().catch(() => {});
    } else {
      await page.locator('.ve-panel button, .ve-modal button').last().click().catch(() => {});
    }
    await page.waitForTimeout(800);
    add('editor.textareaClosed', (await page.locator('textarea').count()) === 0);
    add('editor.textAction', lastPost().action || '(none)');
  }
  add('editor.postedVisualSave', requests.some((r) => r.path === '/api/visual' && r.method === 'POST'));
  await page.unroute('**/api/visual');
  }
} catch (error) {
  process.exitCode = 1;
  add('harness.error', String(error).slice(0, 300));
} finally {
  await browser.close();
}

console.log(JSON.stringify({ observations: out, requests }, null, 1));
