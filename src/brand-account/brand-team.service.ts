import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'node:crypto';
import { In, IsNull, Repository } from 'typeorm';
import type { SessionUser } from '../auth/session-user.js';
import type { BrandContext } from '../brand-access/brand-context.js';
import { PlanService } from '../brand-access/plan.service.js';
import { inviteExpiresAt, inviteState } from '../common/brand-rules.js';
import { BrandApplication, BrandInvite } from '../entities/brand.entities.js';
import { Brand } from '../entities/catalog.entities.js';
import { User, UserRole } from '../entities/user.entity.js';
import { NotificationService } from '../notification/notification.service.js';

/**
 * B1 – the team workspace. The Brand Admin invites analysts by email; an invite link
 * works for 72 hours and only for the invited email. Analysts are read-only everywhere.
 */
@Injectable()
export class BrandTeamService {
  constructor(
    @InjectRepository(BrandInvite) private readonly invites: Repository<BrandInvite>,
    @InjectRepository(BrandApplication) private readonly applications: Repository<BrandApplication>,
    @InjectRepository(Brand) private readonly brands: Repository<Brand>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly plans: PlanService,
    private readonly notifications: NotificationService,
  ) {}

  async workspace(ctx: BrandContext) {
    const brand = await this.brands.findOneByOrFail({ id: ctx.brandId });
    const [members, invites, subscription, application] = await Promise.all([
      this.users.find({ where: { brandId: ctx.brandId, role: In([UserRole.BrandAdmin, UserRole.BrandAnalyst]) }, order: { role: 'ASC', name: 'ASC' } }),
      this.invites.find({ where: { brandId: ctx.brandId }, order: { createdAt: 'DESC' }, take: 20 }),
      this.plans.subscriptionOf(ctx.brandId),
      this.applications.findOne({ where: { brandId: ctx.brandId }, order: { reviewedAt: 'DESC' } }),
    ]);
    const now = new Date();
    return {
      brand: { id: brand.id, name: brand.name, officialDomain: brand.officialDomain, verifiedAt: brand.verifiedAt },
      me: { id: ctx.userId, role: ctx.role, isAdmin: ctx.isAdmin },
      plan: { code: subscription.plan.code, name: subscription.plan.name },
      application: application ? { id: application.id, status: application.status, tradeLicenceNumber: application.tradeLicenceNumber, reviewedAt: application.reviewedAt } : null,
      members: members.map((m) => ({ id: m.id, name: m.name, email: m.email, role: m.role, joinedAt: m.createdAt })),
      invites: invites.map((i) => ({ id: i.id, email: i.email, state: inviteState(i, now), expiresAt: i.expiresAt, createdAt: i.createdAt, link: ctx.isAdmin && inviteState(i, now) === 'Pending' ? this.link(i.token) : undefined })),
    };
  }

  async invite(ctx: BrandContext, rawEmail: string) {
    const email = rawEmail.trim().toLowerCase();
    const existingUser = await this.users.findOneBy({ email });
    if (existingUser?.brandId === ctx.brandId) throw new ConflictException('This person is already on your team.');
    if (existingUser?.brandId) throw new ConflictException('This person already belongs to another brand team.');
    const open = await this.invites.find({ where: { brandId: ctx.brandId, email, acceptedAt: IsNull(), revokedAt: IsNull() } });
    if (open.some((i) => inviteState(i) === 'Pending')) throw new ConflictException('There is already a pending invite for this email.');

    const now = new Date();
    const invite = await this.invites.save(
      this.invites.create({ brandId: ctx.brandId, email, token: randomBytes(24).toString('hex'), invitedById: ctx.userId, expiresAt: inviteExpiresAt(now) }),
    );
    if (existingUser) {
      await this.notifications.notify(existingUser.id, 'brand', `${ctx.brandName} invited you as an analyst`, `Open "Brand account" in BrandTruth to accept. The invite expires on ${invite.expiresAt.toUTCString()}.`);
    }
    return { success: true, message: `Invite created for ${email}. It expires in 72 hours.`, link: this.link(invite.token), expiresAt: invite.expiresAt };
  }

  async revoke(ctx: BrandContext, inviteId: number) {
    const invite = await this.invites.findOneBy({ id: inviteId, brandId: ctx.brandId });
    if (!invite) throw new NotFoundException('Invite not found.');
    if (inviteState(invite) !== 'Pending') throw new BadRequestException(`This invite is already ${inviteState(invite).toLowerCase()}.`);
    invite.revokedAt = new Date();
    await this.invites.save(invite);
    return { success: true };
  }

  async removeMember(ctx: BrandContext, userId: number) {
    const member = await this.users.findOneBy({ id: userId, brandId: ctx.brandId });
    if (!member) throw new NotFoundException('Team member not found.');
    if (member.role !== UserRole.BrandAnalyst) throw new ForbiddenException('Only analysts can be removed here. A Brand Admin cannot remove themselves.');
    await this.users.update(member.id, { role: UserRole.Customer, brandId: null });
    await this.notifications.notify(member.id, 'brand', `You were removed from ${ctx.brandName}`, 'Your account is a customer account again.');
    return { success: true };
  }

  /** Pending invites addressed to the logged-in user's email. */
  async myInvites(user: SessionUser) {
    const rows = await this.invites.find({ where: { email: user.email.toLowerCase(), acceptedAt: IsNull(), revokedAt: IsNull() }, relations: { brand: true }, order: { createdAt: 'DESC' } });
    return rows.filter((i) => inviteState(i) === 'Pending').map((i) => ({ token: i.token, brand: i.brand.name, expiresAt: i.expiresAt }));
  }

  async accept(user: SessionUser, token: string) {
    const invite = await this.invites.findOne({ where: { token }, relations: { brand: true } });
    if (!invite) throw new NotFoundException('Invite not found.');
    const state = inviteState(invite);
    if (state !== 'Pending') throw new BadRequestException(`This invite is ${state.toLowerCase()}.${state === 'Expired' ? ' Invites expire after 72 hours; ask for a new one.' : ''}`);
    if (invite.email !== user.email.toLowerCase()) throw new ForbiddenException('This invite was sent to a different email address.');
    const fresh = await this.users.findOneByOrFail({ id: user.id });
    if (fresh.brandId) throw new ConflictException('You already belong to a brand team.');
    if (fresh.role !== UserRole.Customer) throw new ForbiddenException('Staff accounts cannot join a brand team.');

    await this.users.update(user.id, { role: UserRole.BrandAnalyst, brandId: invite.brandId });
    invite.acceptedAt = new Date();
    invite.acceptedById = user.id;
    await this.invites.save(invite);
    return { success: true, message: `You joined ${invite.brand.name} as a Brand Analyst.` };
  }

  private link(token: string) {
    return `/app/#/brand-account?invite=${token}`;
  }
}
