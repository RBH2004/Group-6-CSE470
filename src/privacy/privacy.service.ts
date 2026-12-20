import { ForbiddenException, Injectable, NotFoundException, Optional, UnauthorizedException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { DataSource, In } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { stripPii } from '../common/engagement-rules.js';
import { businessRules } from '../common/rules.config.js';
import { Evidence, PriceSubmission, TrustScoreEvent, VerificationVote } from '../entities/community.entities.js';
import { Basket, Concern, ConcernMessage, Notification, Review, ReviewReport, WatchlistAlert } from '../entities/engagement.entities.js';
import { Appeal, DataRequest, ModerationAction } from '../entities/governance.entities.js';
import { User, UserRole } from '../entities/user.entity.js';

/**
 * P7 – privacy & anonymization.
 *  - export(): every record the platform holds about the signed-in user, as one JSON file.
 *  - deleteAccount(): anonymizes the account. Price submissions, votes and price observations
 *    stay (the price history must not change), but they now point at "Deleted user #id".
 *    Personal-only data (alerts, baskets, notifications) is removed; free text is scrubbed of
 *    emails and phone numbers.
 *  - Brand dashboards only show aggregates of >= minAggregateCustomers (see privacy-rules.ts).
 */
@Injectable()
export class PrivacyService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() private readonly audit?: AuditService,
  ) {}

  rules() {
    return {
      minAggregateCustomers: businessRules.minAggregateCustomers,
      exportFormatVersion: businessRules.exportFormatVersion,
      deletion: {
        removed: ['watchlist alerts', 'baskets', 'notifications'],
        anonymized: ['name and email', 'review and concern text (emails and phone numbers removed)'],
        kept: ['price submissions and their verified prices', 'verification votes', 'audit trail entries'],
      },
      piiStripping: 'Emails and phone numbers are replaced with [email removed] / [phone removed] before brands see customer text.',
    };
  }

  async export(userId: number) {
    const m = this.dataSource.manager;
    const user = await m.findOneBy(User, { id: userId });
    if (!user || user.deletedAt) throw new NotFoundException('Account not found.');
    const submissions = await m.find(PriceSubmission, { where: { userId }, relations: { listing: { store: true, variant: { product: true } } }, order: { createdAt: 'DESC' } });
    const evidence = submissions.length ? await m.find(Evidence, { where: { submissionId: In(submissions.map((s) => s.id)) } }) : [];
    const concerns = await m.find(Concern, { where: { userId }, relations: { messages: true, product: true } });
    const baskets = await m.find(Basket, { where: { userId }, relations: { items: { variant: { product: true } } } });
    const actions = await m.find(ModerationAction, { where: { subjectUserId: userId }, order: { createdAt: 'DESC' } });

    const data = {
      formatVersion: businessRules.exportFormatVersion,
      exportedAt: new Date().toISOString(),
      account: { id: user.id, name: user.name, email: user.email, role: user.role, trustScore: user.trustScore, brandId: user.brandId, createdAt: user.createdAt },
      priceSubmissions: submissions.map((s) => ({
        id: s.id,
        product: s.listing?.variant?.product?.name,
        variant: s.listing?.variant?.label,
        store: s.listing?.store?.name,
        price: s.price,
        status: s.status,
        createdAt: s.createdAt,
        evidence: evidence.filter((e) => e.submissionId === s.id).map((e) => ({ kind: e.kind, originalName: e.originalName, mimeType: e.mimeType, sizeBytes: e.sizeBytes })),
      })),
      verificationVotes: await m.find(VerificationVote, { where: { voterId: userId } }),
      trustScoreEvents: await m.find(TrustScoreEvent, { where: { userId }, order: { createdAt: 'DESC' } }),
      watchlistAlerts: await m.find(WatchlistAlert, { where: { userId } }),
      notifications: await m.find(Notification, { where: { userId }, order: { createdAt: 'DESC' } }),
      reviews: await m.find(Review, { where: { userId } }),
      reviewReportsFiled: await m.find(ReviewReport, { where: { reporterId: userId } }),
      concerns: concerns.map((c) => ({ id: c.id, product: c.product?.name, type: c.type, message: c.message, status: c.status, createdAt: c.createdAt, messages: c.messages.map((msg) => ({ from: msg.authorLabel, body: msg.body, createdAt: msg.createdAt })) })),
      baskets: baskets.map((b) => ({ id: b.id, name: b.name, items: b.items.map((i) => ({ product: i.variant?.product?.name, variant: i.variant?.label, quantity: i.quantity })) })),
      moderationDecisionsAboutYou: actions.map((a) => ({ id: a.id, caseKind: a.caseKind, decision: a.decision, reason: a.reason, trustDelta: a.trustDelta, createdAt: a.createdAt })),
      appeals: await m.find(Appeal, { where: { appellantId: userId } }),
      dataRequests: await m.find(DataRequest, { where: { userId }, order: { createdAt: 'DESC' } }),
    };

    const counts = Object.fromEntries(Object.entries(data).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, (v as unknown[]).length]));
    await m.save(m.create(DataRequest, { userId, type: 'export', status: 'completed', details: counts }));
    await this.audit?.record({ action: 'privacy.exported', entityType: 'user', entityId: userId, actor: { id: userId, role: user.role }, summary: 'User downloaded a copy of their data', details: counts });
    return data;
  }

  requests(userId: number) {
    return this.dataSource.manager.find(DataRequest, { where: { userId }, order: { createdAt: 'DESC' } });
  }

  async deleteAccount(userId: number, password: string) {
    return this.dataSource.transaction(async (m) => {
      const user = await m.getRepository(User).createQueryBuilder('user').addSelect('user.passwordHash').where('user.id = :id', { id: userId }).getOne();
      if (!user || user.deletedAt) throw new NotFoundException('Account not found.');
      if (!(await bcrypt.compare(password, user.passwordHash))) throw new UnauthorizedException('Password is incorrect.');
      if (user.role === UserRole.Admin) throw new ForbiddenException('Admin accounts cannot be deleted from here. Ask another admin to change your role first.');

      const alerts = await m.delete(WatchlistAlert, { userId });
      const baskets = await m.find(Basket, { where: { userId } });
      if (baskets.length) await m.remove(baskets);
      const notifications = await m.delete(Notification, { userId });

      let scrubbed = 0;
      for (const review of await m.find(Review, { where: { userId } })) {
        const clean = stripPii(review.comment);
        if (clean !== review.comment) scrubbed += 1;
        await m.update(Review, review.id, { comment: clean });
      }
      for (const concern of await m.find(Concern, { where: { userId } })) {
        await m.update(Concern, concern.id, { message: stripPii(concern.message) });
      }
      for (const msg of await m.find(ConcernMessage, { where: { authorId: userId } })) {
        await m.update(ConcernMessage, msg.id, { body: stripPii(msg.body) });
      }

      const kept = {
        priceSubmissions: await m.count(PriceSubmission, { where: { userId } }),
        verificationVotes: await m.count(VerificationVote, { where: { voterId: userId } }),
      };
      await m.update(User, userId, {
        name: `Deleted user #${userId}`,
        email: `deleted-${userId}@anon.invalid`,
        passwordHash: await bcrypt.hash(randomBytes(24).toString('hex'), 10),
        role: UserRole.Customer,
        brandId: null,
        deletedAt: new Date(),
      });

      const details = { removed: { watchlistAlerts: alerts.affected ?? 0, baskets: baskets.length, notifications: notifications.affected ?? 0 }, scrubbedReviews: scrubbed, kept };
      await m.save(m.create(DataRequest, { userId, type: 'delete', status: 'completed', details }));
      await this.audit?.record({ action: 'privacy.account_deleted', entityType: 'user', entityId: userId, actor: { id: userId, role: user.role }, summary: `Account #${userId} deleted and anonymized; price data kept`, details }, m);
      return { deleted: true, ...details };
    });
  }
}
