#!/usr/bin/env node
/**
 * Logical backup and restore drill for the paper-trading database.
 *
 * 1. Reads every public table into NDJSON files (the backup artifact).
 * 2. Restores them into a throwaway schema (CREATE TABLE ... LIKE public.x INCLUDING ALL)
 *    because a test database may not be creatable with the application role.
 * 3. Compares per-table row counts and key money totals, then drops the schema.
 *
 * This proves the data can be exported and reloaded without changing the live tables.
 * It is not a substitute for encrypted off-site backups or PITR.
 *
 * Usage: DATABASE_URL=postgresql://... node apps/api/scripts/backup-restore-drill.mjs [--keep]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is required (read it from the project .env, never commit it).');
  process.exit(2);
}
const keep = process.argv.includes('--keep');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = path.resolve(process.env.BACKUP_DRILL_DIR ?? '/tmp', `vto-backup-${stamp}`);
const drillSchema = `vto_drill_${randomBytes(4).toString('hex')}`;
const client = new pg.Client({ connectionString: url });

const quote = value => `"${String(value).replace(/"/g, '""')}"`;

async function main() {
  await mkdir(outDir, { recursive: true });
  await client.connect();
  const tables = (await client.query(
    `SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`,
  )).rows.map(row => row.tablename);
  if (!tables.includes('vto_account_breakers')) {
    throw new Error('Migration 0018 is not applied: vto_account_breakers is missing.');
  }

  const manifest = { createdAt: new Date().toISOString(), database: new URL(url).pathname.slice(1), tables: {} };
  for (const table of tables) {
    const result = await client.query(`SELECT * FROM public.${quote(table)}`);
    manifest.tables[table] = { rows: result.rowCount, columns: result.fields.map(field => field.name) };
    await writeFile(path.join(outDir, `${table}.ndjson`),
      result.rows.map(row => JSON.stringify(row)).join('\n') + (result.rows.length ? '\n' : ''), 'utf8');
  }
  await writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  // Key invariants that a usable restore must keep.
  const money = await client.query(
    `SELECT (SELECT COALESCE(SUM(cash_usd),0) FROM public.vto_account_balances) AS cash,
            (SELECT COUNT(*) FROM public.vto_orders) AS orders,
            (SELECT COUNT(*) FROM public.vto_ledger_entries) AS ledger`,
  );
  manifest.invariants = money.rows[0];

  await client.query(`CREATE SCHEMA ${quote(drillSchema)}`);
  try {
    for (const table of tables) {
      const result = await client.query(`SELECT * FROM public.${quote(table)}`);
      // Sequence-backed defaults are irrelevant inside the drill schema.
      await client.query(`CREATE TABLE ${quote(drillSchema)}.${quote(table)} (LIKE public.${quote(table)} INCLUDING ALL)`);
      if (result.rows.length === 0) continue;
      const columns = result.fields.map(field => field.name);
      // pg returns json/jsonb as JavaScript objects; serialize them back to JSON text for the insert.
      const jsonColumns = new Set(result.fields.filter(field => field.dataTypeID === 114 || field.dataTypeID === 3802).map(field => field.name));
      const placeholders = columns.map((_, index) => `$${index + 1}`).join(',');
      const insert = `INSERT INTO ${quote(drillSchema)}.${quote(table)} (${columns.map(quote).join(',')}) VALUES (${placeholders})`;
      for (const row of result.rows) {
        await client.query(insert, columns.map(column => {
          const value = row[column];
          return jsonColumns.has(column) && value !== null && typeof value === 'object' ? JSON.stringify(value) : value;
        }));
      }
    }
    for (const table of tables) {
      const live = manifest.tables[table].rows;
      const restored = (await client.query(`SELECT COUNT(*)::int AS count FROM ${quote(drillSchema)}.${quote(table)}`)).rows[0].count;
      if (live !== restored) throw new Error(`Restore mismatch for ${table}: ${live} vs ${restored}`);
    }
    const restoredMoney = await client.query(
      `SELECT (SELECT COALESCE(SUM(cash_usd),0) FROM ${quote(drillSchema)}.vto_account_balances) AS cash,
              (SELECT COUNT(*) FROM ${quote(drillSchema)}.vto_orders) AS orders,
              (SELECT COUNT(*) FROM ${quote(drillSchema)}.vto_ledger_entries) AS ledger`,
    );
    if (Number(restoredMoney.rows[0].cash) !== Number(manifest.invariants.cash)
      || Number(restoredMoney.rows[0].orders) !== Number(manifest.invariants.orders)
      || Number(restoredMoney.rows[0].ledger) !== Number(manifest.invariants.ledger)) {
      throw new Error('Restore cash/order/ledger totals differ from the live database.');
    }
    console.log(`Backup written: ${outDir}`);
    console.log(`Restore verified: ${tables.length} tables, ${manifest.invariants.orders} orders, cash total ${manifest.invariants.cash}`);
    console.log('Drill schema dropped; live tables were not modified.');
  } finally {
    if (!keep) await client.query(`DROP SCHEMA IF EXISTS ${quote(drillSchema)} CASCADE`);
    await client.end();
  }
}

main().catch(async error => {
  console.error('Backup/restore drill failed:', error.message);
  try { await client.query(`DROP SCHEMA IF EXISTS ${quote(drillSchema)} CASCADE`); } catch { /* connection may be closed */ }
  await client.end().catch(() => undefined);
  process.exit(1);
});
