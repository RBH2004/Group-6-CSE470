import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BasketOptimizerService } from '../common/basket.service.js';
import { Listing, ProductVariant } from '../entities/catalog.entities.js';
import { Basket, BasketItem } from '../entities/engagement.entities.js';
import { BasketController } from './basket.controller.js';
import { BasketService } from './basket.service.js';

/** C9 – smart basket optimizer with saved baskets. */
@Module({
  imports: [TypeOrmModule.forFeature([Basket, BasketItem, ProductVariant, Listing])],
  controllers: [BasketController],
  providers: [BasketService, BasketOptimizerService],
})
export class BasketModule {}
