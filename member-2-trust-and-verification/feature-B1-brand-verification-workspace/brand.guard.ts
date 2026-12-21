import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { Repository } from 'typeorm';
import { Brand } from '../entities/catalog.entities.js';
import { User, UserRole } from '../entities/user.entity.js';
import { BRAND_ADMIN_KEY } from './brand-context.js';

/**
 * B1 access rule for every brand tool (B2–B10):
 *  1. someone is logged in,
 *  2. they are a Brand Admin or Brand Analyst linked to a brand,
 *  3. that brand is VERIFIED (its application was approved by a Platform Admin),
 *  4. routes marked @BrandAdminOnly() reject analysts (no catalog, plan or team changes).
 * The user and brand are read fresh from the database on every request.
 */
@Injectable()
export class BrandGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Brand) private readonly brands: Repository<Brand>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const sessionUser = request.session?.user;
    if (!sessionUser) throw new UnauthorizedException('Please log in first.');

    const user = await this.users.findOneBy({ id: sessionUser.id });
    if (!user || (user.role !== UserRole.BrandAdmin && user.role !== UserRole.BrandAnalyst) || !user.brandId) {
      throw new ForbiddenException('Brand tools are for members of a verified brand. Apply for a brand account first.');
    }
    const brand = await this.brands.findOneBy({ id: user.brandId });
    if (!brand?.verified) throw new ForbiddenException('Your brand has not been approved yet.');

    const adminOnly = this.reflector.getAllAndOverride<boolean | undefined>(BRAND_ADMIN_KEY, [context.getHandler(), context.getClass()]);
    if (adminOnly && user.role !== UserRole.BrandAdmin) {
      throw new ForbiddenException('Brand Analysts have read-only access. Ask your Brand Admin to make this change.');
    }

    request.brandContext = {
      userId: user.id,
      userName: user.name,
      brandId: brand.id,
      brandName: brand.name,
      role: user.role === UserRole.BrandAdmin ? 'brand_admin' : 'brand_analyst',
      isAdmin: user.role === UserRole.BrandAdmin,
    };
    return true;
  }
}
