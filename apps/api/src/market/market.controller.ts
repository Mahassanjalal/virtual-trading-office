import { Controller, Get, Param, Query } from '@nestjs/common';
import type { MarketSnapshot, MarketTick } from '@vto/contracts';
import { MarketDataService } from './market-data.service';

@Controller('market')
export class MarketController {
  constructor(private readonly market: MarketDataService) {}
  @Get() snapshot(): MarketSnapshot { return this.market.getSnapshot(); }
  @Get(':symbol/history') history(@Param('symbol') symbol: string, @Query('limit') limit?: string): MarketTick[] {
    return this.market.getHistory(symbol.replace('-', '/'), Number(limit ?? 100));
  }
}
