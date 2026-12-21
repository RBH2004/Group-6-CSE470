import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrandAccessModule } from '../brand-access/brand-access.module.js';
import { ComplianceModule } from '../compliance/compliance.module.js';
import { Category, Channel, Listing, Product, ProductVariant, Store, Unit } from '../entities/catalog.entities.js';
import { OfficialPrice, PriceFeedUpload } from '../entities/intelligence.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import { BrandCatalogController } from './brand-catalog.controller.js';
import { BrandCatalogService } from './brand-catalog.service.js';

/** B2 – brand catalog (SKU, GTIN, MSRP) and the official price feed (CSV). */
@Module({
  imports: [
    BrandAccessModule,
    ComplianceModule,
    TypeOrmModule.forFeature([Product, ProductVariant, Category, Unit, Channel, Store, Listing, PriceObservation, PriceFeedUpload, OfficialPrice]),
  ],
  controllers: [BrandCatalogController],
  providers: [BrandCatalogService],
})
export class BrandCatalogModule {}
