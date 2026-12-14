const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');
const { destroyCloudImage } = require('../lib/cloudinary.mjs');

require.extensions['.ts'] = (module, file) => {
  module._compile(
    ts.transpileModule(require('node:fs').readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    file,
  );
};

const cloudConfig = {
  CLOUDINARY_CLOUD_NAME: 'test-cloud',
  CLOUDINARY_API_KEY: 'test-key',
  CLOUDINARY_API_SECRET: 'test-secret',
  CLOUDINARY_FOLDER: 'nada-advisory',
};
const cloudUrl = (id) =>
  `https://res.cloudinary.com/test-cloud/image/upload/v1/nada-advisory/${id}.webp`;
const ids = {
  orphan: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  visual: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  gallery: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  artwork: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
};
const mediaRow = (id, url = cloudUrl(id)) => ({ Id: id, FileName: `${id}.webp`, Url: url });

function sqlAdapter({ rows, references = {}, removeImage, deleteFailures = 0 }) {
  const state = { rows: [...rows], references, deleted: [], deleteFailures, selectSql: '' };
  const pool = { state };
  class Request {
    constructor(target) {
      this.pool = target;
      this.inputs = {};
    }
    input(name, _type, value) {
      this.inputs[name] = value;
      return this;
    }
    async query(statement) {
      if (statement.includes('SELECT m.Id, m.FileName, m.Url')) {
        state.selectSql = statement;
        const referenced = (id) => Object.values(state.references).some((group) => group.has(id));
        return { recordset: state.rows.filter((row) => !referenced(row.Id)) };
      }
      if (statement.includes('DELETE FROM dbo.MediaFile WHERE Id = @Id')) {
        if (state.deleteFailures > 0) {
          state.deleteFailures -= 1;
          throw new Error('Mock SQL delete failure');
        }
        const id = this.inputs.Id;
        if (Object.values(state.references).some((group) => group.has(id))) {
          throw new Error('Mock foreign key prevented deleting a referenced media row');
        }
        state.rows = state.rows.filter((row) => row.Id !== id);
        state.deleted.push(id);
        return { rowsAffected: [1] };
      }
      throw new Error(`Unexpected SQL in media cleanup test: ${statement}`);
    }
  }

  const fakeSql = { Request, UniqueIdentifier: 'UniqueIdentifier' };
  const originalLoad = Module._load;
  const storeSqlPath = path.resolve(__dirname, '../lib/store-sql.ts');
  delete require.cache[storeSqlPath];
  Module._load = function (id, ...args) {
    if (id === 'mssql') return fakeSql;
    if (id === './db/pool') {
      return { getPool: async () => pool, schemaName: () => 'dbo' };
    }
    if (id === './media-files') return { removeImage };
    return originalLoad.call(this, id, ...args);
  };
  let pruneMedia;
  try {
    pruneMedia = require(storeSqlPath).pruneMedia;
  } finally {
    Module._load = originalLoad;
  }
  return { state, pruneMedia };
}

let checks = 0;
async function check(name, run) {
  await run();
  checks += 1;
  console.log(`PASS ${name}`);
}

async function cloudinaryResult(responseFactory, url = cloudUrl(ids.orphan), env = cloudConfig) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => responseFactory();
  try {
    return await destroyCloudImage(url, env);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function run() {
  const originalError = console.error;
  const originalWarn = console.warn;
  try {
    const cloudDeleteResponse = (result) =>
      Response.json({ deleted: { [`nada-advisory/${ids.orphan}`]: result } });

    await check('Cloudinary confirmed deletion succeeds', async () => {
      assert.equal(await cloudinaryResult(() => cloudDeleteResponse('deleted')), true);
    });
    await check('Cloudinary verified not-found is idempotent success', async () => {
      assert.equal(await cloudinaryResult(() => cloudDeleteResponse('not_found')), true);
    });
    await check('Missing Cloudinary configuration is not treated as deletion', async () => {
      console.warn = () => {};
      assert.equal(
        await cloudinaryResult(() => assert.fail('must not fetch'), cloudUrl(ids.orphan), {}),
        false,
      );
    });
    await check('Ambiguous Cloudinary response is not treated as deletion', async () => {
      assert.equal(await cloudinaryResult(() => Response.json({ deleted: {} })), false);
      assert.equal(await cloudinaryResult(() => new Response('invalid response')), false);
    });
    await check('Cloudinary authorization and network failures remain failures', async () => {
      await assert.rejects(
        cloudinaryResult(() => Response.json({ error: 'denied' }, { status: 401 })),
      );
      const originalFetch = globalThis.fetch;
      globalThis.fetch = async () => {
        throw new TypeError('Mock network failure');
      };
      try {
        await assert.rejects(
          destroyCloudImage(cloudUrl(ids.orphan), cloudConfig),
          /Mock network failure/,
        );
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    await check(
      'Orphan scanning is non-destructive and shared media remains registered',
      async () => {
        const rows = [
          mediaRow(ids.orphan),
          mediaRow(ids.visual),
          mediaRow(ids.gallery),
          mediaRow(ids.artwork),
        ];
        console.warn = () => {};
        let deletionCalls = 0;
        const adapter = sqlAdapter({
          rows,
          removeImage: async () => {
            deletionCalls += 1;
            return true;
          },
          references: {
            visual: new Set([ids.visual]),
            gallery: new Set([ids.gallery]),
            artwork: new Set([ids.artwork]),
          },
        });
        assert.deepEqual(await adapter.pruneMedia(), []);
        assert.equal(adapter.state.rows.length, 4);
        assert.deepEqual(adapter.state.deleted, []);
        assert.equal(deletionCalls, 0);
        assert.match(adapter.state.selectSql, /NOT EXISTS[\s\S]*VisualImage/);
        assert.match(adapter.state.selectSql, /NOT EXISTS[\s\S]*GalleryPhoto/);
        assert.match(adapter.state.selectSql, /NOT EXISTS[\s\S]*ArtworkMedia/);
      },
    );
    await check('Repeated orphan scans preserve registry recovery information', async () => {
      console.warn = () => {};
      const adapter = sqlAdapter({ rows: [mediaRow(ids.orphan)] });
      assert.deepEqual(await adapter.pruneMedia(), []);
      assert.deepEqual(await adapter.pruneMedia(), []);
      assert.equal(adapter.state.rows.length, 1);
      assert.deepEqual(adapter.state.deleted, []);
    });

    console.log(`${checks} SQL media cleanup checks passed`);
  } finally {
    console.error = originalError;
    console.warn = originalWarn;
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
