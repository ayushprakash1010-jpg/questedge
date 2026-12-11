import {
  IsArray,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';

export class UpdateRecruiterProfileDto {
  @ApiProperty({ example: 'Priya Sharma' })
  @IsString()
  name: string;

  @ApiPropertyOptional({ example: '+91-9876543210' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional({
    example: 'Senior Technical Recruiter | 8+ years | SaaS & FinTech',
  })
  @IsOptional()
  @IsString()
  headline?: string;

  @ApiPropertyOptional({
    description: 'Industries/roles recruiter specializes in',
    example: ['Software Engineering', 'FinTech'],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  specializations?: string[];

  @ApiPropertyOptional({ description: 'Professional bio or about section' })
  @IsOptional()
  @IsString()
  bio?: string;

  @ApiPropertyOptional({ description: 'Link to portfolio or past placements' })
  @IsOptional()
  @IsString()
  portfolioUrl?: string;

  @ApiPropertyOptional({ description: 'Profile picture URL' })
  @IsOptional()
  @IsString()
  avatarUrl?: string;

  @ApiPropertyOptional({ description: 'Total years of recruiting experience' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  experienceYears?: number;

  @ApiPropertyOptional({ description: 'LinkedIn profile URL' })
  @IsOptional()
  @IsString()
  linkedinUrl?: string;

  @ApiPropertyOptional({
    description: 'AI-derived resume evaluation summary for Talent Scout',
  })
  @IsOptional()
  @IsObject()
  aiResumeEval?: Record<string, any>;
}

export class AnalyzeRecruiterResumeDto {
  @ApiPropertyOptional({
    description: 'Raw resume text extracted from PDF for Talent Scout analysis',
    maxLength: 200000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(200000)
  text?: string;
}

export class CreateRecruiterProfileDto extends UpdateRecruiterProfileDto {
  @ApiPropertyOptional({
    description: 'Optional fallback email when omitted from access token',
  })
  @IsOptional()
  @IsString()
  email?: string;

  @ApiPropertyOptional({
    description: 'Optional fallback email alias when omitted from access token',
  })
  @IsOptional()
  @IsString()
  fallbackEmail?: string;
}
