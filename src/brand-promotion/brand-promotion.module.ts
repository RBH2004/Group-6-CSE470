import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrandAccessModule } from '../brand-access/brand-access.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { DiscountCheckService } from '../common/discount-check.service.js';
import { Listing } from '../entities/catalog.entities.js';
import { Concern, Review } from '../entities/engagement.entities.js';
import { DemandEvent } from '../entities/intelligence.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import { Promotion } from '../entities/promotion.entity.js';
import { BrandPromotionController } from './brand-promotion.controller.js';
import { BrandPromotionService } from './brand-promotion.service.js';

/** B7 – promotion performance & honesty pre-check (reuses the C3 rule). */
@Module({
  imports: [BrandAccessModule, CatalogModule, TypeOrmModule.forFeature([Promotion, Listing, PriceObservation, DemandEvent, Review, Concern])],
  controllers: [BrandPromotionController],
  providers: [BrandPromotionService, DiscountCheckService],
})
export class BrandPromotionModule {}
