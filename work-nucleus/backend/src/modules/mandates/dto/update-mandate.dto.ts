import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { CreateMandateDto } from './create-mandate.dto';

export class UpdateMandateDto extends PartialType(CreateMandateDto) {}

/** Unsaved form text to check. The detected employer is only compared with it, never saved. */
export class CheckPublicContentDto extends UpdateMandateDto {
  @ApiPropertyOptional({ description: 'Employer named in the uploaded JD, not yet confirmed' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  detectedEmployerName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  detectedEmployerWebsite?: string;
}
