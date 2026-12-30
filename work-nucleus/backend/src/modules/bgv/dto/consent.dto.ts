import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class StartConsentDto {}

export class VerifyOtpDto {
  @ApiProperty()
  @IsString()
  @MinLength(4)
  @MaxLength(12)
  otp!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  signedName!: string;
}

export class OverrideFindingDto {
  @ApiProperty({ enum: ['CLEAR', 'DISCREPANCY', 'UNABLE_TO_VERIFY'] })
  @IsString()
  finding!: 'CLEAR' | 'DISCREPANCY' | 'UNABLE_TO_VERIFY';

  @ApiProperty()
  @IsString()
  @MinLength(5)
  justification!: string;
}

export class CancelBgvDto {
  @ApiProperty({ description: 'Reason for cancelling BGV profile' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason!: string;
}
