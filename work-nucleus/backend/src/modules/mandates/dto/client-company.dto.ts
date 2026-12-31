import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { ClientCompanyKind } from '@prisma/client';

export class CreateClientCompanyDto {
  @ApiPropertyOptional({
    enum: ClientCompanyKind,
    default: ClientCompanyKind.CLIENT_COMPANY,
  })
  @IsOptional()
  @IsEnum(ClientCompanyKind)
  kind?: ClientCompanyKind;

  @ApiPropertyOptional({
    description: 'Optional parent partner agency UUID (for CLIENT_COMPANY rows)',
  })
  @IsOptional()
  @IsUUID()
  parentId?: string | null;

  @ApiProperty({ example: 'Morag Finserve' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name: string;

  @ApiPropertyOptional({ example: 'Financial Services' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  industry?: string | null;

  @ApiPropertyOptional({ description: 'Public-safe company overview (shown when not confidential)' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string | null;

  @ApiPropertyOptional({ example: 'https://example.com' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  website?: string | null;

  @ApiPropertyOptional({ example: 'Mumbai, India' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  location?: string | null;

  @ApiPropertyOptional({ example: '51-200' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  companySize?: string | null;

  @ApiPropertyOptional({ description: 'Internal client/vendor code (never shown publicly)', example: 'CLT-0004' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  internalCode?: string | null;

  @ApiPropertyOptional({ description: 'Internal SPOC name (never shown publicly)' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  contactName?: string | null;

  @ApiPropertyOptional({ description: 'Internal SPOC email (never shown publicly)' })
  @IsOptional()
  @IsEmail()
  @MaxLength(180)
  contactEmail?: string | null;

  @ApiPropertyOptional({ description: 'Internal SPOC phone (never shown publicly)' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  contactPhone?: string | null;

  @ApiPropertyOptional({ description: 'Internal remarks (never shown to candidates or scouts)' })
  @IsOptional()
  @IsString()
  // Merging adds the other record's notes, so there has to be room for more than one set
  @MaxLength(20000)
  internalNotes?: string | null;
}

export class UpdateClientCompanyDto extends PartialType(CreateClientCompanyDto) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class SimilarClientCompaniesDto {
  @ApiProperty({ example: 'Acme Labs' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name: string;

  @ApiPropertyOptional({
    enum: ClientCompanyKind,
    default: ClientCompanyKind.CLIENT_COMPANY,
  })
  @IsOptional()
  @IsEnum(ClientCompanyKind)
  kind?: ClientCompanyKind;

  @ApiPropertyOptional({ description: 'The record being edited, which is left out of the results' })
  @IsOptional()
  @IsUUID()
  excludeId?: string;
}

export class MergeClientCompanyDto {
  @ApiProperty({ description: 'The duplicate. Its jobs move to the kept record, then it is deactivated' })
  @IsUUID()
  duplicateId: string;
}
