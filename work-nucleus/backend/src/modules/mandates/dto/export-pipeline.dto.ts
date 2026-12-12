import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export const PIPELINE_EXPORT_OUTCOMES = [
  'ALL',
  'MADE_IT',
  'IN_PROGRESS',
  'REJECTED',
  'ON_HOLD',
] as const;

export const PIPELINE_EXPORT_SOURCES = ['ALL', 'REFERRAL', 'DIRECT'] as const;

export const PIPELINE_EXPORT_SORTS = [
  'newest',
  'aiMatch',
  'experience',
] as const;

export class ExportPipelineDto {
  @ApiPropertyOptional({ enum: PIPELINE_EXPORT_OUTCOMES })
  @IsOptional()
  @IsIn(PIPELINE_EXPORT_OUTCOMES)
  outcome?: (typeof PIPELINE_EXPORT_OUTCOMES)[number];

  @ApiPropertyOptional({ enum: PIPELINE_EXPORT_SOURCES })
  @IsOptional()
  @IsIn(PIPELINE_EXPORT_SOURCES)
  source?: (typeof PIPELINE_EXPORT_SOURCES)[number];

  @ApiPropertyOptional({ description: 'Optional stage filter (UUID or stage key)' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  stageId?: string;

  @ApiPropertyOptional({ description: 'Optional search query across candidate or scout' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ enum: PIPELINE_EXPORT_SORTS })
  @IsOptional()
  @IsIn(PIPELINE_EXPORT_SORTS)
  sortBy?: (typeof PIPELINE_EXPORT_SORTS)[number];
}
