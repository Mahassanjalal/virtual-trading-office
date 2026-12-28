import { WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server } from 'socket.io';

@WebSocketGateway({ namespace: '/market', cors: { origin: process.env.WEB_ORIGIN ?? 'http://localhost:5173' }, transports: ['websocket', 'polling'] })
export class MarketGateway {
  @WebSocketServer() private server?: Server;

  publishMarketUpdate(payload: unknown): void {
    this.server?.volatile.emit('market:update', payload);
  }
}
