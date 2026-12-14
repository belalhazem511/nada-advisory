const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => {
  module._compile(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    file,
  );
};

const marker = 'SYNTHETIC_SECRET_MARKER_token-do-not-log';
const cloudEnv = {
  CLOUDINARY_CLOUD_NAME: 'synthetic-cloud',
  CLOUDINARY_API_KEY: 'synthetic-key',
  CLOUDINARY_API_SECRET: 'synthetic-api-secret',
};

let checks = 0;
async function check(name, run) {
  await run();
  checks += 1;
  console.log(`PASS ${name}`);
}

function captureErrors(run) {
  const original = console.error;
  const records = [];
  console.error = (...args) => records.push(args);
  return Promise.resolve()
    .then(run)
    .then((result) => ({ result, records }))
    .finally(() => {
      console.error = original;
    });
}

async function run() {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  try {
    const { uploadCloudImage, destroyCloudImage } = require('../lib/cloudinary.mjs');
    const { publicActionError } = require('../lib/api-guards.ts');
    const { describeError, redactConnectionString } = await import('../scripts/lib/db.mjs');

    await check('Cloudinary provider bodies are excluded from upload and deletion errors', async () => {
      globalThis.fetch = async (_url, options) => {
        const status = options.method === 'POST' ? 400 : 503;
        return Response.json({ error: { message: marker } }, { status });
      };

      await assert.rejects(
        uploadCloudImage('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp', Buffer.from('fake'), 'image/webp', cloudEnv),
        (error) =>
          error.status === 400 &&
          error.code === 'ECLOUDINARY_HTTP' &&
          !error.message.includes(marker),
      );
      await assert.rejects(
        destroyCloudImage(
          'https://res.cloudinary.com/synthetic-cloud/image/upload/sample.webp',
          cloudEnv,
        ),
        (error) =>
          error.status === 503 &&
          error.code === 'ECLOUDINARY_HTTP' &&
          !error.message.includes(marker),
      );
      assert.equal(
        publicActionError(new Error(`Could not store the photo on Cloudinary. Cloudinary upload failed (400). ${marker}`), 'Save failed'),
        'Cloudinary upload failed. Please try again.',
      );
    });

    await check('Shared safe diagnostics keep allowlisted code and status only', async () => {
      const { logSafeError, safeErrorDetails } = await import('../lib/safe-logging.mjs');
      const error = new Error(`database credential=${marker}; raw response=${marker}`);
      error.code = 'EREQUEST';
      error.status = 502;
      assert.deepEqual(safeErrorDetails(error), { code: 'EREQUEST', status: 502 });

      const { records } = await captureErrors(async () => logSafeError('sql', 'query', error));
      const output = JSON.stringify(records);
      assert.equal(output.includes(marker), false);
      assert.match(output, /EREQUEST/);
      assert.match(output, /502/);
      assert.deepEqual(
        safeErrorDetails({ code: marker, status: marker }),
        {},
        'untrusted diagnostic fields are discarded',
      );
    });

    await check('SQL pool errors are logged without connection details', async () => {
      const originalLoad = Module._load;
      const poolPath = path.resolve(__dirname, '../lib/db/pool.ts');
      delete require.cache[poolPath];
      let onError;
      const mockPool = { on: (_event, handler) => { onError = handler; }, close: async () => {} };
      Module._load = function (request, ...args) {
        if (request === 'mssql') return { connect: async () => mockPool };
        return originalLoad.call(this, request, ...args);
      };
      let poolModule;
      try {
        poolModule = require(poolPath);
      } finally {
        Module._load = originalLoad;
      }
      process.env.DATABASE_CONNECTION_STRING = `Server=private.synthetic;Password=${marker}`;
      await poolModule.getPool();
      const { records } = await captureErrors(async () => {
        const error = new Error(`connection password=${marker}`);
        error.code = 'ELOGIN';
        onError(error);
      });
      const output = JSON.stringify(records);
      assert.equal(output.includes(marker), false);
      assert.match(output, /ELOGIN/);
      await poolModule.resetPool();
    });

    await check('Media discard logs omit private references and provider messages', async () => {
      const originalLoad = Module._load;
      const mediaPath = path.resolve(__dirname, '../lib/media-files.ts');
      delete require.cache[mediaPath];
      Module._load = function (request, ...args) {
        if (request === './media.mjs') return { contentTypeFor: () => 'image/webp', deleteMedia: async () => false };
        if (request === './cloudinary.mjs')
          return {
            destroyCloudImage: async () => {
              const error = new Error(`provider said ${marker}`);
              error.code = 'EAUTH';
              error.status = 403;
              throw error;
            },
            isCloudinaryUrl: () => true,
            uploadCloudImage: async () => ({ url: '', publicId: '', bytes: 0 }),
          };
        return originalLoad.call(this, request, ...args);
      };
      let discardImage;
      try {
        discardImage = require(mediaPath).discardImage;
      } finally {
        Module._load = originalLoad;
      }

      const { records } = await captureErrors(() =>
        discardImage(`https://media.example.test/${marker}`),
      );
      const output = JSON.stringify(records);
      assert.equal(output.includes(marker), false);
      assert.match(output, /EAUTH/);
      assert.match(output, /403/);
    });

    await check('SMTP notification failures log safe diagnostics and retain Failed status', async () => {
      const originalLoad = Module._load;
      const storeCommonPath = path.resolve(__dirname, '../lib/store-common.ts');
      delete require.cache[storeCommonPath];
      const smtpError = new Error(`AUTH failed with ${marker}`);
      smtpError.code = 'EAUTH';
      smtpError.responseCode = 535;
      let smtpSendMail = async () => { throw smtpError; };
      Module._load = function (request, ...args) {
        if (request === 'next/headers') return { cookies: async () => ({ get: () => undefined }) };
        if (request === 'nodemailer')
          return { createTransport: () => ({ sendMail: (...args) => smtpSendMail(...args) }) };
        return originalLoad.call(this, request, ...args);
      };
      let notify;
      try {
        notify = require(storeCommonPath).notify;
      } finally {
        Module._load = originalLoad;
      }

      process.env.SMTP_HOST = 'smtp.synthetic.test';
      process.env.SMTP_PORT = '587';
      process.env.SMTP_USER = 'synthetic-user';
      process.env.SMTP_PASSWORD = 'synthetic-password';
      process.env.NOTIFY_FROM = 'site@example.test';
      process.env.NOTIFY_TO = 'owner@example.test';
      const entry = {
        id: 'synthetic-entry',
        kind: 'contact',
        name: 'Synthetic visitor',
        email: 'visitor@example.test',
        message: 'Synthetic message',
        date: '',
        time: '',
        topic: '',
        status: 'New',
        created: new Date(0).toISOString(),
        delivery: 'Pending',
      };
      const { result, records } = await captureErrors(() => notify(entry));
      assert.equal(result, 'Failed');
      const output = JSON.stringify(records);
      assert.equal(output.includes(marker), false);
      assert.match(output, /EAUTH/);
      assert.match(output, /535/);

      await check('SMTP notifications bound concurrent sends and leave capacity recoverable', async () => {
        let active = 0;
        let maximum = 0;
        let started = 0;
        const pending = [];
        smtpSendMail = () => new Promise((resolve) => {
          active += 1;
          started += 1;
          maximum = Math.max(maximum, active);
          pending.push(() => { active -= 1; resolve({ accepted: ['synthetic@example.test'] }); });
        });
        const sends = Array.from({ length: 7 }, (_, index) => notify({ ...entry, id: `synthetic-${index}` }));
        await new Promise(setImmediate);
        assert.equal(active, 2);
        assert.equal(started, 2);
        let completed = 0;
        while (completed < 6) {
          if (pending.length) {
            pending.shift()();
            completed += 1;
          }
          await new Promise(setImmediate);
        }
        const results = await Promise.all(sends);
        assert.equal(maximum, 2);
        assert.equal(results.filter((value) => value === 'Sent').length, 6);
        assert.equal(results.filter((value) => value === 'Failed').length, 1);
        assert.equal(active, 0);
      });
    });

    await check('SQL maintenance diagnostics omit raw driver messages', async () => {
      const error = new Error(`Server=private-host; Password=${marker}; ${marker}`);
      error.code = 'ELOGIN';
      const description = describeError(error);
      assert.equal(description.includes(marker), false);
      assert.match(description, /ELOGIN/);
      assert.equal(
        redactConnectionString(`Server=private-host;Password=${marker}`),
        '[connection string redacted]',
      );
    });

    console.log(`${checks} provider error safety checks passed`);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) delete process.env[key];
    }
    Object.assign(process.env, originalEnv);
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
