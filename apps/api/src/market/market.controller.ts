import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { HistoricalCandlesService } from './historical-candles.service';
import { ImportCandlesDto } from './historical-candles.dto';
import type { MarketSnapshot, MarketTick } from '@vto/contracts';
import { MarketDataService } from './market-data.service';

@Controller('market')
export class MarketController {
  constructor(private readonly market: MarketDataService, private readonly candles: HistoricalCandlesService) {}
  @Post('candles') importCandles(@Body() input: ImportCandlesDto) { return this.candles.import(input); }
  @Get('candles') getCandles(@Query('symbol') symbol: string, @Query('timeframe') timeframe: string, @Query('limit') limit?: string) { return this.candles.get(symbol, timeframe, Number(limit ?? 20000)); }
  @Get() snapshot(): MarketSnapshot { return this.market.getSnapshot(); }
  @Get(':symbol/history') history(@Param('symbol') symbol: string, @Query('limit') limit?: string): MarketTick[] {
    const parsed = Number(limit ?? 100);
    const safeLimit = Number.isFinite(parsed) ? Math.trunc(parsed) : 100;
    return this.market.getHistory(symbol.replace('-', '/'), safeLimit);
  }
}
