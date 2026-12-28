import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool } from 'pg';

@Injectable()
export class PersistenceService implements OnModuleInit, OnModuleDestroy {
  private readonly pool?: Pool;
  private ready = false;
  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (connectionString) this.pool = new Pool({ connectionString, max: 8, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000 });
  }
  async onModuleInit(): Promise<void> {
    if (!this.pool) return;
    await this.pool.query(`CREATE TABLE IF NOT EXISTS vto_state (
      state_key TEXT PRIMARY KEY,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    this.ready = true;
  }
  async onModuleDestroy(): Promise<void> { await this.pool?.end(); }
  isEnabled(): boolean { return this.ready; }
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
