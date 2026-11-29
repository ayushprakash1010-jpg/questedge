import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

/** Validated organization workspace settings update payload. */
export class UpdateOrgSettingsDto {
  @ApiPropertyOptional({ description: 'Scoring dimension weights summing to 100' })
  @IsOptional()
  @IsObject()
  scoringWeights?: Record<string, number>;

  @ApiPropertyOptional({
    description: 'Default interview pipeline stage names',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  defaultPipelineStages?: string[];

  @ApiPropertyOptional({ description: 'Boolean map of notification triggers' })
  @IsOptional()
  @IsObject()
  notificationPreferences?: Record<string, boolean>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  approvalWorkflowEnabled?: boolean;

  @ApiPropertyOptional({
    description: 'Ordered offer approval role chain',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  offerApprovalChain?: string[];

  @ApiPropertyOptional({ minimum: 1, maximum: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  maxInterviewRounds?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoTriggerBgvOnOfferAccept?: boolean;

  @ApiPropertyOptional({ enum: ['authbridge', 'ongrid', 'idfy'] })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  bgvProvider?: string;
}
