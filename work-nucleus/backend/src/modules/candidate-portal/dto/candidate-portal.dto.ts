import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';

export class UpsertCandidateProfileDto {
  @ApiProperty({ example: 'Rahul Verma' })
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  fallbackEmail?: string;

  @ApiPropertyOptional({ example: '+91-9876543210' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional({
    example: 'Senior Full-Stack Developer | 6 Years | React + Node.js',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  headline?: string;

  @ApiPropertyOptional({ example: 'Google' })
  @IsOptional()
  @IsString()
  currentCompany?: string;

  @ApiPropertyOptional({ example: 'Staff Engineer' })
  @IsOptional()
  @IsString()
  currentDesignation?: string;

  @ApiPropertyOptional({ example: 5.5 })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  experienceYears?: number;

  @ApiPropertyOptional({
    description: 'Skill names array',
    example: ['React', 'TypeScript', 'Node.js'],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(300)
  skills?: any[];

  @ApiPropertyOptional({ description: 'Education history as JSON array' })
  @IsOptional()
  @IsArray()
  education?: any[];

  @ApiPropertyOptional({ description: 'Certifications array' })
  @IsOptional()
  @IsArray()
  certifications?: any[];

  @ApiPropertyOptional({ description: 'Project portfolio entries as JSON array' })
  @IsOptional()
  @IsArray()
  projects?: any[];

  @ApiPropertyOptional({ example: 'Bengaluru, India' })
  @IsOptional()
  @IsString()
  currentLocation?: string;

  @ApiPropertyOptional({ example: ['Bengaluru', 'Remote'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  preferredLocations?: string[];

  @ApiPropertyOptional({
    description: 'Current CTC in base currency units',
    example: 1800000,
  })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  currentCtc?: number;

  @ApiPropertyOptional({ description: 'Expected CTC', example: 2200000 })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  expectedCtc?: number;

  @ApiPropertyOptional({ description: 'Notice period in days', example: 30 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  noticePeriodDays?: number;

  @ApiPropertyOptional({
    example: ['Backend Engineer', 'Full Stack Developer'],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  preferredRoles?: string[];

  @ApiPropertyOptional({ example: ['SaaS', 'FinTech'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  preferredIndustries?: string[];

  @ApiPropertyOptional({ enum: ['Remote', 'Hybrid', 'On-site'] })
  @IsOptional()
  @IsString()
  workModel?: string;

  @ApiPropertyOptional({ description: 'Social/portfolio links as JSON object' })
  @IsOptional()
  profileLinks?: Record<string, string>;

  @ApiPropertyOptional({
    description: 'Concise professional summary extracted from candidate resume',
    maxLength: 2000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  resumeSummary?: string;
}

export class DirectApplyDto {
  @ApiPropertyOptional({
    description: 'Optional cover letter for this application',
  })
  @IsOptional()
  @IsString()
  coverLetter?: string;
}

export class ConsentResponseDto {
  @ApiProperty({ description: 'Accept (true) or decline (false) the referral' })
  @IsBoolean()
  accepted: boolean;
}

export class UpdateResumeDto {
  @ApiProperty({ description: 'Candidate-scoped S3 resume storage key' })
  @IsString()
  @IsNotEmpty()
  resumeUrl: string;
}

export class ParseResumeTextDto {
  @ApiPropertyOptional({
    description: 'Raw resume text to extract structured profile fields',
    maxLength: 200000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(200000)
  text?: string;
}
