import { Injectable } from '@nestjs/common';
import type { OfficeEvent } from '@vto/contracts';
import { PersistenceService } from '../persistence/persistence.service';
interface EventRow { event_id: string; event_type: string; payload: OfficeEvent; created_at: Date | string; }
@Injectable()
export class EventsRepository {
  constructor(private readonly persistence: PersistenceService) {}
  isEnabled(): boolean { return this.persistence.isEnabled(); }
  async append(accountId: string, event: OfficeEvent): Promise<void> {
    await this.persistence.transaction(client => client.query(
      `INSERT INTO vto_events(event_id,account_id,event_type,payload,source)
       VALUES($1,$2,$3,$4::jsonb,$5)`,
      [event.id,accountId,event.type,JSON.stringify(event),event.source ?? 'PAPER_ENGINE'],
    ));
  }
  async list(accountId: string, limit = 100): Promise<OfficeEvent[]> {
    const result = await this.persistence.transaction(client => client.query<EventRow>(
      `SELECT event_id,event_type,payload,created_at FROM vto_events
       WHERE account_id=$1 ORDER BY event_sequence DESC LIMIT $2`,
      [accountId,Math.max(1,Math.min(limit,500))],
    ));
    return result.rows.map(row => ({ ...row.payload, id: row.event_id, type: row.event_type,
      timestamp: row.payload.timestamp ?? new Date(row.created_at).toISOString() }));
  }
}
