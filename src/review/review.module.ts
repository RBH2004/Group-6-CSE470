import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Product } from '../entities/catalog.entities.js';
import { Review, ReviewReport } from '../entities/engagement.entities.js';
import { User } from '../entities/user.entity.js';
import { ReviewController } from './review.controller.js';
import { ReviewService } from './review.service.js';
import { MlModule } from '../ml/ml.module.js';

/** C8 – ratings, reviews, review reports and ML sentiment. */
@Module({
  imports: [MlModule, TypeOrmModule.forFeature([Review, ReviewReport, Product, User])],
  controllers: [ReviewController],
  providers: [ReviewService],
})
export class ReviewModule {}
