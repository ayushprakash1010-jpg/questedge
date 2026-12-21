import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export const MANUAL_CANDIDATE_CHANNELS = [
  'linkedin_easy_apply',
  'linkedin_dm',
  'linkedin',
  'job_board',
  'direct',
] as const;

function toOptionalTrimmedString(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
  return value;
}

function toOptionalNumber(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') {
    const cleaned = value.replace(/[,\s]/g, '').trim();
    if (!cleaned) return undefined;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  return value;
}

export class AddMandateCandidateDto {
  @ApiProperty({ description: 'Candidate full name' })
  @Transform(({ value }) => toOptionalTrimmedString(value))
  @IsString()
  @MaxLength(200)
  name: string;

  @ApiProperty({ description: 'Candidate email address' })
  @Transform(({ value }) => toOptionalTrimmedString(value))
  @IsEmail()
  @MaxLength(254)
  email: string;

  @ApiPropertyOptional({
    enum: MANUAL_CANDIDATE_CHANNELS,
    default: 'linkedin_easy_apply',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() || undefined : value,
  )
  @IsIn(MANUAL_CANDIDATE_CHANNELS)
  sourceChannel?: (typeof MANUAL_CANDIDATE_CHANNELS)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => toOptionalTrimmedString(value))
  @IsString()
  @MaxLength(20)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => toOptionalTrimmedString(value))
  @IsString()
  @MaxLength(160)
  currentRole?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => toOptionalTrimmedString(value))
  @IsString()
  @MaxLength(160)
  currentCompany?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => toOptionalNumber(value))
  @IsNumber()
  @Min(0)
  @Max(70)
  experienceYears?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => toOptionalTrimmedString(value))
  @IsString()
  @MaxLength(300)
  linkedinUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => toOptionalTrimmedString(value))
  @IsString()
  @MaxLength(2000)
  notes?: string;
}
