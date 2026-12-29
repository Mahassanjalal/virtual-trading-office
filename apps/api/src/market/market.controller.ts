import { BadRequestException, Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { PAPER_SYMBOL_ALLOWLIST } from '@vto/trading-domain';
import { HistoricalCandlesService } from './historical-candles.service';
import { ImportCandlesDto } from './historical-candles.dto';
import type { MarketSnapshot, MarketTick } from '@vto/contracts';
import { MarketDataService } from './market-data.service';
import { Roles } from '../auth/roles.decorator';

@Controller('market')
export class MarketController {
  constructor(private readonly market: MarketDataService, private readonly candles: HistoricalCandlesService) {}
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Post('candles') importCandles(@Body() input: ImportCandlesDto) { return this.candles.import(input); }
  @Roles('OWNER','ADMIN','OPERATOR','RESEARCHER')
  @Get('candles/provider')
  async ingestProviderCandles(@Query('symbol') symbol: string, @Query('timeframe') timeframe: string, @Query('limit') limit?: string) {
    if (!(PAPER_SYMBOL_ALLOWLIST as readonly string[]).includes(symbol)) throw new BadRequestException('Unsupported market symbol.');
    const parsed = Number(limit ?? 500);
    const safeLimit = Number.isFinite(parsed) ? Math.max(1, Math.min(1000, Math.trunc(parsed))) : 500;
    return this.candles.ingestFromProvider(symbol, timeframe, safeLimit);
  }
  @Get('candles') getCandles(@Query('symbol') symbol: string, @Query('timeframe') timeframe: string, @Query('limit') limit?: string) { return this.candles.get(symbol, timeframe, Number(limit ?? 20000)); }
  @Get() snapshot(): MarketSnapshot { return this.market.getSnapshot(); }
  @Get(':symbol/history') history(@Param('symbol') symbol: string, @Query('limit') limit?: string): MarketTick[] {
    const parsed = Number(limit ?? 100);
    const safeLimit = Number.isFinite(parsed) ? Math.trunc(parsed) : 100;
    return this.market.getHistory(symbol.replace('-', '/'), safeLimit);
  }
}
