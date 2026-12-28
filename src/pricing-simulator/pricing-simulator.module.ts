import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrandAccessModule } from '../brand-access/brand-access.module.js';
import { Product } from '../entities/catalog.entities.js';
import { DemandEvent, OrderRecord } from '../entities/intelligence.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import { PricingSimulatorController } from './pricing-simulator.controller.js';
import { PricingSimulatorService } from './pricing-simulator.service.js';

/** B9 – what-if pricing simulator (log-log elasticity). */
@Module({
  imports: [BrandAccessModule, TypeOrmModule.forFeature([Product, PriceObservation, DemandEvent, OrderRecord])],
  controllers: [PricingSimulatorController],
  providers: [PricingSimulatorService],
})
export class PricingSimulatorModule {}
