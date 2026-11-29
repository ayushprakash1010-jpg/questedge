import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class RenderOfferDto {
  @ApiPropertyOptional({ description: 'Optional custom body override for offer rendering' })
  @IsOptional()
  @IsString()
  @MaxLength(50_000)
  customBody?: string;
}

export class DraftOfferBodyDto {
  @ApiPropertyOptional({ description: 'Requested writing tone for AI offer draft' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  tone?: string;
}
