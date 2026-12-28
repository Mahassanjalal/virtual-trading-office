import { OnModuleDestroy } from '@nestjs/common';
import { OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server } from 'socket.io';
import { PersistenceService } from '../persistence/persistence.service';

const CHANNEL = 'vto_market_updates';

@WebSocketGateway({ namespace: '/market', cors: { origin: process.env.WEB_ORIGIN ?? 'http://localhost:5173' }, transports: ['websocket', 'polling'] })
export class MarketGateway implements OnGatewayInit, OnModuleDestroy {
  @WebSocketServer() private server?: Server;
  private unsubscribe?: () => Promise<void>();

  constructor(private readonly persistence: PersistenceService) {}

  async afterInit(server: Server): Promise<void> {
    this.server = server;
    if (this.persistence.isEnabled()) {
      this.unsubscribe = await this.persistence.subscribe(CHANNEL, payload => {
        this.server?.volatile.emit('market:update', payload);
      });
    }
  }

  onModuleDestroy(): void { void this.unsubscribe?.(); }

  publishMarketUpdate(payload: unknown): void {
    if (this.persistence.isEnabled()) {
      void this.persistence.publish(CHANNEL, payload).catch(error => {
        console.error('VTO market pub/sub failed; falling back to local socket delivery', error);
        this.server?.volatile.emit('market:update', payload);
      });
      return;
    }
    this.server?.volatile.emit('market:update', payload);
  }
}
