import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../email/email.service';

const READ_ALL_SENTINEL = '__ALL_BEFORE__';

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
  // In-memory fallback read tracking when DB read-state table/delegate is unavailable
  private readonly readItemIds = new Set<string>();
  private readonly readAllBeforeByPrincipal = new Map<string, Date>();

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

    // ── 2. Recruiter Notifications (Referrals, Rewards, Mandates, Direct Applications) ──
    if (userType === 'RECRUITER') {
      const principalKey = this.resolveVirtualPrincipalKey(user, userType);
      const rawItems = await this.buildRecruiterNotifications(user);
      const items = await this.applyVirtualReadState(principalKey, rawItems);
      return this.filterAndPaginateVirtualItems(items, {
        page,
        limit,
        unreadOnly,
        type,
      });
    }

    // ── 3. Candidate Notifications (Consents, Pipeline, Decisions, Offers, Joining, Assessments, BGV) ──
    if (userType === 'CANDIDATE') {
      const principalKey = this.resolveVirtualPrincipalKey(user, userType);
      const rawItems = await this.buildCandidateNotifications(user);
      const items = await this.applyVirtualReadState(principalKey, rawItems);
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

  private async resolveCandidateIdentity(
    user: any,
    includeUserIdAsCandidate = true,
  ): Promise<{
    candidateIds: string[];
    candidateEmails: string[];
  }> {
    const idSet = new Set<string>();
    const emailSet = new Set<string>();

    if (includeUserIdAsCandidate && user?.id) {
      idSet.add(user.id);
    }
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
    if (includeUserIdAsCandidate && user?.id) orClauses.push({ id: user.id });
    if (user?.auth0Sub) orClauses.push({ auth0Sub: user.auth0Sub });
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

  private resolveVirtualPrincipalKey(user: any, userType?: string): string {
    const role = (
      userType ||
      user?.userType ||
      (user?.orgId ? 'COMPANY_USER' : 'RECRUITER')
    )
      .toString()
      .toUpperCase();
    const rawEmail =
      typeof user?.email === 'string' && !user.email.includes('@placeholder.com')
        ? user.email.toLowerCase().trim()
        : '';
    const identifier = user?.id || user?.auth0Sub || rawEmail || 'anonymous';
    return `${role}:${identifier}`;
  }

  private async applyVirtualReadState(
    principalKey: string,
    items: NotificationItem[],
  ): Promise<NotificationItem[]> {
    const readIds = new Set<string>();
    let readAllBefore = this.readAllBeforeByPrincipal.get(principalKey) || null;

    for (const item of items) {
      if (this.readItemIds.has(`${principalKey}::${item.id}`)) {
        readIds.add(item.id);
      }
    }

    const delegate = (this.prisma as any).notificationReadState;
    if (delegate?.findMany) {
      const rows = await delegate
        .findMany({
          where: { principalKey },
          select: { itemId: true, readAt: true },
        })
        .catch(() => null);

      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (row.itemId === READ_ALL_SENTINEL && row.readAt) {
            const persistedAt = new Date(row.readAt);
            if (!readAllBefore || persistedAt > readAllBefore) {
              readAllBefore = persistedAt;
            }
          } else if (row.itemId) {
            readIds.add(row.itemId);
          }
        }
      }
    }

    return items.map((item) => {
      const createdMs = new Date(item.createdAt).getTime();
      const markedByWatermark = Boolean(
        readAllBefore &&
          Number.isFinite(createdMs) &&
          createdMs <= readAllBefore.getTime(),
      );
      return {
        ...item,
        read: item.read || readIds.has(item.id) || markedByWatermark,
      };
    });
  }

  private createItemPusher(items: NotificationItem[]) {
    return (item: Omit<NotificationItem, 'read'>) => {
      items.push({
        ...item,
        read: false,
      });
    };
  }

  private buildCandidateAppOrClauses(
    candidateIds: string[],
    candidateEmails: string[],
  ): any[] {
    const appOrClauses: any[] = [];
    if (candidateIds.length > 0) {
      appOrClauses.push({ candidateProfileId: { in: candidateIds } });
    }
    for (const email of candidateEmails) {
      appOrClauses.push({
        candidate: { email: { equals: email, mode: 'insensitive' } },
      });
    }
    return appOrClauses;
  }

  private getApplicationNotificationInclude() {
    return {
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
        orderBy: { enteredAt: 'asc' as const },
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
    };
  }

  private emitApplicationLifecycleNotifications(
    applications: any[],
    pushItem: (item: Omit<NotificationItem, 'read'>) => void,
    defaultAppsUrl: string,
    idPrefix: string,
  ): { coveredReferralIds: Set<string>; applicationIds: string[] } {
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
          id: `${idPrefix}-app-${app.id}`,
          type: 'PIPELINE',
          title: app.referralId
            ? `Referral in Pipeline: ${roleTitle}`
            : `Application Submitted: ${roleTitle}`,
          body: `Your application for ${roleTitle} at ${orgName} is active${
            app.currentStage?.name ? ` in the ${app.currentStage.name} stage` : ''
          }.`,
          entityType: 'APPLICATION',
          entityId: app.id,
          actionUrl: defaultAppsUrl,
          createdAt: app.stageEnteredAt || app.appliedAt || new Date(),
        });
      } else {
        history.forEach((hist: any, idx: number) => {
          const stageName = hist?.stage?.name || 'Next Stage';
          const stageOrder = hist?.stage?.stageOrder ?? idx + 1;
          const isInitialStage = idx === 0 && stageOrder <= 1;
          pushItem({
            id: `${idPrefix}-stage-${hist.id}`,
            type: 'PIPELINE',
            title: isInitialStage
              ? `Application Entered Pipeline: ${roleTitle}`
              : `Moved to ${stageName}: ${roleTitle}`,
            body: isInitialStage
              ? `Your application for ${roleTitle} at ${orgName} entered the ${stageName} stage.`
              : `Your application for ${roleTitle} at ${orgName} advanced to ${stageName}.`,
            entityType: 'APPLICATION',
            entityId: app.id,
            actionUrl: defaultAppsUrl,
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
          id: `${idPrefix}-decision-${app.decision?.id || app.id}-selected`,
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
            : defaultAppsUrl,
          createdAt: decisionAt,
        });
      } else if (decisionType === 'REJECTED') {
        pushItem({
          id: `${idPrefix}-decision-${app.decision?.id || app.id}-rejected`,
          type: 'DECISION',
          title: `Application Update: ${roleTitle}`,
          body: `${orgName} is not moving forward with your application for ${roleTitle} at this time.`,
          entityType: 'APPLICATION',
          entityId: app.id,
          actionUrl: defaultAppsUrl,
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
          : defaultAppsUrl;

        if (offer.status === 'SENT' || offer.status === 'VIEWED') {
          pushItem({
            id: `${idPrefix}-offer-sent-${offer.id}`,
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
            id: `${idPrefix}-offer-accepted-${offer.id}`,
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
            id: `${idPrefix}-offer-declined-${offer.id}`,
            type: 'OFFER',
            title: `Offer Declined: ${roleTitle}`,
            body: `You declined the offer for ${roleTitle} at ${orgName}.`,
            entityType: 'OFFER',
            entityId: offer.id,
            actionUrl: defaultAppsUrl,
            createdAt: offer.declinedAt || offer.updatedAt || offer.createdAt,
          });
        } else {
          const statusWord =
            offer.status === 'EXPIRED' ? 'Expired' : 'Withdrawn';
          pushItem({
            id: `${idPrefix}-offer-${offer.status.toLowerCase()}-${offer.id}`,
            type: 'OFFER',
            title: `Offer ${statusWord}: ${roleTitle}`,
            body: `Your offer for ${roleTitle} at ${orgName} is now ${statusWord.toLowerCase()}.`,
            entityType: 'OFFER',
            entityId: offer.id,
            actionUrl: defaultAppsUrl,
            createdAt: offer.updatedAt || offer.createdAt,
          });
        }

        if (offer.joining && offer.joining.status !== 'CANCELLED') {
          const j = offer.joining;
          const isReady =
            j.status === 'READY_TO_JOIN' || j.status === 'JOINED';
          pushItem({
            id: `${idPrefix}-joining-${j.id}-${j.status}`,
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
              : defaultAppsUrl,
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
          id: `${idPrefix}-bgv-${bgv.id}-${bgv.status}`,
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
              : defaultAppsUrl,
          createdAt: bgv.updatedAt || bgv.createdAt,
        });
      }
    }

    return { coveredReferralIds, applicationIds };
  }

  private async emitAssessmentNotifications(
    candidateIds: string[],
    applicationIds: string[],
    pushItem: (item: Omit<NotificationItem, 'read'>) => void,
    defaultAppsUrl: string,
    idPrefix: string,
  ) {
    const attemptOrClauses: any[] = [];
    if (candidateIds.length > 0) {
      attemptOrClauses.push({ candidateId: { in: candidateIds } });
    }
    if (applicationIds.length > 0) {
      attemptOrClauses.push({ applicationId: { in: applicationIds } });
    }
    if (attemptOrClauses.length === 0 || !this.prisma.assessmentAttempt?.findMany) {
      return;
    }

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
          id: `${idPrefix}-assess-invite-${attempt.id}`,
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
            : defaultAppsUrl,
          createdAt: attempt.startedAt || attempt.createdAt,
        });
      } else if (attempt.status === 'COMPLETED') {
        pushItem({
          id: `${idPrefix}-assess-done-${attempt.id}`,
          type: 'ASSESSMENT',
          title: `Assessment Submitted: ${aTitle}`,
          body: `Your submission for ${aTitle} has been recorded (${Math.round(Number(attempt.percentage ?? 0))}% score).`,
          entityType: 'ASSESSMENT',
          entityId: attempt.id,
          actionUrl: defaultAppsUrl,
          createdAt: attempt.completedAt || attempt.updatedAt,
        });
      }
    }
  }

  private async buildRecruiterNotifications(user: any): Promise<NotificationItem[]> {
    const recruiterId = user.id;
    const items: NotificationItem[] = [];
    const pushItem = this.createItemPusher(items);

    const { candidateIds, candidateEmails } =
      await this.resolveCandidateIdentity(user, false);
    const selfAppOrClauses = this.buildCandidateAppOrClauses(
      candidateIds,
      candidateEmails,
    );

    const [referrals, expiringScopes, participations, selfApplications] =
      await Promise.all([
        this.prisma.referral?.findMany
          ? this.prisma.referral
              .findMany({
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
                  consent: {
                    select: { status: true, respondedAt: true, requestedAt: true },
                  },
                },
                orderBy: { updatedAt: 'desc' },
                take: 30,
              })
              .catch(() => [])
          : Promise.resolve([]),
        this.prisma.claimScope?.findMany
          ? this.prisma.claimScope
              .findMany({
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
              })
              .catch(() => [])
          : Promise.resolve([]),
        this.prisma.mandateParticipation?.findMany
          ? this.prisma.mandateParticipation
              .findMany({
                where: { recruiterId, status: 'ACTIVE' },
                include: {
                  mandate: {
                    select: {
                      id: true,
                      title: true,
                      organization: { select: { name: true } },
                    },
                  },
                },
                orderBy: { joinedAt: 'desc' },
                take: 15,
              })
              .catch(() => [])
          : Promise.resolve([]),
        selfAppOrClauses.length > 0 && this.prisma.candidateApplication?.findMany
          ? this.prisma.candidateApplication
              .findMany({
                where: {
                  AND: [{ OR: selfAppOrClauses }, { referralId: null }],
                },
                include: this.getApplicationNotificationInclude(),
                orderBy: { stageEnteredAt: 'desc' },
                take: 25,
              })
              .catch(() => [])
          : Promise.resolve([]),
      ]);

    const refIds = (referrals || []).map((r: any) => r.id).filter(Boolean);
    const referredApps =
      refIds.length > 0 && this.prisma.candidateApplication?.findMany
        ? await this.prisma.candidateApplication
            .findMany({
              where: { referralId: { in: refIds } },
              include: {
                stageHistory: {
                  include: {
                    stage: {
                      select: { id: true, name: true, stageType: true, stageOrder: true },
                    },
                  },
                  orderBy: { enteredAt: 'asc' },
                },
                decision: {
                  select: { id: true, decision: true, createdAt: true },
                },
              },
            })
            .catch(() => [])
        : [];
    const referredAppByRefId = new Map<string, any>();
    for (const app of referredApps || []) {
      if (app?.referralId) referredAppByRefId.set(app.referralId, app);
    }

    const POST_CONSENT_REFERRAL_STATUSES = new Set([
      'ACTIVATED',
      'CANDIDATE_ACCEPTED',
      'UNDER_REVIEW',
      'SHORTLISTED',
      'INTERVIEW',
      'SELECTED',
      'HIRED',
      'REJECTED',
    ]);

    for (const ref of referrals || []) {
      const cName = ref.candidateProfile?.name || 'Candidate';
      const mTitle = ref.mandate?.title || 'Mandate';
      const orgName = ref.mandate?.organization?.name || 'Company';

      if (
        ref.status === 'PENDING_CONSENT' ||
        ref.status === 'CONSENT_REQUESTED'
      ) {
        pushItem({
          id: `ref-pending-${ref.id}`,
          type: 'REFERRAL',
          title: `Awaiting Consent: ${cName}`,
          body: `Referral invitation sent to ${cName} for ${mTitle} at ${orgName}.`,
          entityType: 'REFERRAL',
          entityId: ref.id,
          actionUrl: '/recruiter/referrals',
          createdAt: ref.consentRequestedAt || ref.createdAt || ref.updatedAt,
        });
      } else if (ref.status === 'CANDIDATE_DECLINED') {
        pushItem({
          id: `ref-decline-${ref.id}`,
          type: 'REFERRAL',
          title: `Consent Declined: ${cName}`,
          body: `${cName} declined the referral request for ${mTitle}.`,
          entityType: 'REFERRAL',
          entityId: ref.id,
          actionUrl: '/recruiter/referrals',
          createdAt: ref.updatedAt,
        });
      } else if (
        POST_CONSENT_REFERRAL_STATUSES.has(ref.status) ||
        ref.consent?.status === 'ACCEPTED'
      ) {
        pushItem({
          id: `ref-consent-${ref.id}`,
          type: 'REFERRAL',
          title: `Candidate Consented: ${cName}`,
          body: `${cName} accepted your referral invite for ${mTitle} at ${orgName}.`,
          entityType: 'REFERRAL',
          entityId: ref.id,
          actionUrl: '/recruiter/referrals',
          createdAt: ref.activatedAt || ref.consent?.respondedAt || ref.updatedAt,
        });
      }

      const linkedApp = referredAppByRefId.get(ref.id);
      const stageHistories = Array.isArray(linkedApp?.stageHistory)
        ? linkedApp.stageHistory
        : [];
      let emittedStageProgress = false;
      stageHistories.forEach((hist: any, idx: number) => {
        const stageName = hist?.stage?.name || 'Next Stage';
        const stageOrder = hist?.stage?.stageOrder ?? idx + 1;
        if (idx === 0 && stageOrder <= 1) return;
        emittedStageProgress = true;
        pushItem({
          id: `rec-ref-stage-${hist.id}`,
          type: 'PIPELINE',
          title: `Referral Moved to ${stageName}: ${cName}`,
          body: `${cName} advanced to ${stageName} for ${mTitle} at ${orgName}.`,
          entityType: 'REFERRAL',
          entityId: ref.id,
          actionUrl: '/recruiter/referrals',
          createdAt: hist.enteredAt || ref.updatedAt,
        });
      });

      if (ref.status === 'SELECTED' || ref.status === 'HIRED') {
        pushItem({
          id: `rec-ref-selected-${ref.id}`,
          type: 'DECISION',
          title: `Referral Selected: ${cName}`,
          body: `Congratulations! ${cName} was selected for ${mTitle} at ${orgName}.`,
          entityType: 'REFERRAL',
          entityId: ref.id,
          actionUrl: '/recruiter/referrals',
          createdAt:
            linkedApp?.decision?.createdAt ||
            linkedApp?.completedAt ||
            ref.updatedAt,
        });
      } else if (ref.status === 'REJECTED') {
        pushItem({
          id: `rec-ref-rejected-${ref.id}`,
          type: 'DECISION',
          title: `Referral Not Selected: ${cName}`,
          body: `${orgName} is not moving forward with ${cName} for ${mTitle}.`,
          entityType: 'REFERRAL',
          entityId: ref.id,
          actionUrl: '/recruiter/referrals',
          createdAt:
            linkedApp?.decision?.createdAt ||
            linkedApp?.completedAt ||
            ref.updatedAt,
        });
      } else if (
        !emittedStageProgress &&
        ['UNDER_REVIEW', 'SHORTLISTED', 'INTERVIEW'].includes(ref.status)
      ) {
        const statusLabel = this.formatStatusLabel(ref.status);
        pushItem({
          id: `rec-ref-status-${ref.id}-${ref.status}`,
          type: 'PIPELINE',
          title: `Referral ${statusLabel}: ${cName}`,
          body: `${cName}'s referral for ${mTitle} at ${orgName} moved to ${statusLabel}.`,
          entityType: 'REFERRAL',
          entityId: ref.id,
          actionUrl: '/recruiter/referrals',
          createdAt: ref.updatedAt,
        });
      }

      if (ref.reward) {
        const rStatus = ref.reward.status;
        const rAmount = ref.reward.rewardAmount
          ? Number(ref.reward.rewardAmount).toLocaleString('en-IN')
          : '0';
        if (
          [
            'ELIGIBLE',
            'PENDING_APPROVAL',
            'APPROVED',
            'PAID',
            'DISPUTED',
          ].includes(rStatus)
        ) {
          const readable = rStatus.replace(/_/g, ' ');
          pushItem({
            id: `rew-${ref.reward.id}-${rStatus}`,
            type: 'REWARD',
            title: `Reward ${readable}: ₹${rAmount}`,
            body: `Reward for placing ${cName} on ${mTitle} is now ${readable}.`,
            entityType: 'REWARD',
            entityId: ref.reward.id,
            actionUrl: '/recruiter/earnings',
            createdAt: ref.reward.updatedAt,
          });
        }
      }
    }

    for (const scope of expiringScopes || []) {
      const hoursLeft = Math.round(
        (scope.ownershipExpiresAt.getTime() - Date.now()) / (1000 * 60 * 60),
      );
      if (hoursLeft <= 12) {
        const cName = scope.referral?.candidateProfile?.name || 'Candidate';
        const mTitle = scope.referral?.mandate?.title || 'Mandate';
        pushItem({
          id: `scope-exp-${scope.id}`,
          type: 'CLAIM',
          title: 'Claim Scope Expiring',
          body: `Exclusivity lock on ${cName} for ${mTitle} expires in ${hoursLeft} hours.`,
          entityType: 'CLAIM_SCOPE',
          entityId: scope.id,
          actionUrl: '/recruiter/referrals',
          createdAt: scope.createdAt,
        });
      }
    }

    for (const p of participations || []) {
      const mTitle = p.mandate?.title || 'Mandate';
      const orgName = p.mandate?.organization?.name || 'Company';
      pushItem({
        id: `rec-mandate-${p.id}`,
        type: 'MANDATE',
        title: `Joined Mandate: ${mTitle}`,
        body: `You are sourcing candidates for ${mTitle} at ${orgName}.`,
        entityType: 'MANDATE',
        entityId: p.mandateId,
        actionUrl: `/recruiter/mandates/${p.mandateId}`,
        createdAt: p.joinedAt,
      });
    }

    const { applicationIds } = this.emitApplicationLifecycleNotifications(
      selfApplications || [],
      pushItem,
      '/recruiter/applications',
      'rec-self',
    );
    await this.emitAssessmentNotifications(
      candidateIds,
      applicationIds,
      pushItem,
      '/recruiter/applications',
      'rec-self',
    );

    return items;
  }

  private async buildCandidateNotifications(user: any): Promise<NotificationItem[]> {
    const items: NotificationItem[] = [];
    const pushItem = this.createItemPusher(items);
    const { candidateIds, candidateEmails } =
      await this.resolveCandidateIdentity(user, true);

    const appOrClauses = this.buildCandidateAppOrClauses(
      candidateIds,
      candidateEmails,
    );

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
              include: this.getApplicationNotificationInclude(),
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

    const { coveredReferralIds, applicationIds } =
      this.emitApplicationLifecycleNotifications(
        applications || [],
        pushItem,
        '/candidate/applications',
        'cand',
      );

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

    await this.emitAssessmentNotifications(
      candidateIds,
      applicationIds,
      pushItem,
      '/candidate/applications',
      'cand',
    );

    return items;
  }

  async getUnreadCount(user: any) {
    const res = await this.findAll(user, { unreadOnly: true, limit: 1 });
    return { unreadCount: res.meta.total };
  }

  async markAsRead(user: any, ids: string[]) {
    const userType =
      user?.userType || (user?.orgId ? 'COMPANY_USER' : 'RECRUITER');

    if ((userType === 'COMPANY_USER' || userType === 'COMPANY_ADMIN') && user?.id) {
      await this.prisma.notification.updateMany({
        where: { id: { in: ids }, userId: user.id },
        data: { read: true },
      });
      return { success: true };
    }

    const cleanIds = ids.filter((id) => typeof id === 'string' && id.trim().length > 0).slice(0, 100);
    if (cleanIds.length === 0) {
      return { success: true };
    }

    const principalKey = this.resolveVirtualPrincipalKey(user, userType);
    if (this.readItemIds.size > 10000) {
      this.readItemIds.clear();
    }
    for (const id of cleanIds) {
      this.readItemIds.add(`${principalKey}::${id}`);
    }

    const delegate = (this.prisma as any).notificationReadState;
    if (delegate?.upsert) {
      const now = new Date();
      await Promise.all(
        cleanIds.map((itemId) =>
          delegate
            .upsert({
              where: {
                principalKey_itemId: { principalKey, itemId },
              },
              update: { readAt: now },
              create: { principalKey, itemId, readAt: now },
            })
            .catch((err: any) => {
              this.logger.warn(
                `Failed to persist read state for ${principalKey}/${itemId}: ${err?.message}`,
              );
            }),
        ),
      );
    }

    return { success: true };
  }

  async markAllRead(user: any) {
    const userType =
      user?.userType || (user?.orgId ? 'COMPANY_USER' : 'RECRUITER');

    if ((userType === 'COMPANY_USER' || userType === 'COMPANY_ADMIN') && user?.id) {
      await this.prisma.notification.updateMany({
        where: { userId: user.id, read: false },
        data: { read: true },
      });
      return { success: true };
    }

    const principalKey = this.resolveVirtualPrincipalKey(user, userType);
    const items =
      userType === 'RECRUITER'
        ? await this.buildRecruiterNotifications(user)
        : userType === 'CANDIDATE'
          ? await this.buildCandidateNotifications(user)
          : [];

    const maxItemMs = items.reduce((max, item) => {
      const ts = new Date(item.createdAt).getTime();
      return Number.isFinite(ts) ? Math.max(max, ts) : max;
    }, 0);
    const readBefore = new Date(Math.max(Date.now(), maxItemMs));

    this.readAllBeforeByPrincipal.set(principalKey, readBefore);
    if (this.readItemIds.size > 10000) {
      this.readItemIds.clear();
    }
    for (const item of items) {
      this.readItemIds.add(`${principalKey}::${item.id}`);
    }

    const delegate = (this.prisma as any).notificationReadState;
    if (delegate?.upsert) {
      await delegate
        .upsert({
          where: {
            principalKey_itemId: {
              principalKey,
              itemId: READ_ALL_SENTINEL,
            },
          },
          update: { readAt: readBefore },
          create: {
            principalKey,
            itemId: READ_ALL_SENTINEL,
            readAt: readBefore,
          },
        })
        .catch((err: any) => {
          this.logger.warn(
            `Failed to persist markAllRead watermark for ${principalKey}: ${err?.message}`,
          );
        });
    }

    return { success: true };
  }
}
