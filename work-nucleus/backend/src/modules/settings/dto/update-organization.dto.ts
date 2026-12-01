import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/** Validated organization profile update payload for company workspace admins. */
export class UpdateOrganizationDto {
  @ApiPropertyOptional({ description: 'Organization name', maxLength: 160 })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  name?: string;

  @ApiPropertyOptional({ description: 'Primary industry', maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  industry?: string | null;

  @ApiPropertyOptional({
    description: 'Overview / mission about the organization',
    maxLength: 2000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({
    description: 'Company website URL (https://...)',
    maxLength: 300,
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  website?: string | null;

  @ApiPropertyOptional({
    description: 'Headquarters or primary city/country',
    maxLength: 160,
  })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  location?: string | null;

  @ApiPropertyOptional({
    description: 'Company headcount band (e.g. 11-50, 51-200)',
    maxLength: 60,
  })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  companySize?: string | null;
}
