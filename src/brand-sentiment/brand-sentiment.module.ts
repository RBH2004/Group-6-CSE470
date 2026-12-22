import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrandAccessModule } from '../brand-access/brand-access.module.js';
import { Concern, Review } from '../entities/engagement.entities.js';
import { MlModule } from '../ml/ml.module.js';
import { BrandSentimentController } from './brand-sentiment.controller.js';
import { BrandSentimentService } from './brand-sentiment.service.js';

/** B8 – customer sentiment & perception insights (labels from the Python ML service). */
@Module({
  imports: [BrandAccessModule, MlModule, TypeOrmModule.forFeature([Review, Concern])],
  controllers: [BrandSentimentController],
  providers: [BrandSentimentService],
})
export class BrandSentimentModule {}
