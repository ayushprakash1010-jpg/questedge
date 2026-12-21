import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export const PUBLIC_CONTACT_REASONS = [
  'company-setup',
  'recruiter-join',
  'candidate-help',
  'billing',
  'support',
  'press',
] as const;

export type PublicContactReason = (typeof PUBLIC_CONTACT_REASONS)[number];

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const trimLowerString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class PublicContactDto {
  @Transform(trimString)
  @IsIn(PUBLIC_CONTACT_REASONS)
  reason: PublicContactReason;

  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  firstName: string;

  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  lastName: string;

  @Transform(trimLowerString)
  @IsEmail()
  @MaxLength(200)
  email: string;

  @Transform(trimString)
  @IsString()
  @MinLength(10)
  @MaxLength(3000)
  message: string;

  /** Honeypot field — real users leave it empty. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string;
}
