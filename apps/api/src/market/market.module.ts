import { Module } from '@nestjs/common';
import { OfficeModule } from '../office/office.module';
import { MarketController } from './market.controller';
import { MarketDataService } from './market-data.service';
import { HistoricalCandlesService } from './historical-candles.service';
import { BinanceMarketDataProvider } from './binance-market.provider';
import { MarketGateway } from './market.gateway';
@Module({imports:[OfficeModule],controllers:[MarketController],providers:[MarketDataService,HistoricalCandlesService,BinanceMarketDataProvider,MarketGateway],exports:[MarketDataService]})
export class MarketModule {}
