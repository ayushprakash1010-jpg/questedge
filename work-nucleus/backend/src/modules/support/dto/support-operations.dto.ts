import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class ExportOrgDataDto {
  @ApiProperty()
  @IsUUID('all')
  orgId: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @IsIn(['users', 'hiring-plans', 'candidates', 'audit-logs'], { each: true })
  dataTypes: string[];
}

export class UpdateFeatureFlagsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  aiJdGeneration?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  aiInsights?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  advancedAnalytics?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  bulkCandidateImport?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  customPipelineStages?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  emailNotifications?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  slackIntegration?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  apiAccess?: boolean;
}

export class BulkToolParamsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all')
  orgId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  daysOld?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  daysInactive?: number;
}

export class BulkToolActionDto {
  @ApiProperty({ enum: ['close-old-tickets', 'deactivate-inactive-users'] })
  @IsIn(['close-old-tickets', 'deactivate-inactive-users'])
  action: 'close-old-tickets' | 'deactivate-inactive-users';

  @ApiProperty({ type: BulkToolParamsDto })
  @IsObject()
  @ValidateNested()
  @Type(() => BulkToolParamsDto)
  params: BulkToolParamsDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason?: string;
}

export class BulkUpdateUsersDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  userIds: string[];

  @ApiProperty({ enum: ['activate', 'deactivate'] })
  @IsIn(['activate', 'deactivate'])
  action: 'activate' | 'deactivate';

  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason: string;
}

export class DeactivateAccountDto {
  @ApiProperty()
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason: string;
}

export class ActivateAccountDto {
  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason: string;
}

export class VerifyExternalUrlsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  batchSize?: number;
}

export class ToggleExternalJobDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AssignTicketDto {
  @ApiProperty()
  @IsUUID('all')
  assigneeId: string;
}

export class SettleRewardDto {
  @ApiPropertyOptional({ description: 'UTR / NEFT / bank payout reference' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  paymentRef?: string;

  @ApiPropertyOptional({ description: 'Optional finance settlement notes' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
