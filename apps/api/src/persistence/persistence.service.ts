import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Pool, type PoolClient } from 'pg';

@Injectable()
export class PersistenceService implements OnModuleInit, OnModuleDestroy {
  private readonly pool?: Pool;
  private ready = false;
  private readonly advisoryLockReleases = new Set<() => Promise<void>>();
  private readonly readyPromise: Promise<void>;
  private resolveReady!: () => void;
  private rejectReady!: (error: Error) => void;
  private initialization?: Promise<void>;
  constructor() {
    this.readyPromise = new Promise<void>((resolve, reject) => { this.resolveReady = resolve; this.rejectReady = reject; });
    this.readyPromise.catch(() => undefined);
    const connectionString = process.env.DATABASE_URL;
    if (connectionString) {
      this.pool = new Pool({ connectionString, max: 8, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000 });
      this.initialization = this.initialize();
      this.initialization.catch(() => undefined);
    } else {
      this.resolveReady();
    }
  }

  private async initialize(): Promise<void> {
    try {
      await this.runMigrations();
      this.ready = true;
      this.resolveReady();
    } catch (error) {
      this.rejectReady(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  /** Other modules await this so migrations finish before they read persisted state, regardless of hook order. */
  waitUntilReady(): Promise<void> { return this.readyPromise; }

  async onModuleInit(): Promise<void> {
    if (this.initialization) await this.initialization;
  }

  private async runMigrations(): Promise<void> {
    if (!this.pool) return;
    const candidates = [resolve(__dirname, '../migrations'), resolve(__dirname, '../../migrations')];
    let migrationDir: string | undefined;
    let files: string[] = [];
    for (const candidate of candidates) {
      try {
        files = (await readdir(candidate)).filter(file => /^\d+_[a-z0-9_-]+\.sql$/i.test(file)).sort();
        migrationDir = candidate;
        break;
      } catch { /* try the next packaged/source migration directory */ }
    }
    if (!migrationDir) throw new Error('SQL migration directory is missing. Package apps/api/migrations with the API deployment.');
    await this.pool.query(`CREATE TABLE IF NOT EXISTS vto_schema_migrations (
      migration_name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    for (const file of files) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const applied = await client.query('SELECT migration_name FROM vto_schema_migrations WHERE migration_name = $1 FOR UPDATE', [file]);
        if (applied.rowCount === 0) {
          const sql = await readFile(resolve(migrationDir, file), 'utf8');
          await client.query(sql);
          await client.query('INSERT INTO vto_schema_migrations(migration_name) VALUES ($1)', [file]);
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw new Error(`Database migration ${file} failed: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        client.release();
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.advisoryLockReleases].map(release => release().catch(error => console.error('VTO advisory lock cleanup failed',error))));
    await this.pool?.end();
  }
  isEnabled(): boolean { return this.ready; }

  async checkHealth(): Promise<boolean> {
    if (!this.ready || !this.pool) return false;
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    if (!this.ready || !this.pool) throw new Error('PostgreSQL persistence is not configured; transactional writes are unavailable.');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async acquireAdvisoryLock(key: string): Promise<(() => Promise<void>) | null> {
    if (!this.ready || !this.pool) return null;
    const client = await this.pool.connect();
    try {
      const lock = await client.query<{ acquired: boolean }>('SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS acquired',[key]);
      if (!lock.rows[0]?.acquired) { client.release(); return null; }
      let released = false;
      const release = async () => {
        if (released) return;
        released = true;
        this.advisoryLockReleases.delete(release);
        try { await client.query('SELECT pg_advisory_unlock(hashtextextended($1,0))',[key]); }
        finally { client.release(); }
      };
      this.advisoryLockReleases.add(release);
      return release;
    } catch (error) { client.release(); throw error; }
  }

  async withAdvisoryLock<T>(key: string, work: () => Promise<T>): Promise<{ acquired: boolean; value?: T }> {
    if (!this.ready || !this.pool) return { acquired: false };
    const client = await this.pool.connect();
    let acquired = false;
    try {
      const lock = await client.query<{ acquired: boolean }>('SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS acquired',[key]);
      acquired = Boolean(lock.rows[0]?.acquired);
      if (!acquired) return { acquired: false };
      return { acquired: true, value: await work() };
    } finally {
      if (acquired) await client.query('SELECT pg_advisory_unlock(hashtextextended($1,0))',[key]).catch(() => undefined);
      client.release();
    }
  }

  async publish(channel: string, payload: unknown): Promise<void> {
    if (!this.ready || !this.pool) return;
    if (!/^[a-z0-9_]{1,60}$/.test(channel)) throw new Error('Invalid PostgreSQL notification channel.');
    await this.pool.query('SELECT pg_notify($1,$2)', [channel, JSON.stringify(payload)]);
  }

  async subscribe(channel: string, handler: (payload: unknown) => void): Promise<() => Promise<void>> {
    if (!this.ready || !this.pool) return async () => undefined;
    if (!/^[a-z0-9_]{1,60}$/.test(channel)) throw new Error('Invalid PostgreSQL notification channel.');
    const client = await this.pool.connect();
    await client.query(`LISTEN ${channel}`);
    const onNotification = (message: { channel: string; payload?: string }) => {
      if (message.channel !== channel || !message.payload) return;
      try { handler(JSON.parse(message.payload)); } catch (error) { console.error('VTO notification payload rejected', error); }
    };
    client.on('notification', onNotification);
    client.on('error', error => console.error('VTO PostgreSQL listener error', error));
    return async () => { client.removeListener('notification', onNotification); await client.query(`UNLISTEN ${channel}`).catch(() => undefined); client.release(); };
  }

  async load<T>(key: string): Promise<T | null> {
    if (!this.ready || !this.pool) return null;
    const result = await this.pool.query<{ payload: T }>('SELECT payload FROM vto_state WHERE state_key = $1', [key]);
    return result.rows[0]?.payload ?? null;
  }

  async save<T>(key: string, payload: T): Promise<void> {
    if (!this.ready || !this.pool) return;
    await this.pool.query(
      'INSERT INTO vto_state(state_key, payload, updated_at) VALUES ($1, $2::jsonb, NOW()) ON CONFLICT(state_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()',
      [key, JSON.stringify(payload)],
    );
  }
}
