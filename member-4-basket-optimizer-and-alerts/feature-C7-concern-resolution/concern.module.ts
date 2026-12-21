import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Product } from '../entities/catalog.entities.js';
import { Concern, ConcernMessage } from '../entities/engagement.entities.js';
import { User } from '../entities/user.entity.js';
import { MlModule } from '../ml/ml.module.js';
import { NotificationModule } from '../notification/notification.module.js';
import { ConcernController } from './concern.controller.js';
import { ConcernService } from './concern.service.js';

/** C7 – customer ↔ brand concern resolution. */
@Module({
  imports: [TypeOrmModule.forFeature([Concern, ConcernMessage, Product, User]), NotificationModule, MlModule],
  controllers: [ConcernController],
  providers: [ConcernService],
})
export class ConcernModule {}
