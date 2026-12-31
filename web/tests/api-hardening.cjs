const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nada-api-hardening-'));
process.env.STORE_DRIVER = 'json';
process.env.NADA_DATA_DIR = root;
process.env.MEDIA_ROOT = path.join(root, 'media');
process.env.ADMIN_PASSWORD = 'Test-only-password-123';
process.env.ADMIN_SESSION_SECRET = 'test-only-secret-not-for-production-123456';
process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
process.env.CLOUDINARY_API_KEY = 'test-key';
process.env.CLOUDINARY_SECRET = 'test-secret';
process.env.CLOUDINARY_FOLDER = 'nada-advisory';
delete process.env.CLOUDINARY_API_SECRET;
delete process.env.SMTP_HOST;
delete process.env.NOTIFY_FROM;
delete process.env.NOTIFY_TO;
delete process.env.VERCEL;
delete process.env.VERCEL_ENV;
delete process.env.VERCEL_URL;
delete process.env.VERCEL_BRANCH_URL;
delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
delete process.env.PREVIEW_ALLOWED_ORIGINS;
globalThis.fetch = async () => {
  throw new Error('Unexpected external request in isolated API hardening test');
};

let cookie = '';
let rootLayoutMocking = false;
const originalLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === 'next/headers')
    return {
      cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }),
      headers: async () => new Headers([['x-nonce', 'synthetic-root-layout-nonce']]),
    };
  if (rootLayoutMocking) {
    if (id === 'next/font/google')
      return {
        Cormorant_Garamond: () => ({ variable: '--font-serif-test' }),
        Inter: () => ({ variable: '--font-sans-test' }),
      };
    if (id === '@/shared/context/content-provider') {
      const React = originalLoad.call(this, 'react', ...args);
      return {
        ContentProvider: ({ children, admin, initial }) =>
          React.createElement(
            'main',
            { 'data-admin': String(admin), 'data-visual-data': JSON.stringify(initial) },
            children,
          ),
      };
    }
    if (id.endsWith('.css')) return {};
    const mocks = {
      '@/features/editor/components/order-editor': { OrderEditor: () => null },
      '@/shared/components/header': { Header: () => null },
      '@/shared/components/footer': { Footer: () => null },
      '@/shared/components/motion-director': () => null,
      '../features/editor/components/visual-toolbar': { VisualToolbar: () => null },
      '@/config/env.public': { SITE_URL: 'https://nada.example.test' },
    };
    if (Object.hasOwn(mocks, id)) return mocks[id];
  }
  return originalLoad.call(this, id, ...args);
};

require.extensions['.ts'] = (module, file) => {
  const source = fs.readFileSync(file, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  module._compile(output, file);
};
require.extensions['.tsx'] = (module, file) => {
  const source = fs.readFileSync(file, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  module._compile(output, file);
};

const {
  EDITOR_BODY_LIMIT_BYTES,
  SUBMISSION_BODY_LIMIT_BYTES,
  FixedWindowRateLimiter,
  publicActionError,
  readJsonObject,
  requestRateLimitKey,
} = require('../lib/api-guards.ts');
const { publicVisualData, sameOrigin } = require('../lib/store-common.ts');
const { buildEmail } = require('../lib/email-template.ts');
const store = require('../lib/store.ts');
const admin = require('../src/app/api/admin/route.ts');
const visual = require('../src/app/api/visual/route.ts');
const submissions = require('../src/app/api/submissions/route.ts');
const visualMedia = require('../src/app/api/visual-media/[name]/route.ts');
const types = require('../lib/section-types.json');

const request = (body, headers = {}) => {
  const origin =
    process.env.NODE_ENV === 'production' && process.env.NEXT_PUBLIC_SITE_URL
      ? new URL(process.env.NEXT_PUBLIC_SITE_URL).origin
      : 'http://localhost:3000';
  return new Request(new URL('/api/test', origin), {
    method: 'POST',
    headers: {
      origin,
      host: new URL(origin).host,
      'content-type': 'application/json',
      ...headers,
    },
    body,
  });
};
const jsonRequest = (body, headers = {}) => request(JSON.stringify(body), headers);
let checks = 0;
const check = async (name, run) => {
  await run();
  checks += 1;
  console.log(`PASS ${name}`);
};

async function run() {
  try {
    await check('Same-origin validation rejects malformed or absent trust signals', async () => {
      const previousSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
      const previousNodeEnv = process.env.NODE_ENV;
      process.env.NEXT_PUBLIC_SITE_URL = 'https://nada.example.test';
      const makeRequest = (headers) =>
        new Request('https://nada.example.test/api/test', { method: 'POST', headers });
      try {
        assert.equal(sameOrigin(new Request('http://127.0.0.1:3444/api/admin', {
          method: 'POST', headers: { origin: 'https://nada.example.test', host: 'nada.example.test' },
        })), true, 'reverse-proxy internal request URL does not replace configured trust');
        assert.equal(sameOrigin(makeRequest({ origin: 'https://alias.vercel.app', host: 'alias.vercel.app' })), false,
          'an unconfigured deployment alias is not automatically trusted');
        assert.equal(
          sameOrigin(
            makeRequest({ origin: 'https://nada.example.test', host: 'nada.example.test' }),
          ),
          true,
        );
        assert.equal(
          sameOrigin(makeRequest({ origin: 'https://attacker.example', host: 'nada.example.test' })),
          false,
        );
        assert.equal(
          sameOrigin(makeRequest({ origin: 'http://nada.example.test', host: 'nada.example.test' })),
          false,
          'scheme mismatch is rejected',
        );
        assert.equal(
          sameOrigin(
            makeRequest({ origin: 'https://nada.example.test:444', host: 'nada.example.test' }),
          ),
          false,
          'port mismatch is rejected',
        );
        assert.equal(
          sameOrigin(
            makeRequest({ origin: 'https://nada.example.test/path', host: 'nada.example.test' }),
          ),
          false,
          'Origin must be a serialized origin without a path',
        );
        assert.equal(
          sameOrigin(
            makeRequest({
              origin: 'https://nada.example.test',
              host: 'nada.example.test',
              'x-forwarded-host': 'attacker.example',
              'x-forwarded-proto': 'http',
            }),
          ),
          true,
          'untrusted forwarding headers do not override the configured origin',
        );
        assert.equal(
          sameOrigin(
            makeRequest({
              origin: 'https://nada.example.test',
              host: 'attacker.example',
              'x-forwarded-host': 'nada.example.test',
            }),
          ),
          false,
          'the actual Host header must match the configured public host',
        );
        assert.equal(
          sameOrigin(makeRequest({ 'sec-fetch-site': 'same-origin', host: 'nada.example.test' })),
          true,
        );
        assert.equal(
          sameOrigin(makeRequest({ 'sec-fetch-site': 'same-origin' })),
          false,
          'missing Host is rejected',
        );
        assert.equal(sameOrigin(makeRequest({ 'sec-fetch-site': 'cross-site', host: 'nada.example.test' })), false);
        assert.equal(sameOrigin(makeRequest({ host: 'nada.example.test' })), false);

        delete process.env.NEXT_PUBLIC_SITE_URL;
        process.env.NODE_ENV = 'development';
        assert.equal(
          sameOrigin(
            new Request('http://localhost:3000/api/test', {
              method: 'POST',
              headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
            }),
          ),
          true,
          'loopback local development remains supported without public-origin configuration',
        );

        process.env.NEXT_PUBLIC_SITE_URL = 'http://nada.example.test';
        process.env.NODE_ENV = 'production';
        assert.equal(
          sameOrigin(
            new Request('http://nada.example.test/api/test', {
              method: 'POST',
              headers: { origin: 'http://nada.example.test', host: 'nada.example.test' },
            }),
          ),
          false,
          'production requires HTTPS configuration',
        );
      } finally {
        if (previousSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
        else process.env.NEXT_PUBLIC_SITE_URL = previousSiteUrl;
        if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previousNodeEnv;
      }
    });

    await check('Preview deployments trust explicit Preview origins while staying isolated from Production', async () => {
      const envKeys = [
        'NEXT_PUBLIC_SITE_URL',
        'NODE_ENV',
        'VERCEL',
        'VERCEL_ENV',
        'VERCEL_URL',
        'VERCEL_BRANCH_URL',
        'VERCEL_PROJECT_PRODUCTION_URL',
        'PREVIEW_ALLOWED_ORIGINS',
      ];
      const savedEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
      const restoreEnv = () => {
        for (const key of envKeys) {
          if (savedEnv[key] === undefined) delete process.env[key];
          else process.env[key] = savedEnv[key];
        }
      };
      const makeRequest = (host, headers = {}) =>
        new Request(`https://${host}/api/admin`, {
          method: 'POST',
          headers: { host, 'content-type': 'application/json', ...headers },
          body: JSON.stringify({ action: 'login', password: process.env.ADMIN_PASSWORD }),
        });
      try {
        process.env.NODE_ENV = 'production';
        process.env.VERCEL = '1';
        process.env.NEXT_PUBLIC_SITE_URL = 'https://prod.example.test';
        process.env.VERCEL_PROJECT_PRODUCTION_URL = 'prod.example.test';
        process.env.VERCEL_BRANCH_URL = 'app-git-sallam.vercel.app';
        process.env.VERCEL_URL = 'app-abc123.vercel.app';
        process.env.PREVIEW_ALLOWED_ORIGINS =
          'https://staging.example.test, https://*.wildcard.invalid, http://insecure.invalid, https://127.0.0.1, https://localhost, https://path.invalid/sub, https://prod.example.test';

        // Production enforces canonical Production origin only; Preview aliases are rejected.
        process.env.VERCEL_ENV = 'production';
        assert.equal(
          sameOrigin(makeRequest('prod.example.test', { origin: 'https://prod.example.test' })),
          true,
        );
        assert.equal(
          sameOrigin(
            makeRequest('app-git-sallam.vercel.app', { origin: 'https://app-git-sallam.vercel.app' }),
          ),
          false,
        );
        assert.equal(
          sameOrigin(
            makeRequest('staging.example.test', { origin: 'https://staging.example.test' }),
          ),
          false,
        );

        // Preview trusts explicit Preview deployment/branch/allowlist origins only.
        process.env.VERCEL_ENV = 'preview';
        assert.equal(
          sameOrigin(
            makeRequest('app-git-sallam.vercel.app', { origin: 'https://app-git-sallam.vercel.app' }),
          ),
          true,
        );
        assert.equal(
          sameOrigin(makeRequest('app-abc123.vercel.app', { origin: 'https://app-abc123.vercel.app' })),
          true,
        );
        assert.equal(
          sameOrigin(
            makeRequest('staging.example.test', { origin: 'https://staging.example.test' }),
          ),
          true,
        );
        assert.equal(
          sameOrigin(makeRequest('app-git-sallam.vercel.app', { 'sec-fetch-site': 'same-origin' })),
          true,
        );

        // Preview rejects Production origin, mismatched host/origin pairs, wildcards, and arbitrary vercel.app domains.
        assert.equal(
          sameOrigin(makeRequest('prod.example.test', { origin: 'https://prod.example.test' })),
          false,
          'Preview must stay isolated from Production origin',
        );
        assert.equal(
          sameOrigin(
            makeRequest('app-git-sallam.vercel.app', { origin: 'https://prod.example.test' }),
          ),
          false,
        );
        assert.equal(
          sameOrigin(
            makeRequest('app-git-sallam.vercel.app', { origin: 'https://app-abc123.vercel.app' }),
          ),
          false,
          'Origin and Host must match the same trusted Preview origin',
        );
        assert.equal(
          sameOrigin(
            makeRequest('attacker.vercel.app', { origin: 'https://attacker.vercel.app' }),
          ),
          false,
        );
        assert.equal(
          sameOrigin(
            makeRequest('sub.wildcard.invalid', { origin: 'https://sub.wildcard.invalid' }),
          ),
          false,
        );
        assert.equal(
          sameOrigin(makeRequest('insecure.invalid', { origin: 'http://insecure.invalid' })),
          false,
        );
        assert.equal(
          sameOrigin(makeRequest('127.0.0.1', { origin: 'https://127.0.0.1' })),
          false,
        );
        assert.equal(
          sameOrigin(makeRequest('localhost', { origin: 'https://localhost' })),
          false,
        );

        // Preview fails closed when no Preview origins are configured.
        delete process.env.VERCEL_BRANCH_URL;
        delete process.env.VERCEL_URL;
        delete process.env.PREVIEW_ALLOWED_ORIGINS;
        assert.equal(
          sameOrigin(makeRequest('prod.example.test', { origin: 'https://prod.example.test' })),
          false,
        );
        assert.equal(
          sameOrigin(
            makeRequest('app-git-sallam.vercel.app', { origin: 'https://app-git-sallam.vercel.app' }),
          ),
          false,
        );

        // End-to-end route-handler verification across /api/admin, /api/visual, and /api/submissions under Preview env.
        process.env.VERCEL_BRANCH_URL = 'app-git-sallam.vercel.app';
        const previewOrigin = 'https://app-git-sallam.vercel.app';
        const previewHost = 'app-git-sallam.vercel.app';
        const loginRes = await admin.POST(
          new Request(`${previewOrigin}/api/admin`, {
            method: 'POST',
            headers: {
              origin: previewOrigin,
              host: previewHost,
              'content-type': 'application/json',
              'x-vercel-forwarded-for': '203.0.113.55',
            },
            body: JSON.stringify({ action: 'login', password: process.env.ADMIN_PASSWORD }),
          }),
        );
        assert.equal(loginRes.status, 200);
        const setCookie = loginRes.headers.get('set-cookie') || '';
        assert.match(setCookie, /nada_admin=/);
        assert.match(setCookie, /HttpOnly/i);
        assert.match(setCookie, /Secure/i);
        assert.match(setCookie, /SameSite=Strict/i);
        assert.doesNotMatch(setCookie, /Domain=/i);

        const prevCookie = cookie;
        cookie = loginRes.cookies.get('nada_admin').value;
        try {
          const visOk = await visual.POST(
            new Request(`${previewOrigin}/api/visual`, {
              method: 'POST',
              headers: { origin: previewOrigin, host: previewHost, 'content-type': 'application/json' },
              body: JSON.stringify({ action: 'text', key: 'home/preview-auth/title', value: 'OK' }),
            }),
          );
          assert.equal(visOk.status, 200);

          const visBad = await visual.POST(
            new Request(`${previewOrigin}/api/visual`, {
              method: 'POST',
              headers: {
                origin: 'https://attacker.vercel.app',
                host: previewHost,
                'content-type': 'application/json',
              },
              body: JSON.stringify({ action: 'text', key: 'home/preview-auth/title', value: 'NO' }),
            }),
          );
          assert.equal(visBad.status, 403);

          const subOk = await submissions.POST(
            new Request(`${previewOrigin}/api/submissions`, {
              method: 'POST',
              headers: {
                origin: previewOrigin,
                host: previewHost,
                'content-type': 'application/json',
                'x-vercel-forwarded-for': '203.0.113.56',
              },
              body: JSON.stringify({
                kind: 'contact',
                name: 'Preview Tester',
                email: 'preview@example.invalid',
                topic: 'General enquiry',
                message: 'Preview route check',
                consent: true,
              }),
            }),
          );
          assert.equal(subOk.status, 200);
        } finally {
          cookie = prevCookie;
        }

        const rejectedEvilLogin = await admin.POST(
          new Request('https://evil.vercel.app/api/admin', {
            method: 'POST',
            headers: {
              origin: 'https://evil.vercel.app',
              host: 'evil.vercel.app',
              'content-type': 'application/json',
            },
            body: JSON.stringify({ action: 'login', password: process.env.ADMIN_PASSWORD }),
          }),
        );
        assert.equal(rejectedEvilLogin.status, 403);

        const rejectedProdLoginOnPreview = await admin.POST(
          new Request('https://prod.example.test/api/admin', {
            method: 'POST',
            headers: {
              origin: 'https://prod.example.test',
              host: 'prod.example.test',
              'content-type': 'application/json',
            },
            body: JSON.stringify({ action: 'login', password: process.env.ADMIN_PASSWORD }),
          }),
        );
        assert.equal(rejectedProdLoginOnPreview.status, 403);
      } finally {
        restoreEnv();
      }
    });

    await check('Request limits reserve room for 5 MiB base64 image payloads', async () => {
      const encodedImageBytes = Math.ceil((5 * 1024 * 1024 * 4) / 3) + 64 * 1024;
      assert.ok(EDITOR_BODY_LIMIT_BYTES > encodedImageBytes);
      assert.equal(SUBMISSION_BODY_LIMIT_BYTES, 64 * 1024);
    });

    const overLimit = `{"padding":"${'a'.repeat(EDITOR_BODY_LIMIT_BYTES)}"}`;
    await check('Oversized body with valid Content-Length rejected', async () => {
      const req = request(overLimit, { 'content-length': String(Buffer.byteLength(overLimit)) });
      await assert.rejects(readJsonObject(req, EDITOR_BODY_LIMIT_BYTES), { status: 413 });
    });
    await check('Oversized body without Content-Length rejected while streaming', async () => {
      await assert.rejects(readJsonObject(request(overLimit), EDITOR_BODY_LIMIT_BYTES), {
        status: 413,
      });
    });
    await check(
      'Oversized body with misleading small Content-Length rejected by actual byte count',
      async () => {
        await assert.rejects(
          readJsonObject(request(overLimit, { 'content-length': '1' }), EDITOR_BODY_LIMIT_BYTES),
          { status: 413 },
        );
      },
    );
    await check('Invalid Content-Length does not bypass actual byte enforcement', async () => {
      await assert.rejects(
        readJsonObject(
          request(overLimit, { 'content-length': 'not-a-number' }),
          EDITOR_BODY_LIMIT_BYTES,
        ),
        { status: 413 },
      );
    });
    await check('Invalid JSON and non-object JSON receive safe 400 errors', async () => {
      await assert.rejects(readJsonObject(request('{broken'), EDITOR_BODY_LIMIT_BYTES), {
        status: 400,
      });
      await assert.rejects(readJsonObject(request('null'), EDITOR_BODY_LIMIT_BYTES), {
        status: 400,
      });
    });

    await check('Submission endpoint enforces its actual byte cap', async () => {
      const body = `{"padding":"${'a'.repeat(SUBMISSION_BODY_LIMIT_BYTES)}"}`;
      const response = await submissions.POST(request(body, { 'content-length': '2' }));
      assert.equal(response.status, 413);
    });
    await check('Route handlers return safe 400 responses for malformed JSON', async () => {
      const publicResponse = await submissions.POST(request('{broken'));
      assert.equal(publicResponse.status, 400);
      assert.deepEqual(await publicResponse.json(), { error: 'Invalid JSON body' });
      const adminResponse = await admin.POST(request('{broken'));
      assert.equal(adminResponse.status, 400);
      assert.deepEqual(await adminResponse.json(), { error: 'Invalid JSON body' });
    });
    await check('Tour submissions reject impossible calendar dates', async () => {
      const previousVercel = process.env.VERCEL;
      process.env.VERCEL = '1';
      try {
        for (const [index, date] of ['2099-02-30', '2099-13-01'].entries()) {
          const response = await submissions.POST(
            jsonRequest(
              {
                kind: 'tour',
                name: 'Synthetic QA',
                email: 'qa@example.test',
                date,
                time: '12:00',
                message: '',
                consent: true,
              },
              { 'x-vercel-forwarded-for': `192.0.2.${index + 1}` },
            ),
          );
          assert.equal(response.status, 400);
          assert.deepEqual(await response.json(), {
            error: 'Choose a valid future date and time.',
          });
        }
      } finally {
        if (previousVercel === undefined) delete process.env.VERCEL;
        else process.env.VERCEL = previousVercel;
      }
    });
    await check('Submission topics reject overlength input instead of truncating', async () => {
      const previousVercel = process.env.VERCEL;
      const originalWarn = console.warn;
      process.env.VERCEL = '1';
      console.warn = () => {};
      try {
        const base = {
          kind: 'contact',
          name: 'Synthetic QA',
          email: 'qa@example.test',
          message: 'Boundary test',
          consent: true,
        };
        assert.equal(
          (
            await submissions.POST(
              jsonRequest(
                { ...base, topic: 'x'.repeat(151) },
                { 'x-vercel-forwarded-for': '192.0.2.11' },
              ),
            )
          ).status,
          400,
        );
        assert.equal(
          (
            await submissions.POST(
              jsonRequest(
                { ...base, topic: 'x'.repeat(150) },
                { 'x-vercel-forwarded-for': '192.0.2.12' },
              ),
            )
          ).status,
          200,
        );
      } finally {
        if (previousVercel === undefined) delete process.env.VERCEL;
        else process.env.VERCEL = previousVercel;
        console.warn = originalWarn;
      }
    });
    await check('Email HTML escapes supplied markup and preserves Unicode text', async () => {
      const marker = '<img src=x onerror="alert(1)">';
      const email = buildEmail(
        {
          id: 'synthetic-email-test',
          kind: 'contact',
          name: '\u00c9lodie \u674e',
          email: 'qa@example.test',
          topic: 'Art & collection',
          message: `${marker}\nBonjour, \u0645\u0631\u062d\u0628\u064b\u0627 \u2014 caf\u00e9`,
          created: '2026-01-01T12:00:00.000Z',
          status: 'New',
          delivery: 'Pending',
        },
        '',
      );
      assert.equal(email.html.includes(marker), false);
      assert.match(email.html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
      assert.match(email.html, /\u00c9lodie \u674e/);
      assert.match(email.html, /\u0645\u0631\u062d\u0628/);
      assert.match(email.text, /Bonjour, \u0645\u0631\u062d\u0628\u064b\u0627 \u2014 caf\u00e9/);
      assert.match(email.text, /Art & collection/);
    });
    await check('Stored editor text renders as escaped React text', async () => {
      const React = require('react');
      const { renderToStaticMarkup } = require('react-dom/server');
      const { Context } = require('../src/shared/context/visual.ts');
      const { Copy } = require('../src/shared/components/copy.tsx');
      const marker = '<img src=x onerror="alert(1)">';
      const context = {
        data: {
          copy: { 'xss.synthetic': marker },
          visualCopy: {},
          restoredPages: {},
        },
        admin: false,
        editing: false,
        setEditing: () => {},
        save: async () => {},
      };
      const html = renderToStaticMarkup(
        React.createElement(
          Context.Provider,
          { value: context },
          React.createElement(Copy, { id: 'xss.synthetic', children: 'fallback' }),
        ),
      );
      assert.equal(html.includes(marker), false);
      assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
    });
    await check('Nodemailer encodes subject control characters as data', async () => {
      const nodemailer = require('nodemailer');
      const transporter = nodemailer.createTransport({ streamTransport: true, buffer: true });
      const entry = {
        id: 'synthetic-header-test',
        kind: 'contact',
        name: 'Ada\r\nBcc: victim@example.test',
        email: 'qa@example.test',
        topic: '',
        message: 'Synthetic message',
        created: '2026-01-01T12:00:00.000Z',
        status: 'New',
        delivery: 'Pending',
      };
      const compiled = await transporter.sendMail({
        from: 'site@example.test',
        to: 'owner@example.test',
        replyTo: { name: entry.name, address: entry.email },
        subject: buildEmail(entry, '').subject,
        text: 'Synthetic message',
      });
      assert.equal(/^Bcc:/im.test(compiled.message.toString()), false);
    });
    await check('Submission rate limit returns retry guidance after eight requests', async () => {
      const originalWarn = console.warn;
      console.warn = () => {};
      try {
        const valid = {
          kind: 'contact',
          name: 'QA',
          email: 'qa@example.com',
          message: 'Test',
          consent: true,
        };
        for (let i = 0; i < 6; i += 1)
          assert.equal(
            (await submissions.POST(jsonRequest(valid, { 'x-forwarded-for': `198.51.100.${i}` })))
              .status,
            200,
          );
      } finally {
        console.warn = originalWarn;
      }
      const limited = await submissions.POST(
        jsonRequest({
          kind: 'contact',
          name: 'QA',
          email: 'qa@example.com',
          message: 'Test',
          consent: true,
        }),
      );
      assert.equal(limited.status, 429);
      assert.equal(limited.headers.get('retry-after'), '600');
    });
    await check('Unauthenticated admin requests use the small login body cap', async () => {
      const response = await admin.POST(
        request('{}', { 'content-length': String(EDITOR_BODY_LIMIT_BYTES + 1) }),
      );
      assert.equal(response.status, 413);
      assert.deepEqual(await response.json(), { error: 'Request too large' });
    });

    const limiter = new FixedWindowRateLimiter(2, 10_000, 2);
    await check('Rate limiter has predictable retry time and per-key isolation', async () => {
      assert.deepEqual(limiter.consume('client-a', 100), { allowed: true });
      assert.deepEqual(limiter.consume('client-a', 200), { allowed: true });
      assert.deepEqual(limiter.consume('client-a', 300), { allowed: false, retryAfterSeconds: 10 });
      assert.deepEqual(limiter.consume('client-b', 300), { allowed: true });
    });
    await check('Rate limiter expires records and bounds unique-key storage', async () => {
      assert.equal(limiter.size, 2);
      assert.deepEqual(limiter.consume('client-c', 400), { allowed: false, retryAfterSeconds: 10 });
      assert.deepEqual(limiter.consume('client-c', 10_100), { allowed: true });
      assert.equal(limiter.size, 2);
    });
    await check('Untrusted forwarding headers do not create client-specific keys', async () => {
      assert.equal(
        requestRateLimitKey(request('{}', { 'x-forwarded-for': '198.51.100.1' })),
        'shared',
      );
      assert.equal(
        requestRateLimitKey(request('{}', { 'x-forwarded-for': '198.51.100.2' })),
        'shared',
      );
    });
    await check('Vercel runtime client IP is used only from its platform header', async () => {
      process.env.VERCEL = '1';
      assert.equal(
        requestRateLimitKey(
          request('{}', {
            'x-vercel-forwarded-for': '203.0.113.7',
            'x-forwarded-for': '198.51.100.1',
          }),
        ),
        'vercel:203.0.113.7',
      );
      assert.equal(
        requestRateLimitKey(request('{}', { 'x-forwarded-for': '198.51.100.2' })),
        'shared',
      );
      assert.equal(
        requestRateLimitKey(
          request('{}', {
            'x-vercel-forwarded-for': 'spoofed-client-value',
            'x-forwarded-for': '203.0.113.91',
          }),
        ),
        'shared',
        'malformed platform-header data falls back to the shared local bucket',
      );
      delete process.env.VERCEL;
      assert.equal(
        requestRateLimitKey(request('{}', { 'x-vercel-forwarded-for': '203.0.113.7' })),
        'shared',
        'provider-specific forwarding metadata is ignored outside the configured platform runtime',
      );
    });
    await check(
      'Unexpected action failures are sanitized while validation messages stay useful',
      async () => {
        assert.equal(
          publicActionError(new Error('SQL connection failed for internal-host'), 'Save failed'),
          'Save failed',
        );
        assert.equal(
          publicActionError(new Error('Invalid layout'), 'Save failed'),
          'Invalid layout',
        );
        assert.equal(
          publicActionError(
            new Error(
              'Could not store the photo on Cloudinary. Cloudinary upload failed (400): upstream detail',
            ),
            'Save failed',
          ),
          'Cloudinary upload failed. Please try again.',
        );
      },
    );

    await check('Unauthenticated admin reads and mutations are denied', async () => {
      cookie = '';
      assert.equal((await admin.GET()).status, 401);
      assert.equal(
        (
          await admin.POST(
            jsonRequest({ action: 'copy', key: 'home:title', value: 'x', admin: true, role: 'admin' }),
          )
        ).status,
        401,
      );
      assert.equal(
        (
          await visual.POST(
            jsonRequest({ action: 'text', key: 'home/test', value: 'x', admin: true, isAdmin: true }),
          )
        ).status,
        403,
      );
      assert.equal(
        (await visual.POST(request('{}', { origin: 'https://other.example' }))).status,
        403,
      );
    });

    await check('Missing or undersized authentication configuration fails closed', async () => {
      const originalPassword = process.env.ADMIN_PASSWORD;
      const originalSecret = process.env.ADMIN_SESSION_SECRET;
      const configurations = [
        { password: undefined, secret: undefined },
        { password: 'short', secret: 'x'.repeat(32) },
        { password: 'test-only-password-long-enough', secret: 'short' },
      ];
      try {
        cookie = '';
        for (const configuration of configurations) {
          if (configuration.password === undefined) delete process.env.ADMIN_PASSWORD;
          else process.env.ADMIN_PASSWORD = configuration.password;
          if (configuration.secret === undefined) delete process.env.ADMIN_SESSION_SECRET;
          else process.env.ADMIN_SESSION_SECRET = configuration.secret;
          assert.equal((await admin.GET()).status, 401);
          const login = await admin.POST(
            jsonRequest({ action: 'login', password: 'test-only-password-long-enough' }),
          );
          assert.equal(login.status, 503);
          assert.equal(login.headers.get('set-cookie'), null);
        }
      } finally {
        if (originalPassword === undefined) delete process.env.ADMIN_PASSWORD;
        else process.env.ADMIN_PASSWORD = originalPassword;
        if (originalSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
        else process.env.ADMIN_SESSION_SECRET = originalSecret;
      }
    });

    const originalNow = Date.now;
    const originalNodeEnv = process.env.NODE_ENV;
    const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
    let now = 1_900_000_000_000;
    Date.now = () => now;
    process.env.NODE_ENV = 'production';
    process.env.NEXT_PUBLIC_SITE_URL = 'https://nada.example.test';
    try {
      await check(
        'Login failures are isolated by the trusted Vercel client identifier',
        async () => {
          process.env.VERCEL = '1';
          for (let i = 0; i < 10; i += 1) {
            const response = await admin.POST(
              jsonRequest(
                { action: 'login', password: 'wrong' },
                { 'x-vercel-forwarded-for': '203.0.113.10' },
              ),
            );
            assert.equal(response.status, 401);
          }
          assert.equal(
            (
              await admin.POST(
                jsonRequest(
                  { action: 'login', password: 'wrong' },
                  { 'x-vercel-forwarded-for': '203.0.113.11' },
                ),
              )
            ).status,
            401,
          );
          assert.equal(
            (
              await admin.POST(
                jsonRequest(
                  { action: 'login', password: 'wrong' },
                  { 'x-vercel-forwarded-for': '203.0.113.10' },
                ),
              )
            ).status,
            429,
          );
          delete process.env.VERCEL;
        },
      );

      await check(
        'Repeated failed logins are throttled despite spoofed X-Forwarded-For',
        async () => {
          for (let i = 0; i < 10; i += 1) {
            const response = await admin.POST(
              jsonRequest(
                { action: 'login', password: 'wrong' },
                { 'x-forwarded-for': `198.51.100.${i + 1}` },
              ),
            );
            assert.equal(response.status, 401);
          }
          const blocked = await admin.POST(
            jsonRequest(
              { action: 'login', password: 'wrong' },
              { 'x-forwarded-for': '203.0.113.99' },
            ),
          );
          assert.equal(blocked.status, 429);
          assert.equal(blocked.headers.get('retry-after'), '600');
        },
      );

      now += 600_001;
      const login = await admin.POST(
        jsonRequest({ action: 'login', password: process.env.ADMIN_PASSWORD }),
      );
      await check(
        'Login limiter expires and successful login preserves secure cookie settings',
        async () => {
          assert.equal(login.status, 200);
          const setCookie = login.headers.get('set-cookie') || '';
          assert.match(setCookie, /HttpOnly/i);
          assert.match(setCookie, /SameSite=strict/i);
          assert.match(setCookie, /Secure/i);
          assert.match(setCookie, /Max-Age=28800/i);
          cookie = login.cookies.get('nada_admin').value;
          assert.equal((await admin.GET()).status, 200);
          assert.equal(
            (
              await visual.POST(
                jsonRequest({ action: 'text', key: 'home/body-check', value: 'saved' }),
              )
            ).status,
            200,
          );
          const oversizedEditorBody = await admin.POST(
            request('{}', { 'content-length': String(EDITOR_BODY_LIMIT_BYTES + 1) }),
          );
          assert.equal(oversizedEditorBody.status, 413);
          const originalRevokeSessions = store.revokeSessions;
          store.revokeSessions = async () => {
            throw new store.AuthStateUnavailableError();
          };
          try {
            const failedLogout = await admin.POST(jsonRequest({ action: 'logout' }));
            assert.equal(failedLogout.status, 503);
            assert.doesNotMatch(failedLogout.headers.get('set-cookie') || '', /Max-Age=0/i);
            assert.equal((await admin.GET()).status, 200);
          } finally {
            store.revokeSessions = originalRevokeSessions;
          }
          const logout = await admin.POST(jsonRequest({ action: 'logout' }));
          assert.equal(logout.status, 200);
          const clearedCookie = logout.headers.get('set-cookie') || '';
          assert.match(clearedCookie, /Max-Age=0|Expires=Thu, 01 Jan 1970/i);
          assert.match(clearedCookie, /nada_admin=/i);
          cookie = '';
          assert.equal((await admin.GET()).status, 401);
        },
      );
    } finally {
      Date.now = originalNow;
      if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalNodeEnv;
      if (originalSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
      else process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
    }

    await check('Expired and tampered admin sessions are rejected', async () => {
      const expiry = String(Date.now() - 1);
      const nonce = 'test-expired-session';
      const mac = crypto
        .createHmac('sha256', process.env.ADMIN_SESSION_SECRET)
        .update(`${expiry}.${nonce}`)
        .digest('hex');
      cookie = `${expiry}.${nonce}.${mac}`;
      assert.equal((await admin.GET()).status, 401);
      cookie = 'bad.signature';
      assert.equal((await admin.GET()).status, 401);
      cookie = '';
    });

    const hiddenMediaName = '20000000-0000-4000-8000-000000000099.webp';
    const publicMediaName = '30000000-0000-4000-8000-000000000099.webp';
    const hiddenMarker = 'SENTINEL_HIDDEN_SECTION_72';
    await store.change((s) => {
      s.layouts = {
        ...(s.layouts ?? {}),
        about: [
          { id: 'visible-72', type: 'about-3', hidden: false },
          { id: 'hidden-72', type: 'about-2', hidden: true },
        ],
      };
      s.visualCopy = {
        ...(s.visualCopy ?? {}),
        'about/visible-72/app/about/page:6': 'PUBLIC_SECTION_72',
        'about/hidden-72/app/about/page:6': hiddenMarker,
        'about/removed-72/app/about/page:6': 'SENTINEL_REMOVED_SECTION_72',
      };
      s.visualImages = {
        ...(s.visualImages ?? {}),
        'about/visible-72/hero/image': `/api/visual-media/${publicMediaName}`,
        'about/hidden-72/hero/image': `/api/visual-media/${hiddenMediaName}`,
        'about/removed-72/hero/image': `/api/visual-media/${hiddenMediaName}`,
      };
      s.galleryPhotos = {
        ...(s.galleryPhotos ?? {}),
        'about/visible-72/gallery-photos': [`/api/visual-media/${publicMediaName}`],
        'about/hidden-72/gallery-photos': [`/api/visual-media/${hiddenMediaName}`],
      };
      s.removedPhotos = {
        ...(s.removedPhotos ?? {}),
        'about/hidden-72/gallery-photos': ['/api/art/19'],
      };
    });
    await check('Public page projection omits hidden block data and retains visible content', async () => {
      const projection = publicVisualData(await store.read());
      const serialized = JSON.stringify(projection);
      assert.equal(serialized.includes(hiddenMarker), false);
      assert.equal(serialized.includes('SENTINEL_REMOVED_SECTION_72'), false);
      assert.equal(serialized.includes(hiddenMediaName), false);
      assert.equal(projection.visualCopy['about/visible-72/app/about/page:6'], 'PUBLIC_SECTION_72');
      assert.deepEqual(projection.layouts.about.map((block) => block.id), ['visible-72']);
      assert.ok(projection.layouts.home.some((block) => block.id === 'home-1'));
      assert.equal(projection.layouts.home.some((block) => block.hidden), false);
      assert.deepEqual(projection.galleryPhotos['about/visible-72/gallery-photos'], [
        `/api/visual-media/${publicMediaName}`,
      ]);
    });

    await check('Root layout serializes visible data publicly and full data only for the owner', async () => {
      const React = require('react');
      const { renderToStaticMarkup } = require('react-dom/server');
      rootLayoutMocking = true;
      try {
        const RootLayout = require('../src/app/layout.tsx').default;
        const render = async () =>
          renderToStaticMarkup(
            await RootLayout({ children: React.createElement('p', null, 'synthetic page') }),
          );

        cookie = '';
        const publicHtml = await render();
        assert.ok(publicHtml.includes('data-admin="false"'));
        assert.ok(publicHtml.includes('nonce="synthetic-root-layout-nonce"'));
        assert.ok(publicHtml.includes('PUBLIC_SECTION_72'));
        assert.equal(publicHtml.includes(hiddenMarker), false);
        assert.equal(publicHtml.includes('SENTINEL_REMOVED_SECTION_72'), false);
        assert.equal(publicHtml.includes(hiddenMediaName), false);
        assert.ok(publicHtml.includes('visible-72'));

        cookie = (
          await admin.POST(jsonRequest({ action: 'login', password: process.env.ADMIN_PASSWORD }))
        ).cookies.get('nada_admin').value;
        const ownerHtml = await render();
        assert.ok(ownerHtml.includes('data-admin="true"'));
        assert.ok(ownerHtml.includes('nonce="synthetic-root-layout-nonce"'));
        assert.ok(ownerHtml.includes(hiddenMarker));
        assert.ok(ownerHtml.includes('SENTINEL_REMOVED_SECTION_72'));
        assert.ok(ownerHtml.includes(hiddenMediaName));

        cookie = '';
        const publicHtmlAfterLogout = await render();
        assert.ok(publicHtmlAfterLogout.includes('data-admin="false"'));
        assert.equal(publicHtmlAfterLogout.includes(hiddenMarker), false);
        assert.equal(publicHtmlAfterLogout.includes(hiddenMediaName), false);
      } finally {
        cookie = '';
        rootLayoutMocking = false;
      }
    });

    await check('Legacy media referenced only by a hidden block is private to public requests', async () => {
      const dir = path.join(process.env.MEDIA_ROOT, 'media');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, hiddenMediaName), Buffer.from('hidden-media-fixture'));
      fs.writeFileSync(path.join(dir, publicMediaName), Buffer.from('public-media-fixture'));
      cookie = '';
      const params = (name) => ({ params: Promise.resolve({ name }) });
      assert.equal((await visualMedia.GET(new Request('http://localhost'), params(hiddenMediaName))).status, 404);
      assert.equal((await visualMedia.GET(new Request('http://localhost'), params(publicMediaName))).status, 200);
      await store.change((s) => {
        s.visualImages['about/visible-72/shared-image'] = `/api/visual-media/${hiddenMediaName}`;
      });
      assert.equal((await visualMedia.GET(new Request('http://localhost'), params(hiddenMediaName))).status, 200);
      await store.change((s) => {
        delete s.visualImages['about/visible-72/shared-image'];
      });
      cookie = (
        await admin.POST(jsonRequest({ action: 'login', password: process.env.ADMIN_PASSWORD }))
      ).cookies.get('nada_admin').value;
      assert.equal((await visualMedia.GET(new Request('http://localhost'), params(hiddenMediaName))).status, 200);
      cookie = '';
    });

    await check('Public review response excludes private records and private review fields', async () => {
      const privateMarker = 'SENTINEL_PRIVATE_CONTACT_72';
      const tourMarker = 'SENTINEL_PRIVATE_TOUR_72';
      await store.change((s) => {
        s.entries.push(
          {
            id: '40000000-0000-4000-8000-000000000001', kind: 'contact', name: privateMarker,
            email: 'private-contact@example.test', message: privateMarker, date: '', time: '',
            topic: privateMarker, status: 'New', created: new Date().toISOString(), delivery: 'Sent',
          },
          {
            id: '40000000-0000-4000-8000-000000000002', kind: 'tour', name: tourMarker,
            email: 'private-tour@example.test', message: tourMarker, date: '2099-01-01', time: '12:00',
            topic: tourMarker, status: 'New', created: new Date().toISOString(), delivery: 'Failed',
          },
          {
            id: '40000000-0000-4000-8000-000000000003', kind: 'review', name: 'HIDDEN_REVIEWER_72',
            showName: false, email: 'private-review@example.test', message: 'PUBLIC_REVIEW_72', date: '',
            time: '', topic: privateMarker, status: 'Published', created: new Date().toISOString(),
            delivery: 'Not applicable',
          },
          {
            id: '40000000-0000-4000-8000-000000000004', kind: 'review', name: privateMarker,
            email: 'pending-review@example.test', message: privateMarker, date: '', time: '', topic: '',
            status: 'Pending', created: new Date().toISOString(), delivery: 'Not applicable',
          },
          {
            id: '40000000-0000-4000-8000-000000000005', kind: 'review', name: privateMarker,
            email: 'rejected-review@example.test', message: privateMarker, date: '', time: '', topic: '',
            status: 'Rejected', created: new Date().toISOString(), delivery: 'Not applicable',
          },
        );
      });
      const response = await submissions.GET();
      const body = await response.text();
      assert.equal(response.status, 200);
      assert.equal(body.includes(privateMarker), false);
      assert.equal(body.includes(tourMarker), false);
      assert.equal(body.includes('HIDDEN_REVIEWER_72'), false);
      assert.equal(body.includes('private-review@example.test'), false);
      assert.equal(body.includes('PUBLIC_REVIEW_72'), true);
      assert.deepEqual(JSON.parse(body), [
        { id: '40000000-0000-4000-8000-000000000003', name: '', message: 'PUBLIC_REVIEW_72' },
      ]);
    });

    await check(
      'Legitimate maximum editor text and section ordering payloads still work',
      async () => {
        cookie = (
          await admin.POST(jsonRequest({ action: 'login', password: process.env.ADMIN_PASSWORD }))
        ).cookies.get('nada_admin').value;
        const text = await visual.POST(
          jsonRequest({ action: 'text', key: 'home/limit-test/title', value: 'x'.repeat(10_000) }),
        );
        assert.equal(text.status, 200);
        const blocks = Array.from({ length: 50 }, (_, index) => ({
          id: `limit-${index}`,
          type: types[0],
          hidden: false,
        }));
        const layout = await visual.POST(jsonRequest({ action: 'layout', page: 'home', blocks }));
        assert.equal(layout.status, 200);
      },
    );

    await check(
      'Decoded image limit remains 5 MiB and rejects before external upload',
      async () => {
        let externalCalls = 0;
        globalThis.fetch = async () => {
          externalCalls += 1;
          throw new Error('Unexpected external request in API hardening test');
        };
        const bytes = Buffer.alloc(5 * 1024 * 1024 + 1);
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
        const data = `data:image/png;base64,${bytes.toString('base64')}`;
        const response = await visual.POST(
          jsonRequest({ action: 'image', key: 'home/home-1/image', data }),
        );
        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { error: 'Maximum 5 MB' });
        assert.equal(externalCalls, 0);
      },
    );

    console.log(`${checks} API hardening checks passed`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
