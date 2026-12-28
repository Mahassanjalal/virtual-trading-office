import { Module } from '@nestjs/common';
import { OfficeController } from './office.controller';
import { OfficeService } from './office.service';
import { EventsRepository } from './events.repository';
@Module({ controllers: [OfficeController], providers: [OfficeService, EventsRepository], exports: [OfficeService] })
export class OfficeModule {}
