import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrandAccessModule } from '../brand-access/brand-access.module.js';
import { Category, Region } from '../entities/catalog.entities.js';
import { DemandEvent } from '../entities/intelligence.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import { MarketTrendController } from './market-trends.controller.js';
import { MarketTrendService } from './market-trends.service.js';

/** B5 – market trend & demand dashboard. */
@Module({
  imports: [BrandAccessModule, TypeOrmModule.forFeature([DemandEvent, PriceObservation, Category, Region])],
  controllers: [MarketTrendController],
  providers: [MarketTrendService],
})
export class MarketTrendModule {}
