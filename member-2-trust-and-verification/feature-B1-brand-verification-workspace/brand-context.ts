import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

/**
 * Who is calling a brand tool, worked out by BrandGuard from the DATABASE (not the session),
 * so a brand approved a minute ago, or an analyst removed a minute ago, is handled at once.
 */
export interface BrandContext {
  userId: number;
  userName: string;
  brandId: number;
  brandName: string;
  role: 'brand_admin' | 'brand_analyst';
  /** Brand Admins may change the catalog, plan and team; analysts are read-only (B1). */
  isAdmin: boolean;
}

declare module 'express' {
  interface Request {
    brandContext?: BrandContext;
  }
}

export const BRAND_ADMIN_KEY = 'brandAdminOnly';

/** Marks a brand route as Brand Admin only (analysts get 403). Use with BrandGuard. */
export const BrandAdminOnly = () => SetMetadata(BRAND_ADMIN_KEY, true);

/** Injects the BrandContext that BrandGuard attached to the request. */
export const CurrentBrand = createParamDecorator((_data: unknown, ctx: ExecutionContext): BrandContext => {
  const request = ctx.switchToHttp().getRequest<Request>();
  return request.brandContext!;
});
