import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class GenerateMandateDto {
  @ApiProperty({ description: 'Natural-language hiring requirement prompt' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50_000)
  prompt!: string;

  @ApiPropertyOptional({
    description: 'The job hides its client, so no returned field may name the employer',
  })
  @IsOptional()
  @IsBoolean()
  hideClientIdentity?: boolean;
}
