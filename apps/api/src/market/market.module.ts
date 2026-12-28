import { Module } from '@nestjs/common';
import { OfficeModule } from '../office/office.module';
import { MarketController } from './market.controller';
import { MarketDataService } from './market-data.service';
import { HistoricalCandlesService } from './historical-candles.service';
import { BinanceMarketDataProvider } from './binance-market.provider';
@Module({imports:[OfficeModule],controllers:[MarketController],providers:[MarketDataService,HistoricalCandlesService,BinanceMarketDataProvider],exports:[MarketDataService]})
export class MarketModule {}
