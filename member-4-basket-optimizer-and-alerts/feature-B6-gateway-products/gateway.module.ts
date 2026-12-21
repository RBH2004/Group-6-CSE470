import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrandAccessModule } from '../brand-access/brand-access.module.js';
import { Product, ProductVariant } from '../entities/catalog.entities.js';
import { OrderRecord, OrderUpload } from '../entities/intelligence.entities.js';
import { GatewayController } from './gateway.controller.js';
import { GatewayService } from './gateway.service.js';

/** B6 – gateway product identification. */
@Module({
  imports: [BrandAccessModule, TypeOrmModule.forFeature([OrderUpload, OrderRecord, ProductVariant, Product])],
  controllers: [GatewayController],
  providers: [GatewayService],
  exports: [GatewayService],
})
export class GatewayModule {}
