import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrandAccessModule } from '../brand-access/brand-access.module.js';
import { PriceNormalizationService } from '../common/price-normalization.service.js';
import { Product } from '../entities/catalog.entities.js';
import { CompetitorTrack } from '../entities/intelligence.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import { BenchmarkController } from './benchmark.controller.js';
import { BenchmarkService } from './benchmark.service.js';

/** B3 – competitor price benchmarking. */
@Module({
  imports: [BrandAccessModule, TypeOrmModule.forFeature([CompetitorTrack, Product, PriceObservation])],
  controllers: [BenchmarkController],
  providers: [BenchmarkService, PriceNormalizationService],
})
export class BenchmarkModule {}
