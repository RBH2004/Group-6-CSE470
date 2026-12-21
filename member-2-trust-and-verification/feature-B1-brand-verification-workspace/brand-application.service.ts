import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import type { SessionUser } from '../auth/session-user.js';
import { PlanService } from '../brand-access/plan.service.js';
import { canDecide, emailMatchesDomain, isFreeMailDomain, normalizeDomain } from '../common/brand-rules.js';
import { ApplicationStatus, BrandApplication } from '../entities/brand.entities.js';
import { Brand } from '../entities/catalog.entities.js';
import { User, UserRole } from '../entities/user.entity.js';
import { NotificationService } from '../notification/notification.service.js';
import { EvidenceStorageService, type UploadedEvidenceFile } from '../submission/evidence-storage.service.js';
import type { CreateBrandApplicationDto, DecideApplicationDto } from './dto/brand-account.dto.js';

/**
 * B1 – brand verification. A customer applies with proof of ownership (trade licence file +
 * an email on the brand's official domain). A Platform Admin approves or rejects it with a reason.
 * Approval makes the applicant the Brand Admin, marks the brand verified and starts a Free plan.
 */
@Injectable()
export class BrandApplicationService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(BrandApplication) private readonly applications: Repository<BrandApplication>,
    @InjectRepository(Brand) private readonly brands: Repository<Brand>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly storage: EvidenceStorageService,
    private readonly plans: PlanService,
    private readonly notifications: NotificationService,
    /** P8 audit trail. */
    @Optional() private readonly audit?: AuditService,
  ) {}

  async apply(user: SessionUser, dto: CreateBrandApplicationDto, licence: UploadedEvidenceFile | undefined) {
    const fresh = await this.users.findOneByOrFail({ id: user.id });
    if (fresh.brandId) throw new ConflictException('You are already a member of a brand team.');
    if (fresh.role !== UserRole.Customer) throw new ForbiddenException('Only customer accounts can apply for a brand account.');
    if (await this.applications.existsBy({ applicantId: user.id, status: ApplicationStatus.Submitted })) {
      throw new ConflictException('You already have an application waiting for review.');
    }

    const domain = normalizeDomain(dto.officialDomain);
    if (!domain) throw new BadRequestException('Enter the brand\'s official web domain, e.g. pranfoods.com.');
    if (isFreeMailDomain(domain)) throw new BadRequestException('A free email provider cannot be an official brand domain.');
    if (!emailMatchesDomain(dto.contactEmail, domain)) {
      throw new BadRequestException(`The contact email must be on the official domain (…@${domain}). This is how we check you work for the brand.`);
    }
    const existing = await this.brands.createQueryBuilder('b').where('LOWER(b.name) = :n', { n: dto.brandName.trim().toLowerCase() }).getOne();
    if (existing?.verified) throw new ConflictException(`${existing.name} already has a verified brand account. Ask its Brand Admin to invite you.`);

    if (!licence) throw new BadRequestException('Attach the trade licence (PDF or image) as proof of ownership.');
    this.storage.validate([licence]);
    const storedName = await this.storage.save(licence);

    const saved = await this.applications.save(
      this.applications.create({
        applicantId: user.id,
        brandName: dto.brandName.trim(),
        officialDomain: domain,
        contactEmail: dto.contactEmail.trim().toLowerCase(),
        tradeLicenceNumber: dto.tradeLicenceNumber.trim().toUpperCase(),
        licenceFile: storedName,
        licenceMimeType: licence.mimetype,
        note: dto.note?.trim() || null,
      }),
    );
    return { success: true, message: 'Application submitted. A BrandTruth admin will review it.', application: this.toView(saved) };
  }

  async mine(userId: number) {
    const rows = await this.applications.find({ where: { applicantId: userId }, order: { createdAt: 'DESC' } });
    return rows.map((a) => this.toView(a));
  }

  async listForAdmin(status?: ApplicationStatus) {
    const rows = await this.applications.find({
      where: status ? { status } : {},
      relations: { applicant: true },
      order: { createdAt: 'DESC' },
    });
    return rows.map((a) => ({ ...this.toView(a), applicant: { id: a.applicant.id, name: a.applicant.name, email: a.applicant.email } }));
  }

  async decide(admin: SessionUser, id: number, dto: DecideApplicationDto) {
    const application = await this.applications.findOneBy({ id });
    if (!application) throw new NotFoundException('Application not found.');
    const check = canDecide(application.status, dto.decision, dto.reason);
    if (!check.ok) throw new BadRequestException(check.error);

    if (dto.decision === 'reject') {
      application.status = ApplicationStatus.Rejected;
      application.rejectionReason = dto.reason!.trim();
      application.reviewedById = admin.id;
      application.reviewedAt = new Date();
      await this.applications.save(application);
      await this.audit?.record({ action: 'brand_application.rejected', entityType: 'brand_application', entityId: application.id, actor: admin, summary: `Rejected ${application.brandName}: ${application.rejectionReason}` });
      await this.notifications.notify(application.applicantId, 'brand', `Brand application for ${application.brandName} rejected`, `Reason: ${application.rejectionReason}`);
      return { success: true, status: application.status };
    }

    const brand = await this.dataSource.transaction(async (manager) => {
      let brand = await manager
        .getRepository(Brand)
        .createQueryBuilder('b')
        .where('LOWER(b.name) = :n', { n: application.brandName.toLowerCase() })
        .getOne();
      if (brand?.verified) throw new ConflictException(`${brand.name} was verified through another application.`);
      brand = brand ?? manager.create(Brand, { name: application.brandName });
      brand.verified = true;
      brand.officialDomain = application.officialDomain;
      brand.verifiedAt = new Date();
      brand = await manager.save(brand);

      await manager.update(User, application.applicantId, { role: UserRole.BrandAdmin, brandId: brand.id });
      application.status = ApplicationStatus.Approved;
      application.brandId = brand.id;
      application.reviewedById = admin.id;
      application.reviewedAt = new Date();
      await manager.save(application);
      await this.plans.subscriptionOf(brand.id, manager); // every approved brand starts on Free
      await this.audit?.record({ action: 'brand_application.approved', entityType: 'brand_application', entityId: application.id, actor: admin, summary: `Approved ${brand.name} (${application.officialDomain})`, details: { brandId: brand.id, applicantId: application.applicantId } }, manager);
      return brand;
    });
    await this.notifications.notify(application.applicantId, 'brand', `${brand.name} is verified`, 'Your brand account was approved. The Brand tools are now in your sidebar. You are the Brand Admin and can invite analysts.');
    return { success: true, status: ApplicationStatus.Approved, brandId: brand.id };
  }

  /** For the admin's "View licence" button. */
  async licenceFile(id: number) {
    const application = await this.applications.findOneBy({ id });
    if (!application?.licenceFile) throw new NotFoundException('No licence file.');
    return { path: this.storage.pathOf(application.licenceFile), mimeType: application.licenceMimeType ?? 'application/octet-stream' };
  }

  private toView(a: BrandApplication) {
    return {
      id: a.id,
      brandName: a.brandName,
      officialDomain: a.officialDomain,
      contactEmail: a.contactEmail,
      tradeLicenceNumber: a.tradeLicenceNumber,
      hasLicence: Boolean(a.licenceFile),
      note: a.note,
      status: a.status,
      rejectionReason: a.rejectionReason,
      reviewedAt: a.reviewedAt,
      createdAt: a.createdAt,
    };
  }
}
