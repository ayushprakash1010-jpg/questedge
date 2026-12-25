import { IsDateString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ConfirmJoiningDto {
  @ApiProperty({
    description:
      'The day the hired candidate actually started work. The payout tenure period is counted from this date.',
    example: '2026-09-01',
  })
  @IsDateString()
  joinedAt: string;
}
