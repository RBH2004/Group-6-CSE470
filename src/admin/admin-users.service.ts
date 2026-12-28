import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import type { SessionUser } from '../auth/session-user.js';
import { levelFor } from '../common/trust-levels.js';
import { User, UserRole } from '../entities/user.entity.js';

/**
 * P9 – admin user list and the customer <-> moderator role switch.
 * Brand roles come from B1 (applications and invites) and admin is never granted from the UI.
 */
@Injectable()
export class AdminUsersService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() private readonly audit?: AuditService,
  ) {}

  async list(q?: string, role?: string) {
    const qb = this.dataSource.getRepository(User).createQueryBuilder('u').orderBy('u.id', 'ASC').take(200);
    if (q?.trim()) qb.andWhere('(LOWER(u.name) LIKE :q OR LOWER(u.email) LIKE :q)', { q: `%${q.trim().toLowerCase()}%` });
    if (role) qb.andWhere('u.role = :role', { role });
    const users = await qb.getMany();
    return users.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, trustScore: u.trustScore, level: levelFor(u.trustScore).level, brandId: u.brandId, deleted: Boolean(u.deletedAt), createdAt: u.createdAt }));
  }

  async changeRole(actor: SessionUser, userId: number, role: 'customer' | 'moderator', reason: string) {
    if (actor.id === userId) throw new ForbiddenException('You cannot change your own role.');
    return this.dataSource.transaction(async (m) => {
      const user = await m.findOneBy(User, { id: userId });
      if (!user || user.deletedAt) throw new NotFoundException('User not found.');
      if (user.role !== UserRole.Customer && user.role !== UserRole.Moderator) {
        throw new BadRequestException('Only customers and moderators can be switched here. Brand roles come from brand verification (B1).');
      }
      if (user.role === role) return { id: user.id, role: user.role };
      await m.update(User, userId, { role: role as UserRole });
      await this.audit?.record({ action: 'user.role_changed', entityType: 'user', entityId: userId, actor, summary: `Changed ${user.name} from ${user.role} to ${role}: ${reason}`, details: { from: user.role, to: role, reason } }, m);
      return { id: user.id, role };
    });
  }
}
