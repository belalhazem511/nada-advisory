const assert = require('node:assert/strict');
const { isTrustedMediaUrl, remoteImageExists, remoteImageSize } = require('../lib/cloudinary.mjs');

const cloudEnv = { CLOUDINARY_CLOUD_NAME: 'synthetic-cloud' };
const cloudUrl =
  'https://res.cloudinary.com/synthetic-cloud/image/upload/v1/sample.webp';

let checks = 0;
async function check(name, run) {
  await run();
  checks += 1;
  console.log(`PASS ${name}`);
}

async function run() {
  const originalFetch = globalThis.fetch;
  try {
    await check('Configured Cloudinary delivery URL is trusted', async () => {
      assert.equal(isTrustedMediaUrl(cloudUrl, cloudEnv), true);
      assert.equal(
        isTrustedMediaUrl(
          'https://res.cloudinary.com/other-cloud/image/upload/sample.webp',
          cloudEnv,
        ),
        false,
      );
    });

    await check('Untrusted schemes, hosts, and local destinations are rejected', async () => {
      for (const url of [
        'http://res.cloudinary.com/synthetic-cloud/image/upload/a.webp',
        'https://example.invalid/a.webp',
        'https://localhost/a.webp',
        'https://127.0.0.1/a.webp',
        'https://user:pass@res.cloudinary.com/synthetic-cloud/image/upload/a.webp',
        'https://res.cloudinary.com:8443/synthetic-cloud/image/upload/a.webp',
      ]) {
        assert.equal(isTrustedMediaUrl(url, cloudEnv), false, url);
      }
    });

    await check('Only explicit HTTPS custom delivery origins are trusted', async () => {
      const env = {
        ...cloudEnv,
        CLOUDINARY_DELIVERY_ORIGINS: 'https://cdn.synthetic.invalid',
      };
      assert.equal(isTrustedMediaUrl('https://cdn.synthetic.invalid/image/a.webp', env), true);
      assert.equal(isTrustedMediaUrl('http://cdn.synthetic.invalid/image/a.webp', env), false);
      assert.equal(
        isTrustedMediaUrl('https://cdn.synthetic.invalid.evil/image/a.webp', env),
        false,
      );
      assert.equal(
        isTrustedMediaUrl('https://cdn.synthetic.invalid/image/a.webp', {
          ...cloudEnv,
          CLOUDINARY_DELIVERY_ORIGINS: 'https://cdn.synthetic.invalid/path',
        }),
        false,
      );
    });

    await check('Trusted metadata lookup uses HEAD and refuses redirects', async () => {
      const calls = [];
      globalThis.fetch = async (url, options) => {
        calls.push({ url, options });
        return new Response(null, {
          status: 302,
          headers: { Location: 'https://untrusted.invalid/redirect', 'Content-Length': '88' },
        });
      };
      assert.equal(await remoteImageSize(cloudUrl, cloudEnv), 0);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].options.method, 'HEAD');
      assert.equal(calls[0].options.redirect, 'manual');
    });

    await check('Explicitly configured HTTPS delivery origin remains supported', async () => {
      let calls = 0;
      globalThis.fetch = async (_url, options) => {
        calls += 1;
        assert.equal(options.redirect, 'manual');
        return new Response(null, {
          status: 200,
          headers: { 'Content-Length': '1234' },
        });
      };
      assert.equal(
        await remoteImageSize('https://cdn.synthetic.invalid/images/a.webp', {
          ...cloudEnv,
          CLOUDINARY_DELIVERY_ORIGINS: 'https://cdn.synthetic.invalid',
        }),
        1234,
      );
      assert.equal(calls, 1);
    });

    await check('Rejected URLs never reach fetch', async () => {
      let calls = 0;
      globalThis.fetch = async () => {
        calls += 1;
        throw new Error('fetch must not be called');
      };
      assert.equal(await remoteImageSize('http://127.0.0.1/private', cloudEnv), 0);
      assert.equal(calls, 0);
    });

    await check('Media existence distinguishes confirmed absence from unknown responses', async () => {
      globalThis.fetch = async () => new Response(null, { status: 404 });
      assert.equal(await remoteImageExists(cloudUrl, cloudEnv), false);
      globalThis.fetch = async () => new Response(null, { status: 503 });
      assert.equal(await remoteImageExists(cloudUrl, cloudEnv), null);
      globalThis.fetch = async () => new Response(null, { status: 302 });
      assert.equal(await remoteImageExists(cloudUrl, cloudEnv), null);
      assert.equal(
        await remoteImageExists('https://unknown.invalid/image.webp', cloudEnv),
        null,
      );
    });

    console.log(`${checks} media safety checks passed`);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
