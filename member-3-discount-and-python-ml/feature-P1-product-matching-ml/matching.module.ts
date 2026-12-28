import { Module } from '@nestjs/common';
import { PriceNormalizationService } from '../common/price-normalization.service.js';
import { MatchingController } from './matching.controller.js';
import { MatchingService } from './matching.service.js';

/** P1 – cross-catalog product matching. */
@Module({
  controllers: [MatchingController],
  providers: [MatchingService, PriceNormalizationService],
  exports: [MatchingService],
})
export class MatchingModule {}
