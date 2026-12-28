import { Module } from '@nestjs/common';
import { DiscountModule } from '../discount/discount.module.js';
import { ApiController } from './api.controller.js';
import { ApiService } from './api.service.js';

/** Health check + Python service bridge. */
@Module({
  imports: [DiscountModule],
  controllers: [ApiController],
  providers: [ApiService],
})
export class ApiModule {}
