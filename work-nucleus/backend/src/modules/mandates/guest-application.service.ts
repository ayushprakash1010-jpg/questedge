import {
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CLAIM_REFERRAL_INCLUDE,
  claimForDirectApplication,
  isClaimInForce,
  isOwnApplicationClaim,
} from '../../common/claim-scope';
import {
  hashGuestConfirmToken,
  newGuestConfirmation,
  releaseGuestResume,
} from '../../common/guest-application';
import {
  MANDATE_PUBLIC_EMPLOYER_SELECT,
  resolvePublicEmployer,
} from '../../common/organization-profile';
import { EmailService } from '../comms/email.service';

export type GuestConfirmationStatus = 'PENDING' | 'CONFIRMED' | 'NOT_NEEDED';

export interface GuestConfirmation {
  status: GuestConfirmationStatus;
  roleTitle: string;
  companyName: string;
  message: string;
}

const CONFIRMATION_SELECT = {
  id: true,
  candidateId: true,
  candidateProfileId: true,
  mandateId: true,
  referralId: true,
  status: true,
  guestConfirmTokenHash: true,
  guestConfirmExpiresAt: true,
  guestConfirmProfileId: true,
  guestConfirmedAt: true,
  guestResumeUrl: true,
  mandate: {
    select: {
      id: true,
      orgId: true,
      title: true,
      ownershipPeriodDays: true,
      ...MANDATE_PUBLIC_EMPLOYER_SELECT,
    },
  },
  // Applications made through a published hiring plan have no job of their own
  hiringPlan: { select: { title: true, organization: { select: { name: true } } } },
} satisfies Prisma.CandidateApplicationSelect;

type PendingApplication = Prisma.CandidateApplicationGetPayload<{
  select: typeof CONFIRMATION_SELECT;
}>;

const MESSAGES: Record<GuestConfirmationStatus, string> = {
  PENDING: 'Confirm that you sent this application to add it to your account.',
  CONFIRMED: 'Your application is confirmed. Sign in to follow its progress.',
  NOT_NEEDED: 'This application no longer needs to be confirmed.',
};

function roleOf({ mandate, hiringPlan }: PendingApplication) {
  // The plan behind a job is internal and can name a client the job hides
  const [roleTitle, companyName] = mandate
    ? [mandate.title, resolvePublicEmployer(mandate as any)?.name]
    : [hiringPlan?.title, hiringPlan?.organization.name];
  return {
    roleTitle: roleTitle || 'this role',
    companyName: companyName || 'the hiring team',
  };
}

/**
 * Anyone can type any email into the public apply form. When that email belongs to an account, the
 * application is only added to it once the person opens the link we sent to that address.
 */
@Injectable()
export class GuestApplicationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
  ) {}

  async preview(token: string): Promise<GuestConfirmation> {
    const application = await this.findByToken(token);
    const status = this.statusOf(application);
    this.assertNotExpired(application, status);
    return this.describe(application, status);
  }

  /** Safe to repeat: a second click reports the same result and changes nothing. */
  async confirm(token: string): Promise<GuestConfirmation> {
    const application = await this.findByToken(token);
    const status = this.statusOf(application);
    this.assertNotExpired(application, status);
    if (status !== 'PENDING') return this.describe(application, status);

    const linked = await this.prisma
      .$transaction((tx) => this.linkToAccount(tx, application))
      .catch((err: any) => {
        // A scout or a second application claimed the job at the same moment
        if (err?.code === 'P2002') {
          throw new ConflictException('Something changed just now. Please try the link again.');
        }
        throw err;
      });
    if (linked) return this.describe(application, 'CONFIRMED');

    // Another click finished first, or the application was withdrawn in the meantime
    const latest = await this.findByToken(token);
    return this.describe(latest, this.statusOf(latest));
  }

  /** Replaces an expired link. The new one only ever goes to the account's own address. */
  async resend(token: string): Promise<{ message: string }> {
    const application = await this.findByToken(token);
    const status = this.statusOf(application);
    if (status !== 'PENDING') return { message: MESSAGES[status] };
    if (!this.isExpired(application)) {
      return { message: 'This link still works. Open it to confirm your application.' };
    }

    const profile = await this.prisma.candidateProfile.findFirst({
      where: { id: application.guestConfirmProfileId ?? '', isActive: true },
      select: { id: true, name: true, email: true },
    });
    if (!profile) throw new NotFoundException('This link is not valid.');

    const { guestConfirmTokenHash, guestConfirmExpiresAt } = application;
    const next = newGuestConfirmation(profile.id);
    const { count } = await this.prisma.candidateApplication.updateMany({
      where: { id: application.id, guestConfirmTokenHash },
      data: next.fields,
    });
    // Two clicks at once send one email
    if (count === 1) {
      const { roleTitle, companyName } = this.describe(application, status);
      const sent = await this.emailService.sendApplicationConfirmation({
        toEmail: profile.email,
        candidateName: profile.name,
        companyName,
        mandateTitle: roleTitle,
        confirmToken: next.token,
      });
      if (!sent) {
        // Keep the link they have, so they can ask again
        await this.prisma.candidateApplication.updateMany({
          where: { id: application.id, guestConfirmTokenHash: next.fields.guestConfirmTokenHash },
          data: { guestConfirmTokenHash, guestConfirmExpiresAt },
        });
        throw new ServiceUnavailableException(
          "We couldn't send the email just now. Please try again later.",
        );
      }
    }
    return { message: 'We sent a new link to your email address.' };
  }

  private async linkToAccount(
    tx: Prisma.TransactionClient,
    application: PendingApplication,
  ): Promise<boolean> {
    // The account may have been deleted since; then only the application itself is confirmed
    const profile = application.guestConfirmProfileId
      ? await tx.candidateProfile.findFirst({
          where: { id: application.guestConfirmProfileId, isActive: true },
          select: { id: true },
        })
      : null;

    // Taken first, so a second click waits here, changes nothing and reports the same result. The
    // checks below undo it by throwing.
    const { count } = await tx.candidateApplication.updateMany({
      where: {
        id: application.id,
        guestConfirmedAt: null,
        candidateProfileId: null,
        referralId: null,
        status: { not: 'WITHDRAWN' },
      },
      data: {
        guestConfirmedAt: new Date(),
        ...(profile ? { candidateProfileId: profile.id } : {}),
      },
    });
    if (count === 0) return false;

    if (profile && application.mandateId) {
      const claim = await tx.claimScope.findUnique({
        where: {
          candidateProfileId_mandateId: {
            candidateProfileId: profile.id,
            mandateId: application.mandateId,
          },
        },
        include: CLAIM_REFERRAL_INCLUDE,
      });
      if (isClaimInForce(claim)) {
        throw new ConflictException(
          isOwnApplicationClaim(claim)
            ? 'You have already applied for this role from your account, so there is nothing to confirm.'
            : 'A talent scout has already referred you for this role. Sign in and answer their request first. If you decline it, you can open this link again.',
        );
      }
    }

    await releaseGuestResume(tx, application);
    if (profile && application.mandate) {
      await claimForDirectApplication(tx, {
        candidateProfileId: profile.id,
        mandateId: application.mandate.id,
        orgId: application.mandate.orgId,
        ownershipPeriodDays: application.mandate.ownershipPeriodDays,
      });
    }
    return true;
  }

  private async findByToken(token: string): Promise<PendingApplication> {
    const clean = (token || '').trim();
    const application = /^[0-9a-f]{64}$/i.test(clean)
      ? await this.prisma.candidateApplication.findUnique({
          where: { guestConfirmTokenHash: hashGuestConfirmToken(clean.toLowerCase()) },
          select: CONFIRMATION_SELECT,
        })
      : null;
    if (!application) throw new NotFoundException('This link is not valid.');
    return application;
  }

  private statusOf(application: PendingApplication): GuestConfirmationStatus {
    if (application.guestConfirmedAt) return 'CONFIRMED';
    return application.candidateProfileId ||
      application.referralId ||
      application.status === 'WITHDRAWN'
      ? 'NOT_NEEDED'
      : 'PENDING';
  }

  private isExpired(application: PendingApplication): boolean {
    return (application.guestConfirmExpiresAt?.getTime() ?? 0) < Date.now();
  }

  private assertNotExpired(
    application: PendingApplication,
    status: GuestConfirmationStatus,
  ): void {
    if (status === 'PENDING' && this.isExpired(application)) {
      throw new GoneException(
        'This link has expired. The company still has your application. Ask for a new link to add it to your account.',
      );
    }
  }

  private describe(
    application: PendingApplication,
    status: GuestConfirmationStatus,
  ): GuestConfirmation {
    return {
      status,
      ...roleOf(application),
      message: MESSAGES[status],
    };
  }
}
