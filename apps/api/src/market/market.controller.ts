import { Controller, Get, Param, Query } from '@nestjs/common';
import type { MarketSnapshot, MarketTick } from '@vto/contracts';
import { MarketDataService } from './market-data.service';

@Controller('market')
export class MarketController {
  constructor(private readonly market: MarketDataService) {}
  @Get() snapshot(): MarketSnapshot { return this.market.getSnapshot(); }
  @Get(':symbol/history') history(@Param('symbol') symbol: string, @Query('limit') limit?: string): MarketTick[] {
    const parsed = Number(limit ?? 100);\n    const safeLimit = Number.isFinite(parsed) ? Math.trunc(parsed) : 100;\n    return this.market.getHistory(symbol.replace('-', '/'), safeLimit);
  }
}
