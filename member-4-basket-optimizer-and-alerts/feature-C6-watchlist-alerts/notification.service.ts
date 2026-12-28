import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { Notification } from '../entities/engagement.entities.js';
import { User } from '../entities/user.entity.js';
import { MailService } from './mail.service.js';

/** In-app notifications (C6 price alerts, C7 concern updates) with an optional email copy. */
@Injectable()
export class NotificationService {
  constructor(
    @InjectRepository(Notification) private readonly notifications: Repository<Notification>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly mail: MailService,
  ) {}

  async notify(userId: number, kind: Notification['kind'], title: string, body: string, manager?: EntityManager) {
    const repo = manager ? manager.getRepository(Notification) : this.notifications;
    const saved = await repo.save(repo.create({ userId, kind, title, body }));
    if (this.mail.enabled) {
      const user = await this.users.findOneBy({ id: userId });
      if (user && (await this.mail.send(user.email, `BrandTruth: ${title}`, body))) {
        saved.emailed = true;
        await repo.save(saved);
      }
    }
    return saved;
  }

  async list(userId: number) {
    const items = await this.notifications.find({ where: { userId }, order: { createdAt: 'DESC' }, take: 50 });
    return { unread: items.filter((n) => !n.read).length, items };
  }

  async markRead(userId: number, id: number) {
    const notification = await this.notifications.findOneBy({ id, userId });
    if (!notification) throw new NotFoundException('Notification not found.');
    notification.read = true;
    await this.notifications.save(notification);
    return { success: true };
  }

  async markAllRead(userId: number) {
    await this.notifications.update({ userId, read: false }, { read: true });
    return { success: true };
  }
}
