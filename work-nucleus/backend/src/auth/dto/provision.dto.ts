import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ProvisionDto {
  @ApiProperty({ description: 'Organization name' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  orgName: string;

  @ApiPropertyOptional({ description: 'Organization industry' })
  @IsString()
  @IsOptional()
  @MaxLength(120)
  industry?: string;

  @ApiPropertyOptional({ description: 'About the organization' })
  @IsString()
  @IsOptional()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ description: 'Organization website URL' })
  @IsString()
  @IsOptional()
  @MaxLength(300)
  website?: string;

  @ApiPropertyOptional({ description: 'Organization headquarters / location' })
  @IsString()
  @IsOptional()
  @MaxLength(160)
  location?: string;

  @ApiPropertyOptional({ description: 'Organization headcount range' })
  @IsString()
  @IsOptional()
  @MaxLength(60)
  companySize?: string;

  @ApiProperty({ description: 'User display name' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name: string;

  @ApiPropertyOptional({ description: 'User email (if not in token)' })
  @IsString()
  @IsOptional()
  email?: string;
}
