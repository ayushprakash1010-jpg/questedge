import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { randomUUID, createHash } from 'crypto';
import { computeVideoInterviewerToken } from './webrtc-signaling.service';
import { EmailService, isDeliverableEmail } from '../../email/email.service';

@Injectable()
export class VideoInterviewService {
  private readonly logger = new Logger(VideoInterviewService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly emailService?: EmailService,
  ) {}

  private formatIstDateTime(value: Date | string): string {
    try {
      const formatted = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(new Date(value));
      return `${formatted} IST`;
    } catch {
      return new Date(value).toUTCString();
    }
  }

  getRoomIdentifier(rawName: string): string {
    return rawName.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  }

  async schedule(
    orgId: string,
    data: {
      candidateId?: string;
      candidateEmail?: string;
      candidateName?: string;
      applicationId?: string;
      interviewerId: string;
      pipelineStageId?: string;
      mandateId?: string;
      scheduledAt: string;
    },
  ) {
    let candidateId = data.candidateId;
    if (!candidateId && data.candidateEmail) {
      const email = data.candidateEmail.trim().toLowerCase();
      let candidate = await this.prisma.candidateProfile.findFirst({ where: { email } });
      if (!candidate) {
        candidate = await this.prisma.candidateProfile.create({
          data: {
            auth0Sub: `guest_${randomUUID()}`,
            email,
            emailHash: createHash('sha256').update(email).digest('hex'),
            name: data.candidateName || email.split('@')[0],
          },
        });
      }
      candidateId = candidate.id;
    }

    const roomName = `qe_${randomUUID().slice(0, 8)}_${Date.now()}`.toLowerCase();
    const candidateAccessToken = randomUUID();

    const interview = await this.prisma.videoInterview.create({
      data: {
        orgId,
        roomName,
        candidateId,
        applicationId: data.applicationId,
        interviewerId: data.interviewerId,
        pipelineStageId: data.pipelineStageId,
        mandateId: data.mandateId,
        scheduledAt: new Date(data.scheduledAt),
        candidateAccessToken,
      },
      include: {
        candidateProfile: { select: { id: true, name: true, email: true } },
        interviewer: { select: { id: true, name: true, email: true, isActive: true } },
        pipelineStage: { select: { id: true, name: true } },
        mandate: { select: { id: true, title: true } },
      },
    });

    if (this.emailService) {
      const roleLabel = interview.mandate?.title || 'your upcoming interview';
      const stageLabel = interview.pipelineStage?.name
        ? ` (${interview.pipelineStage.name})`
        : '';
      const whenText = this.formatIstDateTime(interview.scheduledAt);

      if (isDeliverableEmail(interview.candidateProfile?.email)) {
        Promise.resolve(
          this.emailService.sendNotificationEmail(
            interview.candidateProfile.email,
            `Video Interview Scheduled: ${roleLabel}`,
            `Hi ${interview.candidateProfile.name || 'there'}, your video interview for ${roleLabel}${stageLabel} is scheduled for ${whenText}. Use the link below to join when it starts.`,
            `/interview/${encodeURIComponent(interview.candidateAccessToken)}`,
          ),
        ).catch((err) =>
          this.logger.warn(
            `Failed to email candidate for video interview ${interview.id}: ${err?.message || err}`,
          ),
        );
      }

      if (
        interview.interviewer?.isActive !== false &&
        isDeliverableEmail(interview.interviewer?.email)
      ) {
        Promise.resolve(
          this.emailService.sendNotificationEmail(
            interview.interviewer.email,
            `Interview Assigned: ${interview.candidateProfile?.name || 'Candidate'} — ${roleLabel}`,
            `Hi ${interview.interviewer.name || 'there'}, you are scheduled to interview ${interview.candidateProfile?.name || 'a candidate'} for ${roleLabel}${stageLabel} on ${whenText}. Use the link below to open the interview room.`,
            `/assessments/video/${encodeURIComponent(interview.id)}`,
          ),
        ).catch((err) =>
          this.logger.warn(
            `Failed to email interviewer for video interview ${interview.id}: ${err?.message || err}`,
          ),
        );
      }
    }

    return {
      ...interview,
      roomUrl: roomName,
      interviewerSignalToken: computeVideoInterviewerToken(interview.id, roomName),
    };
  }

  async findAll(orgId: string, filters?: { mandateId?: string; status?: string }) {
    if (!orgId) return [];
    return this.prisma.videoInterview.findMany({
      where: {
        orgId,
        ...(filters?.mandateId ? { mandateId: filters.mandateId } : {}),
        ...(filters?.status ? { status: filters.status as any } : {}),
      },
      include: {
        candidateProfile: { select: { id: true, name: true, email: true } },
        interviewer: { select: { id: true, name: true, email: true, isActive: true } },
        pipelineStage: { select: { id: true, name: true } },
      },
      orderBy: { scheduledAt: 'desc' },
    });
  }

  async findOne(id: string, orgId: string) {
    const interview = await this.prisma.videoInterview.findFirst({
      where: { id, orgId },
      include: {
        candidateProfile: { select: { id: true, name: true, email: true, resumeUrl: true } },
        interviewer: { select: { id: true, name: true, email: true } },
        pipelineStage: { select: { id: true, name: true } },
        application: {
          select: { id: true, aiMatchScore: true, aiMatchSummary: true },
        },
      },
    });
    if (!interview) throw new NotFoundException('Video interview not found');

    return {
      ...interview,
      roomUrl: interview.roomName,
      interviewerSignalToken: computeVideoInterviewerToken(
        interview.id,
        interview.roomName,
      ),
    };
  }

  async getByToken(token: string) {
    const interview = await this.prisma.videoInterview.findFirst({
      where: { candidateAccessToken: token },
      select: {
        id: true,
        roomName: true,
        scheduledAt: true,
        status: true,
        candidateProfile: { select: { name: true } },
      },
    });
    if (!interview) throw new NotFoundException('Interview not found');
    if (interview.status === 'COMPLETED' || interview.status === 'CANCELLED') {
      throw new BadRequestException('Interview is no longer active');
    }

    return {
      ...interview,
      roomUrl: interview.roomName,
    };
  }

  async start(id: string, orgId: string) {
    const interview = await this.prisma.videoInterview.findFirst({
      where: { id, orgId },
    });
    if (!interview) throw new NotFoundException('Interview not found');

    return this.prisma.videoInterview.update({
      where: { id },
      data: { status: 'IN_PROGRESS', startedAt: new Date() },
    });
  }

  async end(id: string, orgId: string) {
    const interview = await this.prisma.videoInterview.findFirst({
      where: { id, orgId, status: { in: ['IN_PROGRESS', 'SCHEDULED'] } },
    });
    if (!interview) throw new BadRequestException('No active or scheduled interview found');

    const durationSeconds = interview.startedAt
      ? Math.round((Date.now() - interview.startedAt.getTime()) / 1000)
      : null;

    return this.prisma.videoInterview.update({
      where: { id },
      data: {
        status: 'COMPLETED',
        endedAt: new Date(),
        durationSeconds,
      },
    });
  }

  async submitFeedback(
    id: string,
    orgId: string,
    feedback: {
      technicalScore?: number;
      communicationScore?: number;
      cultureFitScore?: number;
      leadershipScore?: number;
      overallRating?: number;
      recommendation?: string;
      notes?: string;
      strengths?: string;
      weaknesses?: string;
    },
  ) {
    const interview = await this.prisma.videoInterview.findFirst({
      where: { id, orgId },
    });
    if (!interview) throw new NotFoundException('Interview not found');

    return this.prisma.videoInterview.update({
      where: { id },
      data: feedback,
      include: {
        candidateProfile: { select: { id: true, name: true, email: true } },
        interviewer: { select: { id: true, name: true } },
      },
    });
  }

  async cancel(id: string, orgId: string) {
    const interview = await this.prisma.videoInterview.findFirst({
      where: { id, orgId },
      include: {
        candidateProfile: { select: { name: true, email: true } },
        interviewer: { select: { name: true, email: true, isActive: true } },
        mandate: { select: { title: true } },
      },
    });
    if (!interview) throw new NotFoundException('Interview not found');
    if (interview.status === 'COMPLETED') {
      throw new BadRequestException('Cannot cancel a completed interview');
    }
    if (interview.status === 'CANCELLED') {
      return interview;
    }

    const updated = await this.prisma.videoInterview.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });

    if (this.emailService) {
      const roleLabel = interview.mandate?.title || 'your scheduled role';
      const whenText = this.formatIstDateTime(interview.scheduledAt);

      if (isDeliverableEmail(interview.candidateProfile?.email)) {
        Promise.resolve(
          this.emailService.sendNotificationEmail(
            interview.candidateProfile.email,
            `Video Interview Cancelled: ${roleLabel}`,
            `Hi ${interview.candidateProfile.name || 'there'}, the video interview for ${roleLabel} scheduled for ${whenText} has been cancelled. The hiring team will reach out if it needs to be rescheduled.`,
          ),
        ).catch((err) =>
          this.logger.warn(
            `Failed to send cancellation email to candidate for ${id}: ${err?.message || err}`,
          ),
        );
      }

      if (
        interview.interviewer?.isActive !== false &&
        isDeliverableEmail(interview.interviewer?.email)
      ) {
        Promise.resolve(
          this.emailService.sendNotificationEmail(
            interview.interviewer.email,
            `Interview Cancelled: ${interview.candidateProfile?.name || 'Candidate'} — ${roleLabel}`,
            `Hi ${interview.interviewer.name || 'there'}, the video interview with ${interview.candidateProfile?.name || 'the candidate'} for ${roleLabel} scheduled for ${whenText} has been cancelled.`,
          ),
        ).catch((err) =>
          this.logger.warn(
            `Failed to send cancellation email to interviewer for ${id}: ${err?.message || err}`,
          ),
        );
      }
    }

    return updated;
  }
}

