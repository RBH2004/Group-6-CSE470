import { IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

/** POST /api/brand-applications (multipart: these fields + one "licence" file). */
export class CreateBrandApplicationDto {
  @IsString()
  @Length(2, 80)
  brandName: string;

  @IsString()
  @Length(4, 120)
  officialDomain: string;

  @IsEmail()
  @MaxLength(120)
  contactEmail: string;

  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9\-/]{4,39}$/, { message: 'Trade licence number must be 5–40 letters, digits, "-" or "/".' })
  tradeLicenceNumber: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class DecideApplicationDto {
  @IsIn(['approve', 'reject'])
  decision: 'approve' | 'reject';

  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class InviteMemberDto {
  @IsEmail()
  @MaxLength(120)
  email: string;
}
