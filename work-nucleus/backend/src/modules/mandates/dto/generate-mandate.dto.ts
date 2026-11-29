import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class GenerateMandateDto {
  @ApiProperty({ description: 'Natural-language hiring requirement prompt' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50_000)
  prompt!: string;
}
