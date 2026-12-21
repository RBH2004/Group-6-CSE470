import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DemandEvent } from '../entities/intelligence.entities.js';
import { DemandEventService } from './demand-event.service.js';

/** Demand-signal logging used by catalog (C1/C2) and watchlist (C6), read by B5, B7 and B9. */
@Module({
  imports: [TypeOrmModule.forFeature([DemandEvent])],
  providers: [DemandEventService],
  exports: [DemandEventService],
})
export class AnalyticsModule {}
