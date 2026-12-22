import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CatalogModule } from '../catalog/catalog.module.js';
import { DiscountCheckService } from '../common/discount-check.service.js';
import { Listing } from '../entities/catalog.entities.js';
import { Promotion } from '../entities/promotion.entity.js';
import { User } from '../entities/user.entity.js';
import { DiscountController } from './discount.controller.js';
import { DiscountService } from './discount.service.js';
import { PromotionService } from './promotion.service.js';

/** C3 – fake discount checker and listed promotions. */
@Module({
  imports: [CatalogModule, TypeOrmModule.forFeature([Promotion, Listing, User])],
  controllers: [DiscountController],
  providers: [DiscountService, PromotionService, DiscountCheckService],
  exports: [DiscountService],
})
export class DiscountModule {}
