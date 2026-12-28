import { Module } from '@nestjs/common';
import { OfficeModule } from '../office/office.module';
import { MarketController } from './market.controller';
import { MarketDataService } from './market-data.service';

@Module({ imports: [OfficeModule], controllers: [MarketController], providers: [MarketDataService], exports: [MarketDataService] })
export class MarketModule {}
