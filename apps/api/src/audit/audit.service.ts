import { BadRequestException, Injectable } from '@nestjs/common';
import { PersistenceService } from '../persistence/persistence.service';

export interface AuditEntry {
  auditId: string;
  actorUserId?: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface AuditQuery {
  action?: string;
  search?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export interface AuditSearchResult {
  entries: AuditEntry[];
  total: number;
  limit: number;
  offset: number;
}

interface AuditRow {
  audit_id: string; actor_user_id: string | null; action: string; resource_type: string;
  resource_id: string | null; details: Record<string, unknown>; created_at: Date | string;
}

/** Read-only search over the append-only account audit journal. */
@Injectable()
export class AuditService {
  constructor(private readonly persistence: PersistenceService) {}

  async search(accountId: string, query: AuditQuery): Promise<AuditSearchResult> {
    if (!this.persistence.isEnabled()) {
      throw new BadRequestException('Audit search requires PostgreSQL-backed audit storage.');
    }
    const limit = Math.max(1, Math.min(Math.floor(Number(query.limit) || 25), 100));
    const offset = Math.max(0, Math.floor(Number(query.offset) || 0));
    const clauses = ['account_id=$1'];
    const params: unknown[] = [accountId];
    if (query.action?.trim()) {
      params.push(query.action.trim().toUpperCase());
      clauses.push(`action=$${params.length}`);
    }
    if (query.search?.trim()) {
      params.push(`%${query.search.trim().slice(0, 120).replace(/[%_]/g, '\\$&')}%`);
      const index = params.length;
      clauses.push(`(action ILIKE $${index} OR resource_type ILIKE $${index} OR COALESCE(resource_id,'') ILIKE $${index} OR details::text ILIKE $${index})`);
    }
    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) throw new BadRequestException('from must be an ISO date.');
      params.push(from.toISOString());
      clauses.push(`created_at >= $${params.length}`);
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) throw new BadRequestException('to must be an ISO date.');
      params.push(to.toISOString());
      clauses.push(`created_at <= $${params.length}`);
    }
    const where = clauses.join(' AND ');
    return this.persistence.transaction(async client => {
      const count = await client.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM vto_audit_logs WHERE ${where}`, params,
      );
      const rows = await client.query<AuditRow>(
        `SELECT audit_id,actor_user_id,action,resource_type,resource_id,details,created_at
         FROM vto_audit_logs WHERE ${where} ORDER BY created_at DESC, audit_id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset],
      );
      return {
        total: count.rows[0]?.total ?? 0, limit, offset,
        entries: rows.rows.map(row => ({
          auditId: row.audit_id, action: row.action, resourceType: row.resource_type,
          ...(row.actor_user_id ? { actorUserId: row.actor_user_id } : {}),
          ...(row.resource_id ? { resourceId: row.resource_id } : {}),
          details: row.details ?? {}, createdAt: new Date(row.created_at).toISOString(),
        })),
      };
    });
  }
}
