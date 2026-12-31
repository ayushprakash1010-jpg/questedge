import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  IsIn,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MandateParticipationType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';

export class CreateMandateDto {
  @ApiProperty({ description: 'Job title', example: 'Senior Backend Engineer' })
  @IsString()
  @IsNotEmpty()
  title: string;

  @ApiPropertyOptional({ description: 'Department', example: 'Engineering' })
  @IsOptional()
  @IsString()
  department?: string;

  @ApiProperty({ description: 'Full job description (markdown supported)' })
  @IsString()
  @IsNotEmpty()
  description: string;

  @ApiPropertyOptional({ example: '5-8 years' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  requiredExperience?: string;

  @ApiPropertyOptional({
    description: 'Minimum education or equivalent qualification required for the role',
    example: "Bachelor's degree in Computer Science or equivalent experience",
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  educationRequirement?: string;

  @ApiProperty({
    description: 'Mandatory skills list',
    example: ['Node.js', 'PostgreSQL'],
  })
  @IsArray()
  @IsString({ each: true })
  mandatorySkills: string[];

  @ApiPropertyOptional({
    description: 'Nice-to-have skills',
    example: ['Redis', 'Docker'],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  preferredSkills?: string[];

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  numberOfOpenings?: number;

  @ApiPropertyOptional({ example: 'Bangalore, India' })
  @IsOptional()
  @IsString()
  location?: string;

  @ApiPropertyOptional({ enum: ['Remote', 'Hybrid', 'On-site'] })
  @IsOptional()
  @IsString()
  workModel?: string;

  @ApiPropertyOptional({ example: 'Full-time' })
  @IsOptional()
  @IsString()
  employmentType?: string;

  @ApiPropertyOptional({
    description: 'Minimum compensation',
    example: 1500000,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  compensationMin?: number | null;

  @ApiPropertyOptional({
    description: 'Maximum compensation',
    example: 2000000,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  compensationMax?: number | null;

  @ApiPropertyOptional({ default: 'INR' })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiPropertyOptional({ example: '2024-12-31' })
  @IsOptional()
  @IsDateString()
  applicationDeadline?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  acceptsDirectApply?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  acceptsReferrals?: boolean;

  @ApiPropertyOptional({ enum: MandateParticipationType, default: 'OPEN' })
  @IsOptional()
  @IsEnum(MandateParticipationType)
  participationType?: MandateParticipationType;

  @ApiPropertyOptional({
    description: 'Referral reward amount (fixed currency or percentage)',
    example: 50000,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  referralRewardAmount?: number | null;

  @ApiPropertyOptional({ enum: ['FIXED', 'PERCENTAGE'], example: 'FIXED' })
  @IsOptional()
  @IsIn(['FIXED', 'PERCENTAGE'])
  referralRewardType?: string;

  @ApiPropertyOptional({
    description: 'Ownership lock duration in days',
    default: 180,
  })
  @IsOptional()
  @IsInt()
  @Min(30)
  @Type(() => Number)
  ownershipPeriodDays?: number;

  @ApiPropertyOptional({
    description: 'Expected hiring timeline',
    example: '30 days',
  })
  @IsOptional()
  @IsString()
  expectedTimeline?: string | null;

  @ApiPropertyOptional({
    description: 'Interview process description as JSON array',
    example: ['Phone Screen', 'Technical', 'Culture Fit'],
  })
  @IsOptional()
  @IsArray()
  interviewProcess?: string[];

  @ApiPropertyOptional({
    description: 'Notice period preference',
    example: '30 days or less',
  })
  @IsOptional()
  @IsString()
  noticePeriodPref?: string | null;

  @ApiPropertyOptional({
    description: 'Hiring Manager Name',
    example: 'John Doe',
  })
  @IsOptional()
  @IsString()
  hiringManagerName?: string | null;

  @ApiPropertyOptional({
    description: 'Hiring Manager Title',
    example: 'Engineering Lead',
  })
  @IsOptional()
  @IsString()
  hiringManagerTitle?: string | null;

  @ApiPropertyOptional({
    description: 'Hiring Manager Phone',
    example: '+1234567890',
  })
  @IsOptional()
  @IsString()
  hiringManagerPhone?: string | null;

  @ApiPropertyOptional({
    description: 'The hiring manager agreed to receive WhatsApp messages on this number',
  })
  @IsOptional()
  @IsBoolean()
  hiringManagerWhatsappOptIn?: boolean;

  @ApiPropertyOptional({
    description: 'Team Description',
    example: 'You will join a dynamic 5-person squad',
  })
  @IsOptional()
  @IsString()
  teamDescription?: string | null;

  @ApiPropertyOptional({
    description: 'Optional ClientCompany UUID representing the actual hiring company',
  })
  @IsOptional()
  @IsUUID()
  clientCompanyId?: string | null;

  @ApiPropertyOptional({
    description: 'Optional ClientCompany UUID (kind=PARTNER_AGENCY) for agency attribution',
  })
  @IsOptional()
  @IsUUID()
  partnerAgencyId?: string | null;

  @ApiPropertyOptional({
    description: 'When true, hide real client/org name, website, HQ, and size from candidates & scouts',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  hideClientIdentity?: boolean;

  @ApiPropertyOptional({
    description: 'Public display name override (e.g. "Confidential BFSI Client")',
  })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  displayCompanyName?: string | null;

  @ApiPropertyOptional({
    description: 'Public "About the company" override (used for blind postings or per-mandate copy)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  displayCompanyDescription?: string | null;

  @ApiPropertyOptional({
    description: 'When true, show a subtle "Posted via <agency/org>" badge publicly',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  showPostedVia?: boolean;

  @ApiPropertyOptional({
    description: 'Internal job/client reference code (never exposed to candidates or scouts)',
    example: 'DNSYN278',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  internalRefCode?: string | null;

  @ApiPropertyOptional({
    description: 'Internal recruiter-only remarks, Boolean strings, screening notes (never exposed publicly)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(8000)
  internalNotes?: string | null;
}
