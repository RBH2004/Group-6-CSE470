import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Notification } from '../entities/engagement.entities.js';
import { User } from '../entities/user.entity.js';
import { MailService } from './mail.service.js';
import { NotificationController } from './notification.controller.js';
import { NotificationService } from './notification.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Notification, User])],
  controllers: [NotificationController],
  providers: [NotificationService, MailService],
  exports: [NotificationService],
})
export class NotificationModule {}
