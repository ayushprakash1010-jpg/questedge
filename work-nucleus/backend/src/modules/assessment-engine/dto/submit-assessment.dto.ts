import {
  IsString,
  IsOptional,
  IsInt,
  IsUUID,
  IsArray,
  IsObject,
  IsBoolean,
  IsNumber,
  Min,
  Max,
  IsIn,
  IsNotEmpty,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SubmitQuizResponseDto {
  @ApiProperty({ description: 'Question ID' })
  @IsUUID()
  questionId: string;

  @ApiPropertyOptional({ description: 'Selected option IDs for MCQ/Multi-select' })
  @IsArray()
  @IsOptional()
  selectedOptions?: string[];

  @ApiPropertyOptional({ description: 'Text answer for subjective questions' })
  @IsString()
  @IsOptional()
  textAnswer?: string;

  @ApiPropertyOptional({ description: 'Time taken on this question in milliseconds' })
  @IsInt()
  @IsOptional()
  timeTakenMs?: number;
}

export class SubmitQuizDto {
  @ApiProperty({ type: [SubmitQuizResponseDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SubmitQuizResponseDto)
  responses: SubmitQuizResponseDto[];
}

export class RunCodeDto {
  @ApiProperty({ example: 'print("Hello World")' })
  @IsString()
  sourceCode: string;

  @ApiProperty({ example: 'python' })
  @IsString()
  language: string;

  @ApiProperty({ example: 71, description: 'Judge0 language ID' })
  @IsInt()
  languageId: number;

  @ApiProperty({ description: 'Coding challenge ID' })
  @IsUUID()
  challengeId: string;

  @ApiPropertyOptional({ description: 'Custom stdin input' })
  @IsString()
  @IsOptional()
  stdin?: string;
}

export class SubmitCodeDto extends RunCodeDto {}

export class UpdateAntiCheatDto {
  @ApiPropertyOptional()
  @IsInt()
  @Min(0)
  @IsOptional()
  tabSwitchCount?: number;

  @ApiPropertyOptional()
  @IsInt()
  @Min(0)
  @IsOptional()
  fullscreenExits?: number;
}

export class SendAssessmentInviteDto {
  @ApiPropertyOptional({ description: 'Candidate profile ID' })
  @IsUUID()
  @IsOptional()
  candidateId?: string;

  @ApiPropertyOptional({ description: 'Candidate email address' })
  @IsString()
  @IsOptional()
  candidateEmail?: string;

  @ApiPropertyOptional({ description: 'Candidate name' })
  @IsString()
  @IsOptional()
  candidateName?: string;

  @ApiPropertyOptional({ description: 'Application ID to link' })
  @IsUUID()
  @IsOptional()
  applicationId?: string;

  @ApiPropertyOptional({ description: 'Allow candidate to retake even if already completed' })
  @IsBoolean()
  @IsOptional()
  allowRetake?: boolean;
}

export class ScheduleVideoInterviewDto {
  @IsUUID()
  @IsOptional()
  candidateId?: string;

  @IsString()
  @IsOptional()
  candidateEmail?: string;

  @IsString()
  @IsOptional()
  candidateName?: string;

  @IsUUID()
  @IsOptional()
  applicationId?: string;

  @IsUUID()
  @IsOptional()
  interviewerId?: string;

  @IsUUID()
  @IsOptional()
  pipelineStageId?: string;

  @IsUUID()
  @IsOptional()
  mandateId?: string;

  @IsString()
  @IsOptional()
  scheduledAt?: string;
}

export class SubmitVideoFeedbackDto {
  @IsNumber()
  @Min(1)
  @Max(10)
  @IsOptional()
  technicalScore?: number;

  @IsNumber()
  @Min(1)
  @Max(10)
  @IsOptional()
  communicationScore?: number;

  @IsNumber()
  @Min(1)
  @Max(10)
  @IsOptional()
  cultureFitScore?: number;

  @IsNumber()
  @Min(1)
  @Max(10)
  @IsOptional()
  leadershipScore?: number;

  @IsNumber()
  @Min(1)
  @Max(5)
  @IsOptional()
  overallRating?: number;

  @IsString()
  @IsOptional()
  recommendation?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsString()
  @IsOptional()
  strengths?: string;

  @IsString()
  @IsOptional()
  weaknesses?: string;
}

export class SendSignalDto {
  @IsIn(['interviewer', 'candidate'])
  sender: 'interviewer' | 'candidate';

  @IsIn(['ready', 'offer', 'answer', 'candidate', 'candidates', 'bye', 'chat'])
  type: 'ready' | 'offer' | 'answer' | 'candidate' | 'candidates' | 'bye' | 'chat';

  @IsNotEmpty()
  payload: any;

  @IsOptional()
  @IsString()
  roomToken?: string;
}

export class PublicSelfRegisterDto {
  @ApiProperty({ description: 'Candidate full name' })
  @IsString()
  name: string;

  @ApiProperty({ description: 'Candidate email address' })
  @IsString()
  email: string;
}