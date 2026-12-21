import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { businessRules } from '../common/rules.config.js';
import { levelFor } from '../common/trust-levels.js';
import { Brand, Listing } from '../entities/catalog.entities.js';
import { Evidence, ModerationFlag, PriceSubmission, VerificationVote } from '../entities/community.entities.js';
import { MatchCandidate, ModerationAction } from '../entities/governance.entities.js';
import { OfficialPrice, PriceFeedUpload } from '../entities/intelligence.entities.js';
import { ObservationSource, PriceObservation } from '../entities/price-observation.entity.js';
import { ReputationService } from '../reputation/reputation.service.js';

const SOURCE_LABELS: Record<ObservationSource, string> = {
  [ObservationSource.Seed]: 'Seed dataset (demo price history)',
  [ObservationSource.Community]: 'Customer submission verified by community votes',
  [ObservationSource.Moderator]: 'Customer submission approved by a moderator',
  [ObservationSource.Brand]: "Brand-declared (verified brand's official price feed)",
  [ObservationSource.Import]: 'Store listing import (not verified yet)',
};

/**
 * P8 – "Why verified?": the full path behind any price.
 * Source -> who submitted it (trust level, never the name) -> evidence -> each vote and its
 * weight -> moderator decision and reason -> the audit trail entries for that submission.
 */
@Injectable()
export class ProvenanceService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly reputation: ReputationService,
  ) {}

  /** The newest verified observation of a listing (or the newest one if none is verified). */
  async forListing(listingId: number) {
    const repo = this.dataSource.getRepository(PriceObservation);
    const observation =
      (await repo.findOne({ where: { listingId, verified: true }, order: { observedAt: 'DESC', id: 'DESC' } })) ??
      (await repo.findOne({ where: { listingId }, order: { observedAt: 'DESC', id: 'DESC' } }));
    if (!observation) throw new NotFoundException('This listing has no recorded price yet.');
    return this.forObservation(observation.id);
  }

  async forObservation(observationId: number) {
    const observation = await this.dataSource.getRepository(PriceObservation).findOne({
      where: { id: observationId },
      relations: { listing: { store: { channel: true, region: true }, variant: { product: { brand: true } } } },
    });
    if (!observation) throw new NotFoundException('Price not found.');
    const listing = observation.listing;
    const steps: Array<{ at: Date | null; title: string; detail: string }> = [];
    const result: Record<string, unknown> = {
      observation: { id: observation.id, price: observation.price, observedAt: observation.observedAt, verified: observation.verified, source: observation.source, sourceLabel: observation.submissionId || ![ObservationSource.Community, ObservationSource.Moderator].includes(observation.source) ? SOURCE_LABELS[observation.source] : 'Community-verified price loaded by the demo seed (no submission record)' },
      listing: { id: listing.id, product: listing.variant.product.name, variant: listing.variant.label, store: listing.store.name, channel: listing.store.channel.name, region: listing.store.region.name, storeActive: listing.store.active },
      sourceReliability: await this.reputation.sourceScoreFor(listing.storeId),
      rules: { verificationThreshold: businessRules.verificationThreshold, disputesForModeration: businessRules.disputesForModeration },
    };

    if (observation.submissionId) {
      const submission = await this.dataSource.getRepository(PriceSubmission).findOne({ where: { id: observation.submissionId }, relations: { user: true } });
      if (submission) {
        const evidence = await this.dataSource.getRepository(Evidence).findBy({ submissionId: submission.id });
        const votes = await this.dataSource.getRepository(VerificationVote).find({ where: { submissionId: submission.id }, relations: { voter: true }, order: { createdAt: 'ASC' } });
        const flags = await this.dataSource.getRepository(ModerationFlag).find({ where: { submissionId: submission.id }, order: { id: 'ASC' } });
        const actions = flags.length ? await this.dataSource.getRepository(ModerationAction).find({ where: flags.map((f) => ({ caseId: f.id, caseKind: f.kind })), order: { id: 'ASC' } }) : [];
        result.submission = {
          id: submission.id,
          submittedAt: submission.createdAt,
          observedAt: submission.observedAt,
          status: submission.status,
          // Privacy: the path shows the submitter's trust level, not who they are.
          submitterLevel: submission.user ? levelFor(submission.user.trustScore).level : null,
          referenceMedian: submission.referenceMedian,
          evidence: evidence.map((e) => ({ kind: e.kind, mimeType: e.mimeType })),
          confirmScore: submission.confirmScore,
          disputeCount: submission.disputeCount,
        };
        result.votes = votes.map((v) => ({ at: v.createdAt, decision: v.decision, weight: v.weight, voterLevel: levelFor(v.voter.trustScore).level }));
        result.moderation = flags.map((f) => ({
          kind: f.kind,
          reason: f.reason,
          resolution: f.resolution,
          resolvedAt: f.resolvedAt,
          moderatorReason: actions.find((a) => a.caseId === f.id)?.reason ?? f.resolutionNote,
        }));
        steps.push({ at: submission.createdAt, title: 'Submitted with evidence', detail: `A ${result.submission ? (result.submission as any).submitterLevel : ''}-level contributor reported ৳${submission.price} with ${evidence.length} proof file(s).` });
        for (const f of flags) steps.push({ at: f.createdAt, title: 'Sent to moderators', detail: f.reason });
        if (votes.length) {
          steps.push({
            at: votes.at(-1)!.createdAt,
            title: 'Community votes',
            detail: `${votes.filter((v) => v.decision === 'confirm').length} confirm (weighted score ${submission.confirmScore} of ${businessRules.verificationThreshold} needed), ${submission.disputeCount} dispute.`,
          });
        }
        for (const f of flags.filter((x) => x.resolvedAt)) steps.push({ at: f.resolvedAt, title: `Moderator ${f.resolution}`, detail: actions.find((a) => a.caseId === f.id)?.reason ?? f.resolutionNote ?? '' });
        steps.push({ at: submission.decidedAt, title: `Status: ${submission.status}`, detail: observation.source === ObservationSource.Community ? 'Weighted confirmations reached the threshold with no open dispute.' : 'Decided by a moderator.' });
        result.audit = (await this.audit.forEntity('submission', submission.id)).map((a) => ({ at: a.createdAt, action: a.action, summary: a.summary, hash: a.hash.slice(0, 12) }));
      }
    } else if (observation.source === ObservationSource.Brand) {
      const official = await this.dataSource.getRepository(OfficialPrice).findOneBy({ listingId: listing.id });
      const upload = official ? await this.dataSource.getRepository(PriceFeedUpload).findOneBy({ id: official.uploadId }) : null;
      const brand = await this.dataSource.getRepository(Brand).findOneBy({ id: listing.variant.product.brandId });
      result.brandFeed = { brand: brand?.name, brandVerified: brand?.verified ?? false, brandVerifiedAt: brand?.verifiedAt ?? null, uploadId: upload?.id ?? null, fileName: upload?.fileName ?? null, uploadedAt: upload?.createdAt ?? null };
      if (brand?.verifiedAt) steps.push({ at: brand.verifiedAt, title: 'Brand verified', detail: `${brand.name} was verified by a BrandTruth admin (B1).` });
      steps.push({ at: upload?.createdAt ?? observation.createdAt, title: 'Official price feed', detail: `${brand?.name ?? 'The brand'} declared ৳${observation.price} in price feed ${upload ? `#${upload.id} (${upload.fileName})` : ''}.` });
      result.audit = upload ? (await this.audit.forEntity('price_feed', upload.id)).map((a) => ({ at: a.createdAt, action: a.action, summary: a.summary, hash: a.hash.slice(0, 12) })) : [];
    } else if (observation.source === ObservationSource.Import) {
      const candidate = await this.dataSource.getRepository(MatchCandidate).findOne({ where: { listingId: listing.id }, order: { id: 'DESC' } });
      result.match = candidate ? { id: candidate.id, title: candidate.rawTitle, method: candidate.method, score: candidate.score, status: candidate.status } : null;
      steps.push({ at: observation.createdAt, title: 'Imported from a store listing', detail: candidate ? `Matched by ${candidate.method === 'gtin' ? 'GTIN' : `text similarity ${candidate.score}`} (${candidate.status.replace('_', ' ')}). Not verified yet.` : 'Not verified yet.' });
      result.audit = candidate ? (await this.audit.forEntity('match_candidate', candidate.id)).map((a) => ({ at: a.createdAt, action: a.action, summary: a.summary, hash: a.hash.slice(0, 12) })) : [];
    } else {
      steps.push({ at: observation.observedAt, title: 'Seed dataset', detail: observation.verified ? 'Part of the six-month demo history, marked verified when the database was seeded.' : 'Part of the demo history, never verified.' });
      result.audit = [];
    }
    steps.push({ at: observation.observedAt, title: observation.verified ? 'Verified price recorded' : 'Unverified price recorded', detail: `৳${observation.price} at ${listing.store.name} (${listing.store.channel.name}, ${listing.store.region.name}).` });
    result.steps = steps.filter((s) => s.at).sort((a, b) => new Date(a.at!).getTime() - new Date(b.at!).getTime());
    result.verified = observation.verified;
    return result;
  }

  async listingExists(id: number) {
    return this.dataSource.getRepository(Listing).existsBy({ id });
  }
}
