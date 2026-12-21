import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import { PriceNormalizationService } from '../common/price-normalization.service.js';
import { Brand, Category, Channel, Product, Region } from '../entities/catalog.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import { CatalogController } from './catalog.controller.js';
import { CatalogService } from './catalog.service.js';
import { ChannelGapService } from './channel-gap.service.js';
import { PriceAnalyticsService } from './price-analytics.service.js';

/** C1 (search & comparison) and C2 (price history & buy timing). */
@Module({
  imports: [AnalyticsModule, TypeOrmModule.forFeature([Product, PriceObservation, Category, Brand, Channel, Region])],
  controllers: [CatalogController],
  providers: [CatalogService, PriceAnalyticsService, PriceNormalizationService, ChannelGapService],
  exports: [CatalogService, PriceAnalyticsService, ChannelGapService],
})
export class CatalogModule {}
