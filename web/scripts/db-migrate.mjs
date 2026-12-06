#!/usr/bin/env node
// Create (or verify) the SQL Server schema.
//
//   npm run db:migrate                 apply lib/db/ddl.sql
//   npm run db:migrate -- --dry-run     print the SQL without connecting
//   npm run db:migrate -- --schema=nada_test
//
// Safe to re-run: every object in ddl.sql is guarded.
import {
  connect,
  describeError,
  hasFlag,
  keyCollation,
  readDdl,
  redactConnectionString,
  resolveConnectionString,
  resolveSchema,
  splitBatches,
  tableInventory,
} from './lib/db.mjs';

const HELP = `Usage: node scripts/db-migrate.mjs [options]

Options:
  --dry-run              Print the DDL that would run, then exit (no connection).
  --schema=<name>        Target schema (default: DB_SCHEMA or dbo).
  --connection=<string>  Override DATABASE_CONNECTION_STRING.
  --help                 Show this message.

Environment:
  DATABASE_CONNECTION_STRING   ADO-style connection string (required unless --dry-run).
  DB_SCHEMA                    Schema for the app tables (default: dbo).`;

const argv = process.argv.slice(2);
if (hasFlag(argv, 'help')) {
  console.log(HELP);
  process.exit(0);
}

const dryRun = hasFlag(argv, 'dry-run');

try {
  const schema = resolveSchema(argv);
  const batches = splitBatches(await readDdl(schema));

  if (dryRun) {
    console.log(`-- Target schema: ${schema}`);
    console.log(`-- ${batches.length} batch(es) from lib/db/ddl.sql`);
    console.log('-- Dry run: no connection opened, nothing executed.\n');
    batches.forEach((batch, index) => {
      console.log(`-- ---------- batch ${index + 1} of ${batches.length} ----------`);
      console.log(batch);
      console.log('');
    });
    process.exit(0);
  }

  const connectionString = resolveConnectionString(argv);
  console.log(`Connecting to ${redactConnectionString(connectionString)}`);
  const pool = await connect(argv);

  try {
    const before = await tableInventory(pool, schema);
    console.log(`Schema "${schema}": ${before.length} existing table(s).`);

    for (const [index, batch] of batches.entries()) {
      try {
        await pool.request().batch(batch);
      } catch (error) {
        const label = batch
          .split('\n')
          .find((line) => line.trim() && !line.trim().startsWith('--'))
          ?.trim()
          .slice(0, 120);
        throw new Error(`Batch ${index + 1}/${batches.length} failed (${label ?? 'unknown'}):\n${describeError(error)}`);
      }
    }

    const after = await tableInventory(pool, schema);
    const known = new Set(before.map((table) => table.name));
    const created = after.filter((table) => !known.has(table.name));

    console.log(
      created.length
        ? `Created ${created.length} table(s): ${created.map((table) => table.name).join(', ')}`
        : 'Nothing to create - schema is already current.',
    );
    console.log('\nTables:');
    for (const table of after) {
      console.log(`  ${table.name.padEnd(18)} ${String(table.rows).padStart(8)} row(s)`);
    }

    const collation = await keyCollation(pool, schema);
    if (collation && !/_BIN2$/i.test(collation)) {
      console.error(
        `\nWARNING: ContentText.[Key] collation is ${collation}, expected *_BIN2.\n` +
          '         Case-sensitive content keys will collide. Recreate the table from ddl.sql.',
      );
      process.exitCode = 2;
    } else if (collation) {
      console.log(`\nKey collation OK: ${collation}`);
    }
  } finally {
    await pool.close();
  }
} catch (error) {
  console.error(`\nMigration failed.\n${describeError(error)}`);
  process.exitCode = 1;
}
