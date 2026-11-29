import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

export class SubmitDocumentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  itemKey!: string;

  @ApiProperty({ description: 'S3 key produced by the upload step' })
  @IsString()
  @IsNotEmpty()
  fileUrl!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class ReviewDocumentDto {
  @ApiProperty()
  @IsString()
  itemKey!: string;

  @ApiProperty({ enum: ['APPROVED', 'NEEDS_REVISION'] })
  @IsIn(['APPROVED', 'NEEDS_REVISION'])
  decision!: 'APPROVED' | 'NEEDS_REVISION';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class AssignJoiningDetailsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  buddyUserId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  reportingMgrId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  joinDate?: string;
}
