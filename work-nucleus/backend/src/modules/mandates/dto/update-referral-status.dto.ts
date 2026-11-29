import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export const UPDATABLE_REFERRAL_STATUSES = [
  'ACTIVATED',
  'UNDER_REVIEW',
  'SHORTLISTED',
  'INTERVIEW',
  'SELECTED',
  'REJECTED',
  'HIRED',
] as const;

export class UpdateReferralStatusDto {
  @ApiProperty({ enum: UPDATABLE_REFERRAL_STATUSES })
  @IsString()
  @IsIn(UPDATABLE_REFERRAL_STATUSES)
  status!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}
