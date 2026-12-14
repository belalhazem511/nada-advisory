const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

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

const { validateSqlStore } = require('../lib/store-sql-validation.ts');
const { schemaName } = require('../lib/db/pool.ts');
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const image = `https://res.cloudinary.com/test/image/upload/v1/nada-advisory/${id}.webp`;
const validEntry = () => ({
  id,
  kind: 'review',
  name: 'Zoë 東京 😀',
  showName: true,
  email: 'owner@example.com',
  message: 'Καλημέρα — مرحباً',
  date: '',
  time: '',
  topic: '',
  status: 'Published',
  created: '2026-12-12T10:20:30.000Z',
  delivery: 'Not applicable',
});
const validStore = () => ({
  entries: [validEntry()],
  copy: { ['k'.repeat(350)]: 'text' },
  media: { 1: image },
  visualCopy: { ['v'.repeat(350)]: 'Unicode 🌍' },
  visualImages: { ['i'.repeat(350)]: image },
  galleryPhotos: { ['g'.repeat(350)]: [image] },
  removedPhotos: { page: ['/api/art/1'] },
  restoredPages: { home: true },
  layouts: { home: [{ id: 'a'.repeat(100), type: 'home-1', hidden: false }] },
});

let checks = 0;
function check(name, run) {
  run();
  checks += 1;
  console.log(`PASS ${name}`);
}

function mockStoreSql({ lockFails = false, recordsets } = {}) {
  const state = { began: 0, committed: 0, rolledBack: 0, callbackRan: false, queries: [] };
  class Transaction {
    constructor() {}
    async begin() {
      state.began += 1;
    }
    async commit() {
      state.committed += 1;
    }
    async rollback() {
      state.rolledBack += 1;
    }
  }
  class Request {
    constructor() {
      this.inputs = {};
    }
    input(name, _type, value) {
      this.inputs[name] = value;
      return this;
    }
    async query(statement) {
      state.queries.push({ statement, inputs: { ...this.inputs } });
      if (statement.includes('sp_getapplock')) {
        if (lockFails) throw new Error('Could not lock the store; try again.');
        return {};
      }
      return { recordsets: recordsets ?? Array.from({ length: 9 }, () => []) };
    }
  }
  const fakeSql = {
    Transaction,
    Request,
    UniqueIdentifier: 'UniqueIdentifier',
    VarChar: (size) => `VarChar(${size})`,
    NVarChar: (size) => `NVarChar(${size})`,
    Bit: 'Bit',
    Date: 'Date',
    DateTime2: (size) => `DateTime2(${size})`,
    MAX: 'MAX',
  };
  const pool = {};
  const originalLoad = Module._load;
  const storePath = path.resolve(__dirname, '../lib/store-sql.ts');
  delete require.cache[storePath];
  Module._load = function (request, ...args) {
    if (request === 'mssql') return fakeSql;
    if (request === './db/pool') return { getPool: async () => pool, schemaName: () => 'dbo' };
    if (request === './media-files') return { removeImage: async () => true };
    if (request === './cloudinary.mjs') return { remoteImageSize: async () => 0 };
    return originalLoad.call(this, request, ...args);
  };
  let change;
  try {
    change = require(storePath).change;
  } finally {
    Module._load = originalLoad;
  }
  return { change, state };
}

async function run() {
  check('SQL-compatible store accepts schema-boundary lengths and Unicode', () => {
    assert.doesNotThrow(() => validateSqlStore(validStore()));
  });
  check('Overlength NVARCHAR values are rejected without truncation', () => {
    for (const field of ['name', 'email', 'topic']) {
      const store = validStore();
      store.entries[0][field] = 'x'.repeat(field === 'name' ? 121 : field === 'email' ? 255 : 151);
      assert.throws(() => validateSqlStore(store), /exceeds the SQL limit/);
    }
  });
  check('Unicode length is measured in SQL-compatible UTF-16 units', () => {
    const store = validStore();
    store.entries[0].name = '😀'.repeat(60);
    assert.doesNotThrow(() => validateSqlStore(store));
    store.entries[0].name += '😀';
    assert.throws(() => validateSqlStore(store), /exceeds the SQL limit/);
  });
  check('Invalid calendar dates and times are rejected rather than stored as NULL', () => {
    for (const [field, value] of [
      ['date', '2026-02-30'],
      ['time', '24:00'],
    ]) {
      const store = validStore();
      store.entries[0][field] = value;
      assert.throws(() => validateSqlStore(store), new RegExp(`entries\\[0\\]\\.${field}`));
    }
  });
  check('Duplicate identifiers and unsupported media references are rejected', () => {
    const duplicate = validStore();
    duplicate.entries.push({ ...validEntry(), id: id.toUpperCase() });
    assert.throws(() => validateSqlStore(duplicate), /duplicate entry id/);
    const invalid = validStore();
    invalid.galleryPhotos.home = ['/api/art/1'];
    assert.throws(() => validateSqlStore(invalid), /not a supported registered image reference/);
  });
  check('Media URL length, GUID identity, and artwork slots match SQL constraints', () => {
    const longUrl = validStore();
    longUrl.media['1'] = `https://x/${id}.webp?${'q'.repeat(400)}`;
    assert.throws(() => validateSqlStore(longUrl), /SQL limit of 400/);
    const conflictingExtension = validStore();
    conflictingExtension.galleryPhotos.home = [image.replace('.webp', '.png')];
    assert.throws(() => validateSqlStore(conflictingExtension), /different file extension/);
    const invalidSlot = validStore();
    invalidSlot.media['20'] = image;
    assert.throws(() => validateSqlStore(invalidSlot), /media slot 20 is unsupported/);
  });
  check('Schema key and gallery uniqueness boundaries are enforced', () => {
    const keyTooLong = validStore();
    keyTooLong.visualCopy['k'.repeat(351)] = 'value';
    assert.throws(() => validateSqlStore(keyTooLong), /SQL limit of 350/);
    const duplicatePhoto = validStore();
    duplicatePhoto.galleryPhotos.home = [image, image];
    assert.throws(() => validateSqlStore(duplicatePhoto), /duplicate image/);
  });
  check('Duplicate layout block IDs and overlength block fields are rejected', () => {
    const duplicate = validStore();
    duplicate.layouts.home.push({ ...duplicate.layouts.home[0] });
    assert.throws(() => validateSqlStore(duplicate), /duplicated on the page/);
    const tooLong = validStore();
    tooLong.layouts.home[0].type = 'x'.repeat(61);
    assert.throws(() => validateSqlStore(tooLong), /SQL limit of 60/);
    const invalidHidden = validStore();
    invalidHidden.layouts.home[0].hidden = 'false';
    assert.throws(() => validateSqlStore(invalidHidden), /hidden must be boolean/);
  });
  check('Configured SQL schema identifiers reject executable SQL fragments', () => {
    const original = process.env.DB_SCHEMA;
    try {
      process.env.DB_SCHEMA = 'nada_app_2';
      assert.equal(schemaName(), 'nada_app_2');
      for (const value of ['dbo]; DROP TABLE Entries;--', 'dbo.schema', 'dbo name', "dbo'--"]) {
        process.env.DB_SCHEMA = value;
        assert.throws(() => schemaName(), /Invalid DB_SCHEMA/);
      }
    } finally {
      if (original === undefined) delete process.env.DB_SCHEMA;
      else process.env.DB_SCHEMA = original;
    }
  });

  await (async () => {
    const { change, state } = mockStoreSql();
    await change((store) => {
      state.callbackRan = true;
      return store;
    });
    assert.equal(state.began, 1);
    assert.equal(state.committed, 1);
    assert.equal(state.rolledBack, 0);
    assert.equal(state.callbackRan, true);
    checks += 1;
    console.log('PASS mocked SQL adapter commits valid changes');
  })();
  await (async () => {
    const { change, state } = mockStoreSql({ lockFails: true });
    await assert.rejects(
      change(() => {
        state.callbackRan = true;
      }),
      /Could not lock/,
    );
    assert.equal(state.began, 1);
    assert.equal(state.committed, 0);
    assert.equal(state.rolledBack, 1);
    assert.equal(state.callbackRan, false);
    checks += 1;
    console.log('PASS application lock failure rolls back before mutation');
  })();
  await (async () => {
    const { change, state } = mockStoreSql();
    await assert.rejects(
      change((store) => {
        store.copy['k'.repeat(351)] = 'x';
      }),
      /SQL limit of 350/,
    );
    assert.equal(state.began, 1);
    assert.equal(state.committed, 0);
    assert.equal(state.rolledBack, 1);
    assert.equal(state.callbackRan, false);
    checks += 1;
    console.log('PASS validation failure rolls back without persistence');
  })();
  await (async () => {
    const marker = `O'Brien'); DROP TABLE Entries; -- café 雪 ${'🖼'.repeat(4)}`;
    const existingEntry = {
      Id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      Kind: 'contact',
      Name: marker,
      ShowName: null,
      Email: 'qa@example.test',
      Message: marker,
      PreferredDate: null,
      PreferredTime: null,
      Topic: marker,
      Status: 'New',
      Delivery: 'Pending',
      CreatedAt: new Date('2026-12-12T10:20:30.000Z'),
    };
    const recordsets = Array.from({ length: 9 }, () => []);
    recordsets[0] = [existingEntry];
    recordsets[1] = [{ Key: marker, Value: marker }];
    const { change, state } = mockStoreSql({ recordsets });
    await change((store) => {
      store.copy['next-key'] = 'ordinary update';
      store.entries.push({
        ...validEntry(),
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        name: 'New contact',
      });
    });
    const saved = state.queries.filter(({ statement }) => statement.includes('INSERT INTO'));
    assert.ok(saved.length > 0);
    assert.equal(saved.some(({ statement }) => statement.includes(marker)), false);
    const bound = saved.flatMap(({ inputs }) => Object.values(inputs));
    assert.ok(bound.includes(marker));
    assert.ok(bound.includes('ordinary update'));
    assert.ok(saved.every(({ statement }) => /@[pm]\d+|@p\d+|@m\d+/.test(statement)));
    assert.deepEqual(
      state.queries.filter(({ statement }) => statement.includes('sp_getapplock')).length,
      1,
    );
    checks += 1;
    console.log('PASS SQL writes bind hostile-looking and previously stored Unicode values');
  })();
  console.log(
    `${checks} database integrity checks passed (unit and mocked SQL adapter; no SQL Server connection).`,
  );
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
