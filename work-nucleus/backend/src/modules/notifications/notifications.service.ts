import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../email/email.service';

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  entityType?: string | null;
  entityId?: string | null;
  actionUrl?: string | null;
  createdAt: Date;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  // In-memory read tracking for virtual role items (recruiter / candidate)
  private readonly readItemIds = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
  ) {}

  async create(data: {
    userId: string;
    orgId: string;
    type: string;
    title: string;
    body: string;
    entityType?: string;
    entityId?: string;
    actionUrl?: string;
    toEmail?: string;
  }) {
    let notification: any = null;

    // Finding F-12 fix: Check if userId is a valid User in the users table
    const user = await this.prisma.user
      .findUnique({
        where: { id: data.userId },
        select: { id: true, email: true },
      })
      .catch(() => null);

    if (user) {
      try {
        notification = await this.prisma.notification.create({
          data: {
            userId: user.id,
            orgId: data.orgId,
            type: data.type,
            title: data.title,
            body: data.body,
            entityType: data.entityType,
            entityId: data.entityId,
            actionUrl: data.actionUrl,
          },
        });
      } catch (err: any) {
        this.logger.error(`Failed to insert notification row: ${err.message}`);
      }

      const emailToSend = user.email || data.toEmail;
      if (emailToSend) {
        this.emailService
          .sendNotificationEmail(
            emailToSend,
            data.title,
            data.body,
            data.actionUrl,
          )
          .catch((err) => {
            this.logger.error(
              `Email dispatch failed for ${emailToSend}: ${err.message}`,
            );
          });
      }
    } else {
      this.logger.log(
        `Principal-agnostic event for ${data.userId}: [${data.type}] ${data.title}`,
      );
      if (data.toEmail) {
        this.emailService
          .sendNotificationEmail(
            data.toEmail,
            data.title,
            data.body,
            data.actionUrl,
          )
          .catch(() => null);
      }
    }

    return (
      notification || {
        id: `virtual-${Date.now()}`,
        read: false,
        createdAt: new Date(),
        ...data,
      }
    );
  }

  async findAll(
    user: any,
    opts: {
      page?: number;
      limit?: number;
      unreadOnly?: boolean;
      type?: string;
    } = {},
  ) {
    const { page = 1, limit = 20, unreadOnly = false, type } = opts;
    const userType =
      user?.userType || (user?.orgId ? 'COMPANY_USER' : 'RECRUITER');

    // ── 1. Company User Notifications (from Database) ─────────
    if (userType === 'COMPANY_USER' || userType === 'COMPANY_ADMIN') {
      const where: any = { userId: user.id };
      if (user.orgId) where.orgId = user.orgId;
      if (unreadOnly) where.read = false;

      if (type && type !== 'ALL') {
        const cat = type.toUpperCase();
        if (cat === 'REFERRALS' || cat === 'REFERRAL' || cat === 'CONSENTS' || cat === 'CONSENT') {
          where.OR = [
            { type: { contains: 'REFERRAL', mode: 'insensitive' } },
            { type: { contains: 'CONSENT', mode: 'insensitive' } },
            { entityType: 'REFERRAL' },
          ];
        } else if (cat === 'MANDATES' || cat === 'MANDATE' || cat === 'PIPELINE') {
          where.OR = [
            { type: { contains: 'MANDATE', mode: 'insensitive' } },
            { type: { contains: 'PIPELINE', mode: 'insensitive' } },
            { type: { contains: 'DECISION', mode: 'insensitive' } },
            { type: { contains: 'OFFER', mode: 'insensitive' } },
            { entityType: 'MANDATE' },
            { entityType: 'APPLICATION' },
          ];
        } else if (cat === 'REWARDS' || cat === 'REWARD') {
          where.OR = [
            { type: { contains: 'REWARD', mode: 'insensitive' } },
            { entityType: 'REWARD' },
          ];
        } else {
          where.type = { contains: type, mode: 'insensitive' };
        }
      }

      const [data, total] = await Promise.all([
        this.prisma.notification.findMany({
          where,
          skip: (page - 1) * limit,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.notification.count({ where }),
      ]);

      return {
        data,
        meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      };
    }

    // ── 2. Recruiter Notifications (Live Marketplace Events) ──
    if (userType === 'RECRUITER') {
      const recruiterId = user.id;
      const items: NotificationItem[] = [];

      // Query recruiter's referrals with mandate & candidate profile
      const referrals = await this.prisma.referral.findMany({
        where: { recruiterId },
        include: {
          mandate: {
            select: {
              id: true,
              title: true,
              organization: { select: { name: true } },
            },
          },
          candidateProfile: { select: { name: true } },
          reward: true,
        },
        orderBy: { updatedAt: 'desc' },
        take: 30,
      });

      for (const ref of referrals) {
        const cName = ref.candidateProfile?.name || 'Candidate';
        const mTitle = ref.mandate?.title || 'Mandate';
        const orgName = ref.mandate?.organization?.name || 'Company';

        if (ref.status === 'ACTIVATED' || ref.status === 'CANDIDATE_ACCEPTED') {
          items.push({
            id: `ref-consent-${ref.id}`,
            type: 'REFERRAL',
            title: `Candidate Consented: ${cName}`,
            body: `${cName} accepted your referral invite for ${mTitle} at ${orgName}.`,
            read: this.readItemIds.has(`ref-consent-${ref.id}`),
            entityType: 'REFERRAL',
            entityId: ref.id,
            actionUrl: '/recruiter/referrals',
            createdAt: ref.activatedAt || ref.updatedAt,
          });
        } else if (ref.status === 'CANDIDATE_DECLINED') {
          items.push({
            id: `ref-decline-${ref.id}`,
            type: 'REFERRAL',
            title: `Consent Declined: ${cName}`,
            body: `${cName} declined the referral request for ${mTitle}.`,
            read: this.readItemIds.has(`ref-decline-${ref.id}`),
            entityType: 'REFERRAL',
            entityId: ref.id,
            actionUrl: '/recruiter/referrals',
            createdAt: ref.updatedAt,
          });
        }

        // Reward tracking events
        if (ref.reward) {
          const rStatus = ref.reward.status;
          const rAmount = ref.reward.rewardAmount
            ? Number(ref.reward.rewardAmount).toLocaleString('en-IN')
            : '0';
          if (
            rStatus === 'APPROVED' ||
            rStatus === 'ELIGIBLE' ||
            rStatus === 'PAID'
          ) {
            items.push({
              id: `rew-${ref.reward.id}`,
              type: 'REWARD',
              title: `Reward ${rStatus.replace('_', ' ')}: ₹${rAmount}`,
              body: `Reward for placing ${cName} on ${mTitle} is now ${rStatus}.`,
              read: this.readItemIds.has(`rew-${ref.reward.id}`),
              entityType: 'REWARD',
              entityId: ref.reward.id,
              actionUrl: '/recruiter/earnings',
              createdAt: ref.reward.updatedAt,
            });
          }
        }
      }

      // Claim scope expiring alerts
      const expiringScopes = await this.prisma.claimScope.findMany({
        where: {
          ownedByRecruiterId: recruiterId,
          ownershipExpiresAt: { gt: new Date() },
        },
        include: {
          referral: {
            include: {
              mandate: { select: { title: true } },
              candidateProfile: { select: { name: true } },
            },
          },
        },
        take: 10,
      });

      for (const scope of expiringScopes) {
        const hoursLeft = Math.round(
          (scope.ownershipExpiresAt.getTime() - Date.now()) / (1000 * 60 * 60),
        );
        if (hoursLeft <= 12) {
          const cName = scope.referral?.candidateProfile?.name || 'Candidate';
          const mTitle = scope.referral?.mandate?.title || 'Mandate';
          items.push({
            id: `scope-exp-${scope.id}`,
            type: 'CLAIM',
            title: 'Claim Scope Expiring',
            body: `Exclusivity lock on ${cName} for ${mTitle} expires in ${hoursLeft} hours.`,
            read: this.readItemIds.has(`scope-exp-${scope.id}`),
            entityType: 'CLAIM_SCOPE',
            entityId: scope.id,
            actionUrl: '/recruiter/referrals',
            createdAt: scope.createdAt,
          });
        }
      }

      return this.filterAndPaginateVirtualItems(items, {
        page,
        limit,
        unreadOnly,
        type,
      });
    }

    // ── 3. Candidate Notifications (Consents, Pipeline, Decisions, Offers, Joining, Assessments, BGV) ──
    if (userType === 'CANDIDATE') {
      const items = await this.buildCandidateNotifications(user);
      return this.filterAndPaginateVirtualItems(items, {
        page,
        limit,
        unreadOnly,
        type,
      });
    }

    return { data: [], meta: { total: 0, page: 1, limit: 20, totalPages: 0 } };
  }

  private matchesNotificationCategory(itemType: string, category?: string): boolean {
    if (!category || category.toUpperCase() === 'ALL') return true;
    const t = (itemType || '').toUpperCase();
    const cat = category.toUpperCase();

    if (
      cat === 'REFERRALS' ||
      cat === 'REFERRAL' ||
      cat === 'CONSENTS' ||
      cat === 'CONSENT'
    ) {
      return t.includes('REFERRAL') || t.includes('CONSENT') || t === 'CLAIM';
    }
    if (cat === 'MANDATES' || cat === 'MANDATE' || cat === 'PIPELINE') {
      return [
        'MANDATE',
        'PIPELINE',
        'STAGE',
        'DECISION',
        'OFFER',
        'ASSESSMENT',
        'JOINING',
        'BGV',
      ].some((kw) => t.includes(kw));
    }
    if (cat === 'REWARDS' || cat === 'REWARD') {
      return t.includes('REWARD');
    }
    return t === cat || t.includes(cat);
  }

  private filterAndPaginateVirtualItems(
    items: NotificationItem[],
    opts: { page: number; limit: number; unreadOnly: boolean; type?: string },
  ) {
    let filtered = [...items].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
    if (opts.unreadOnly) {
      filtered = filtered.filter((item) => !item.read);
    }
    if (opts.type && opts.type !== 'ALL') {
      filtered = filtered.filter((item) =>
        this.matchesNotificationCategory(item.type, opts.type),
      );
    }
    const total = filtered.length;
    const data = filtered.slice(
      (opts.page - 1) * opts.limit,
      opts.page * opts.limit,
    );
    return {
      data,
      meta: {
        total,
        page: opts.page,
        limit: opts.limit,
        totalPages: Math.ceil(total / opts.limit),
      },
    };
  }

  private formatStatusLabel(status?: string | null): string {
    return (status || '')
      .toLowerCase()
      .split('_')
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }

  private async resolveCandidateIdentity(user: any): Promise<{
    candidateIds: string[];
    candidateEmails: string[];
  }> {
    const idSet = new Set<string>();
    const emailSet = new Set<string>();

    if (user?.id) idSet.add(user.id);
    const rawEmail =
      typeof user?.email === 'string' ? user.email.toLowerCase().trim() : '';
    if (rawEmail && !rawEmail.includes('@placeholder.com')) {
      emailSet.add(rawEmail);
    }

    const demoEmailEnv = process.env.DEMO_EMAIL?.trim().toLowerCase();
    const isDemo = Boolean(
      user?.isDemoAccount || (demoEmailEnv && rawEmail === demoEmailEnv),
    );

    const orClauses: any[] = [];
    if (user?.id) orClauses.push({ id: user.id });
    if (rawEmail && !rawEmail.includes('@placeholder.com')) {
      orClauses.push({ email: { equals: rawEmail, mode: 'insensitive' } });
    }
    if (isDemo) orClauses.push({ isDemoAccount: true });

    if (orClauses.length > 0 && this.prisma.candidateProfile?.findMany) {
      const profiles = await this.prisma.candidateProfile
        .findMany({
          where: { OR: orClauses },
          select: { id: true, email: true },
        })
        .catch(() => []);
      for (const p of profiles || []) {
        if (p?.id) idSet.add(p.id);
        const em = typeof p?.email === 'string' ? p.email.toLowerCase().trim() : '';
        if (em && !em.includes('@placeholder.com')) {
          emailSet.add(em);
        }
      }
    }

    return {
      candidateIds: Array.from(idSet),
      candidateEmails: Array.from(emailSet),
    };
  }

  private async buildCandidateNotifications(user: any): Promise<NotificationItem[]> {
    const items: NotificationItem[] = [];
    const { candidateIds, candidateEmails } =
      await this.resolveCandidateIdentity(user);

    const appOrClauses: any[] = [];
    if (candidateIds.length > 0) {
      appOrClauses.push({ candidateProfileId: { in: candidateIds } });
    }
    if (candidateEmails.length > 0) {
      for (const email of candidateEmails) {
        appOrClauses.push({
          candidate: { email: { equals: email, mode: 'insensitive' } },
        });
      }
    }

    const [consents, applications, referrals] = await Promise.all([
      candidateIds.length > 0 && this.prisma.candidateConsent?.findMany
        ? this.prisma.candidateConsent
            .findMany({
              where: { candidateProfileId: { in: candidateIds } },
              include: {
                referral: {
                  include: {
                    mandate: {
                      select: {
                        title: true,
                        organization: { select: { name: true } },
                      },
                    },
                    recruiter: { select: { name: true } },
                  },
                },
              },
              orderBy: { requestedAt: 'desc' },
              take: 25,
            })
            .catch(() => [])
        : Promise.resolve([]),
      appOrClauses.length > 0 && this.prisma.candidateApplication?.findMany
        ? this.prisma.candidateApplication
            .findMany({
              where: { OR: appOrClauses },
              include: {
                mandate: {
                  select: {
                    id: true,
                    title: true,
                    organization: { select: { name: true } },
                  },
                },
                hiringPlan: {
                  select: {
                    id: true,
                    title: true,
                    designation: true,
                    organization: { select: { name: true } },
                  },
                },
                candidate: {
                  select: {
                    id: true,
                    bgvProfiles: {
                      select: {
                        id: true,
                        status: true,
                        consentToken: true,
                        createdAt: true,
                        updatedAt: true,
                      },
                    },
                  },
                },
                currentStage: {
                  select: { id: true, name: true, stageType: true, stageOrder: true },
                },
                stageHistory: {
                  include: {
                    stage: {
                      select: { id: true, name: true, stageType: true, stageOrder: true },
                    },
                  },
                  orderBy: { enteredAt: 'asc' },
                },
                decision: {
                  select: {
                    id: true,
                    decision: true,
                    offerDesignation: true,
                    joiningDate: true,
                    createdAt: true,
                  },
                },
                offer: {
                  select: {
                    id: true,
                    status: true,
                    candidateToken: true,
                    expiresAt: true,
                    acceptedAt: true,
                    declinedAt: true,
                    createdAt: true,
                    updatedAt: true,
                    joining: {
                      select: {
                        id: true,
                        status: true,
                        candidateToken: true,
                        joinDate: true,
                        createdAt: true,
                        updatedAt: true,
                      },
                    },
                    bgvProfile: {
                      select: {
                        id: true,
                        status: true,
                        consentToken: true,
                        createdAt: true,
                        updatedAt: true,
                      },
                    },
                  },
                },
              },
              orderBy: { stageEnteredAt: 'desc' },
              take: 30,
            })
            .catch(() => [])
        : Promise.resolve([]),
      candidateIds.length > 0 && this.prisma.referral?.findMany
        ? this.prisma.referral
            .findMany({
              where: { candidateProfileId: { in: candidateIds } },
              include: {
                mandate: {
                  select: {
                    id: true,
                    title: true,
                    organization: { select: { name: true } },
                  },
                },
                recruiter: { select: { name: true } },
              },
              orderBy: { updatedAt: 'desc' },
              take: 25,
            })
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    const pushItem = (item: Omit<NotificationItem, 'read'>) => {
      items.push({
        ...item,
        read: this.readItemIds.has(item.id),
      });
    };

    for (const c of consents || []) {
      const recName = c.referral?.recruiter?.name || 'A recruiter';
      const mTitle = c.referral?.mandate?.title || 'Open Mandate';
      const orgName = c.referral?.mandate?.organization?.name || 'Company';

      if (c.status === 'PENDING') {
        pushItem({
          id: `cand-consent-${c.id}`,
          type: 'CONSENT',
          title: `Referral Invitation: ${mTitle}`,
          body: `${recName} referred you to ${mTitle} at ${orgName}. Review details and consent.`,
          entityType: 'CONSENT',
          entityId: c.id,
          actionUrl: '/candidate/referrals',
          createdAt: c.requestedAt,
        });
      } else if (c.status === 'ACCEPTED') {
        pushItem({
          id: `cand-consent-accepted-${c.id}`,
          type: 'REFERRAL',
          title: `Referral Accepted: ${mTitle}`,
          body: `You accepted ${recName}'s referral for ${mTitle} at ${orgName}.`,
          entityType: 'REFERRAL',
          entityId: c.referralId,
          actionUrl: '/candidate/applications',
          createdAt: c.respondedAt || c.requestedAt,
        });
      } else if (c.status === 'DECLINED') {
        pushItem({
          id: `cand-consent-declined-${c.id}`,
          type: 'REFERRAL',
          title: `Referral Declined: ${mTitle}`,
          body: `You declined the referral invitation for ${mTitle} at ${orgName}.`,
          entityType: 'REFERRAL',
          entityId: c.referralId,
          actionUrl: '/candidate/referrals',
          createdAt: c.respondedAt || c.requestedAt,
        });
      }
    }

    const coveredReferralIds = new Set<string>();
    const applicationIds: string[] = [];
    const seenBgvIds = new Set<string>();

    for (const app of applications || []) {
      if (app?.id) applicationIds.push(app.id);
      if (app?.referralId) coveredReferralIds.add(app.referralId);

      const roleTitle =
        app.mandate?.title ||
        app.hiringPlan?.designation ||
        app.hiringPlan?.title ||
        'Role';
      const orgName =
        app.mandate?.organization?.name ||
        app.hiringPlan?.organization?.name ||
        'Company';

      const history = Array.isArray(app.stageHistory) ? app.stageHistory : [];
      if (history.length === 0) {
        pushItem({
          id: `cand-app-${app.id}`,
          type: 'PIPELINE',
          title: app.referralId
            ? `Referral in Pipeline: ${roleTitle}`
            : `Application Submitted: ${roleTitle}`,
          body: `Your application for ${roleTitle} at ${orgName} is active${
            app.currentStage?.name ? ` in the ${app.currentStage.name} stage` : ''
          }.`,
          entityType: 'APPLICATION',
          entityId: app.id,
          actionUrl: '/candidate/applications',
          createdAt: app.stageEnteredAt || app.appliedAt || new Date(),
        });
      } else {
        history.forEach((hist: any, idx: number) => {
          const stageName = hist?.stage?.name || 'Next Stage';
          const stageOrder = hist?.stage?.stageOrder ?? idx + 1;
          const isInitialStage = idx === 0 && stageOrder <= 1;
          pushItem({
            id: `cand-stage-${hist.id}`,
            type: 'PIPELINE',
            title: isInitialStage
              ? `Application Entered Pipeline: ${roleTitle}`
              : `Moved to ${stageName}: ${roleTitle}`,
            body: isInitialStage
              ? `Your application for ${roleTitle} at ${orgName} entered the ${stageName} stage.`
              : `Your application for ${roleTitle} at ${orgName} advanced to ${stageName}.`,
            entityType: 'APPLICATION',
            entityId: app.id,
            actionUrl: '/candidate/applications',
            createdAt: hist.enteredAt || app.stageEnteredAt || app.appliedAt,
          });
        });
      }

      const decisionType =
        app.decision?.decision ||
        (app.status === 'SELECTED' || app.status === 'REJECTED'
          ? app.status
          : null);
      const decisionAt =
        app.decision?.createdAt ||
        app.completedAt ||
        app.stageEnteredAt ||
        app.appliedAt;

      if (decisionType === 'SELECTED') {
        const selectedRole = app.decision?.offerDesignation || roleTitle;
        pushItem({
          id: `cand-decision-${app.decision?.id || app.id}-selected`,
          type: 'DECISION',
          title: `Selected for ${selectedRole}!`,
          body: `Congratulations! ${orgName} has selected you for ${selectedRole}.${
            app.offer?.candidateToken
              ? ' Review your offer details.'
              : ' Check your applications for next steps.'
          }`,
          entityType: 'APPLICATION',
          entityId: app.id,
          actionUrl: app.offer?.candidateToken
            ? `/offer/${app.offer.candidateToken}`
            : '/candidate/applications',
          createdAt: decisionAt,
        });
      } else if (decisionType === 'REJECTED') {
        pushItem({
          id: `cand-decision-${app.decision?.id || app.id}-rejected`,
          type: 'DECISION',
          title: `Application Update: ${roleTitle}`,
          body: `${orgName} is not moving forward with your application for ${roleTitle} at this time.`,
          entityType: 'APPLICATION',
          entityId: app.id,
          actionUrl: '/candidate/applications',
          createdAt: decisionAt,
        });
      }

      if (
        app.offer &&
        ['SENT', 'VIEWED', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'REVOKED'].includes(
          app.offer.status,
        )
      ) {
        const offer = app.offer;
        const offerUrl = offer.candidateToken
          ? `/offer/${offer.candidateToken}`
          : '/candidate/applications';

        if (offer.status === 'SENT' || offer.status === 'VIEWED') {
          pushItem({
            id: `cand-offer-sent-${offer.id}`,
            type: 'OFFER',
            title: `Offer Letter Ready: ${roleTitle}`,
            body: `${orgName} sent you an offer letter for ${roleTitle}. Review compensation details and respond online.`,
            entityType: 'OFFER',
            entityId: offer.id,
            actionUrl: offerUrl,
            createdAt: offer.updatedAt || offer.createdAt,
          });
        } else if (offer.status === 'ACCEPTED') {
          pushItem({
            id: `cand-offer-accepted-${offer.id}`,
            type: 'OFFER',
            title: `Offer Accepted: ${roleTitle}`,
            body: `You accepted the employment offer for ${roleTitle} at ${orgName}.`,
            entityType: 'OFFER',
            entityId: offer.id,
            actionUrl: offer.joining?.candidateToken
              ? `/joining/${offer.joining.candidateToken}`
              : offerUrl,
            createdAt: offer.acceptedAt || offer.updatedAt || offer.createdAt,
          });
        } else if (offer.status === 'DECLINED') {
          pushItem({
            id: `cand-offer-declined-${offer.id}`,
            type: 'OFFER',
            title: `Offer Declined: ${roleTitle}`,
            body: `You declined the offer for ${roleTitle} at ${orgName}.`,
            entityType: 'OFFER',
            entityId: offer.id,
            actionUrl: '/candidate/applications',
            createdAt: offer.declinedAt || offer.updatedAt || offer.createdAt,
          });
        } else {
          const statusWord =
            offer.status === 'EXPIRED' ? 'Expired' : 'Withdrawn';
          pushItem({
            id: `cand-offer-${offer.status.toLowerCase()}-${offer.id}`,
            type: 'OFFER',
            title: `Offer ${statusWord}: ${roleTitle}`,
            body: `Your offer for ${roleTitle} at ${orgName} is now ${statusWord.toLowerCase()}.`,
            entityType: 'OFFER',
            entityId: offer.id,
            actionUrl: '/candidate/applications',
            createdAt: offer.updatedAt || offer.createdAt,
          });
        }

        if (offer.joining && offer.joining.status !== 'CANCELLED') {
          const j = offer.joining;
          const isReady =
            j.status === 'READY_TO_JOIN' || j.status === 'JOINED';
          pushItem({
            id: `cand-joining-${j.id}-${j.status}`,
            type: 'JOINING',
            title:
              j.status === 'JOINED'
                ? `Welcome Aboard: ${roleTitle}`
                : isReady
                  ? `Onboarding Approved: ${roleTitle}`
                  : `Joining Checklist Ready: ${roleTitle}`,
            body:
              j.status === 'JOINED'
                ? `Your joining at ${orgName} is marked completed.`
                : isReady
                  ? `All onboarding documents for ${roleTitle} at ${orgName} have been verified.`
                  : `Complete your joining tasks and document uploads for ${roleTitle} at ${orgName}.`,
            entityType: 'JOINING',
            entityId: j.id,
            actionUrl: j.candidateToken
              ? `/joining/${j.candidateToken}`
              : '/candidate/applications',
            createdAt: j.updatedAt || j.createdAt,
          });
        }
      }

      const bgvProfiles = [
        ...(app.offer?.bgvProfile ? [app.offer.bgvProfile] : []),
        ...(Array.isArray(app.candidate?.bgvProfiles)
          ? app.candidate.bgvProfiles
          : []),
      ];
      for (const bgv of bgvProfiles) {
        if (!bgv?.id || seenBgvIds.has(bgv.id) || bgv.status === 'NOT_STARTED') {
          continue;
        }
        seenBgvIds.add(bgv.id);
        const needsConsent = bgv.status === 'CONSENT_PENDING';
        const statusLabel = this.formatStatusLabel(bgv.status);
        pushItem({
          id: `cand-bgv-${bgv.id}-${bgv.status}`,
          type: 'BGV',
          title: needsConsent
            ? `Background Verification Consent Needed: ${roleTitle}`
            : `Background Verification ${statusLabel}: ${roleTitle}`,
          body: needsConsent
            ? `${orgName} initiated background verification. Provide consent to proceed.`
            : `Your background verification for ${orgName} is currently ${statusLabel.toLowerCase()}.`,
          entityType: 'BGV',
          entityId: bgv.id,
          actionUrl:
            needsConsent && bgv.consentToken
              ? `/bgv/consent/${bgv.consentToken}`
              : '/candidate/applications',
          createdAt: bgv.updatedAt || bgv.createdAt,
        });
      }
    }

    for (const ref of referrals || []) {
      if (coveredReferralIds.has(ref.id)) continue;
      if (
        ![
          'UNDER_REVIEW',
          'SHORTLISTED',
          'INTERVIEW',
          'SELECTED',
          'REJECTED',
          'HIRED',
        ].includes(ref.status)
      ) {
        continue;
      }
      const mTitle = ref.mandate?.title || 'Open Mandate';
      const orgName = ref.mandate?.organization?.name || 'Company';
      const statusLabel = this.formatStatusLabel(ref.status);
      const isDecision =
        ref.status === 'SELECTED' ||
        ref.status === 'REJECTED' ||
        ref.status === 'HIRED';
      pushItem({
        id: `cand-ref-status-${ref.id}-${ref.status}`,
        type: isDecision ? 'DECISION' : 'PIPELINE',
        title:
          ref.status === 'SELECTED' || ref.status === 'HIRED'
            ? `Selected for ${mTitle}!`
            : `${statusLabel}: ${mTitle}`,
        body:
          ref.status === 'REJECTED'
            ? `${orgName} is not moving forward with your referral for ${mTitle} at this time.`
            : `Your candidacy for ${mTitle} at ${orgName} moved to ${statusLabel}.`,
        entityType: 'REFERRAL',
        entityId: ref.id,
        actionUrl: '/candidate/applications',
        createdAt: ref.updatedAt || ref.createdAt,
      });
    }

    const attemptOrClauses: any[] = [];
    if (candidateIds.length > 0) {
      attemptOrClauses.push({ candidateId: { in: candidateIds } });
    }
    if (applicationIds.length > 0) {
      attemptOrClauses.push({ applicationId: { in: applicationIds } });
    }
    if (attemptOrClauses.length > 0 && this.prisma.assessmentAttempt?.findMany) {
      const attempts = await this.prisma.assessmentAttempt
        .findMany({
          where: { OR: attemptOrClauses },
          include: {
            assessment: { select: { id: true, title: true, type: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 20,
        })
        .catch(() => []);

      for (const attempt of attempts || []) {
        const aTitle = attempt.assessment?.title || 'Hiring Assessment';
        if (
          attempt.status === 'NOT_STARTED' ||
          attempt.status === 'IN_PROGRESS'
        ) {
          pushItem({
            id: `cand-assess-invite-${attempt.id}`,
            type: 'ASSESSMENT',
            title: `Assessment Assigned: ${aTitle}`,
            body:
              attempt.status === 'IN_PROGRESS'
                ? `Resume your in-progress ${aTitle}.`
                : `You have been invited to complete ${aTitle}.`,
            entityType: 'ASSESSMENT',
            entityId: attempt.id,
            actionUrl: attempt.accessToken
              ? `/assessment/${attempt.accessToken}`
              : '/candidate/applications',
            createdAt: attempt.startedAt || attempt.createdAt,
          });
        } else if (attempt.status === 'COMPLETED') {
          pushItem({
            id: `cand-assess-done-${attempt.id}`,
            type: 'ASSESSMENT',
            title: `Assessment Submitted: ${aTitle}`,
            body: `Your submission for ${aTitle} has been recorded (${Math.round(Number(attempt.percentage ?? 0))}% score).`,
            entityType: 'ASSESSMENT',
            entityId: attempt.id,
            actionUrl: '/candidate/applications',
            createdAt: attempt.completedAt || attempt.updatedAt,
          });
        }
      }
    }

    return items;
  }

  async getUnreadCount(user: any) {
    const res = await this.findAll(user, { unreadOnly: true, limit: 1 });
    return { unreadCount: res.meta.total };
  }

  async markAsRead(user: any, ids: string[]) {
    if (user?.orgId && user?.id) {
      await this.prisma.notification.updateMany({
        where: { id: { in: ids }, userId: user.id },
        data: { read: true },
      });
    }
    if (this.readItemIds.size > 10000) {
      this.readItemIds.clear();
    }
    for (const id of ids) {
      this.readItemIds.add(id);
    }
    return { success: true };
  }

  async markAllRead(user: any) {
    if (user?.orgId && user?.id) {
      await this.prisma.notification.updateMany({
        where: { userId: user.id, read: false },
        data: { read: true },
      });
    }
    if (this.readItemIds.size > 10000) {
      this.readItemIds.clear();
    }
    const unread = await this.findAll(user, { unreadOnly: true, limit: 100 });
    for (const item of unread.data) {
      this.readItemIds.add(item.id);
    }
    return { success: true };
  }
}
