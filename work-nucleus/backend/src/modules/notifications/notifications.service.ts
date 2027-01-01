import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  canOpenPrivateLinks,
  contactEmail,
  isPlaceholderEmail,
  sameEmail,
} from '../../common/account-email';
import { hasCandidateConsent } from '../../common/candidate-consent';
import { EmailService } from '../email/email.service';
import {
  READ_ALL_SENTINEL,
  candidateUnreadCountSql,
  companyUnreadCountSql,
  recruiterUnreadCountSql,
} from './unread-count.sql';
import { BoundedTtlMap } from '../../common/cache/bounded-ttl-map';
import {
  MANDATE_PUBLIC_EMPLOYER_SELECT,
  publicApplicationEmployerName,
  resolvePublicEmployer,
} from '../../common/organization-profile';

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
  private readonly readAllBeforeByPrincipal = new BoundedTtlMap<string, Date>(
    5000,
    24 * 60 * 60 * 1000,
  );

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
    email?: boolean;
  }) {
    let notification: any = null;
    const shouldEmail = data.email !== false;

    // Finding F-12 fix: Check if userId is a valid User in the users table
    const user = await this.prisma.user
      .findUnique({
        where: { id: data.userId },
        select: { id: true, email: true, unverifiedEmail: true, isActive: true },
      })
      .catch(() => null);

    if (user) {
      // H3: never notify or email deactivated org staff
      if (user.isActive === false) {
        this.logger.debug(
          `Skipping notification for deactivated user ${user.id}: [${data.type}]`,
        );
        return {
          id: `skipped-${Date.now()}`,
          read: true,
          createdAt: new Date(),
          ...data,
        };
      }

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

      const emailToSend = contactEmail(user) || user.email || data.toEmail;
      if (shouldEmail && emailToSend) {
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
      if (shouldEmail && data.toEmail) {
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

    // ── 1. Company User Notifications (DB rows + Live Org Hiring/Reward Activity) ──
    if (userType === 'COMPANY_USER' || userType === 'COMPANY_ADMIN') {
      const principalKey = this.resolveVirtualPrincipalKey(user, userType);
      const rawItems = await this.buildCompanyNotifications(user);
      const items = await this.applyVirtualReadState(principalKey, rawItems);
      return this.filterAndPaginateVirtualItems(items, {
        page,
        limit,
        unreadOnly,
        type,
      });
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

    return { data: [], meta: { total: 0, unreadCount: 0, page: 1, limit: 20, totalPages: 0 } };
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
      return (
        t.includes('REFERRAL') ||
        t.includes('CONSENT') ||
        t === 'CLAIM' ||
        t.includes('BYPASS') ||
        t.includes('HIRE_CONFIRMATION')
      );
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
        'APPLICATION',
        'FEEDBACK',
        'VIDEO',
        'HIRING_PLAN',
      ].some((kw) => t.includes(kw));
    }
    if (cat === 'REWARDS' || cat === 'REWARD') {
      return t.includes('REWARD') || t.includes('ESCROW');
    }
    return t === cat || t.includes(cat);
  }

  private filterAndPaginateVirtualItems(
    items: NotificationItem[],
    opts: { page: number; limit: number; unreadOnly: boolean; type?: string },
  ) {
    const unreadCount = items.reduce(
      (count, item) => count + (item.read ? 0 : 1),
      0,
    );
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
        unreadCount,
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
    /** Whether they may see referrals, and open offer, joining and background-check links. */
    canSeePrivateLinks: boolean;
  }> {
    const idSet = new Set<string>();
    const emailSet = new Set<string>();

    if (includeUserIdAsCandidate && user?.id) {
      idSet.add(user.id);
    }
    const loginEmail =
      typeof user?.email === 'string' ? user.email.toLowerCase().trim() : '';
    const demoEmailEnv = process.env.DEMO_EMAIL?.trim().toLowerCase();
    const isDemo = Boolean(
      user?.isDemoAccount || (demoEmailEnv && loginEmail === demoEmailEnv),
    );
    // Anyone can sign up with someone else's address, so it finds nothing until it is confirmed
    const canSeePrivateLinks = canOpenPrivateLinks(user) || isDemo;
    const rawEmail = canSeePrivateLinks && !isPlaceholderEmail(loginEmail) ? loginEmail : '';
    if (rawEmail) emailSet.add(rawEmail);

    const orClauses: any[] = [];
    if (includeUserIdAsCandidate && user?.id) orClauses.push({ id: user.id });
    if (user?.auth0Sub) orClauses.push({ auth0Sub: user.auth0Sub });
    if (rawEmail) {
      orClauses.push({ email: sameEmail(rawEmail) });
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
        if (canSeePrivateLinks && em && !isPlaceholderEmail(em)) {
          emailSet.add(em);
        }
      }
    }

    return {
      candidateIds: Array.from(idSet),
      candidateEmails: Array.from(emailSet),
      canSeePrivateLinks,
    };
  }

  /** The person's own applications only, without the offer or background-check links on them. */
  private withoutPrivateLinks(applications: any[]): any[] {
    return (applications || [])
      .filter((app) => !app?.referralId)
      .map((app) => ({
        ...app,
        offer: null,
        candidate: app.candidate ? { ...app.candidate, bgvProfiles: [] } : app.candidate,
      }));
  }

  private resolveVirtualPrincipalKey(user: any, userType?: string): string {
    const rawRole = (
      userType ||
      user?.userType ||
      (user?.orgId ? 'COMPANY_USER' : 'RECRUITER')
    )
      .toString()
      .toUpperCase();
    const role = rawRole.startsWith('COMPANY') ? 'COMPANY' : rawRole;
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
        candidate: { email: sameEmail(email) },
      });
    }
    return appOrClauses;
  }

  private getApplicationNotificationInclude() {
    return {
      mandate: {
        select: {
          id: true,
          orgId: true,
          title: true,
          ...MANDATE_PUBLIC_EMPLOYER_SELECT,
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
              employerDisplayName: true,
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
          employerDisplayName: true,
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
              employerDisplayName: true,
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
              employerDisplayName: true,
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
      const orgName = publicApplicationEmployerName(app, 'Company');
      // Offer messages keep the name on the letter, even if the client is renamed later
      const offerOrgName = app.offer?.employerDisplayName || orgName;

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
            body: `${offerOrgName} sent you an offer letter for ${roleTitle}. Review compensation details and respond online.`,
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
            body: `You accepted the employment offer for ${roleTitle} at ${offerOrgName}.`,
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
            body: `You declined the offer for ${roleTitle} at ${offerOrgName}.`,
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
            body: `Your offer for ${roleTitle} at ${offerOrgName} is now ${statusWord.toLowerCase()}.`,
            entityType: 'OFFER',
            entityId: offer.id,
            actionUrl: defaultAppsUrl,
            createdAt: offer.updatedAt || offer.createdAt,
          });
        }

        if (offer.joining && offer.joining.status !== 'CANCELLED') {
          const j = offer.joining;
          const joiningOrgName = j.employerDisplayName || offerOrgName;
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
                ? `Your joining at ${joiningOrgName} is marked completed.`
                : isReady
                  ? `All onboarding documents for ${roleTitle} at ${joiningOrgName} have been verified.`
                  : `Complete your joining tasks and document uploads for ${roleTitle} at ${joiningOrgName}.`,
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
        const bgvOrgName = bgv.employerDisplayName || orgName;
        const statusLabel = this.formatStatusLabel(bgv.status);
        pushItem({
          id: `${idPrefix}-bgv-${bgv.id}-${bgv.status}`,
          type: 'BGV',
          title: needsConsent
            ? `Background Verification Consent Needed: ${roleTitle}`
            : `Background Verification ${statusLabel}: ${roleTitle}`,
          body: needsConsent
            ? `${bgvOrgName} initiated background verification. Provide consent to proceed.`
            : `Your background verification for ${bgvOrgName} is currently ${statusLabel.toLowerCase()}.`,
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

    const { candidateIds, candidateEmails, canSeePrivateLinks } =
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
                      orgId: true,
                      title: true,
                      ...MANDATE_PUBLIC_EMPLOYER_SELECT,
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
                orderBy: { ownershipExpiresAt: 'asc' },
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
                      orgId: true,
                      title: true,
                      ...MANDATE_PUBLIC_EMPLOYER_SELECT,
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
      const orgName = resolvePublicEmployer(ref.mandate)?.name || 'Company';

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
      const orgName = resolvePublicEmployer(p.mandate)?.name || 'Company';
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
      canSeePrivateLinks
        ? selfApplications || []
        : this.withoutPrivateLinks(selfApplications),
      pushItem,
      '/recruiter/applications',
      'rec-self',
    );
    await this.emitAssessmentNotifications(
      canSeePrivateLinks ? candidateIds : [],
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
    const { candidateIds, candidateEmails, canSeePrivateLinks } =
      await this.resolveCandidateIdentity(user, true);

    const appOrClauses = this.buildCandidateAppOrClauses(
      candidateIds,
      candidateEmails,
    );

    const [consents, applications, referrals] = await Promise.all([
      canSeePrivateLinks && candidateIds.length > 0 && this.prisma.candidateConsent?.findMany
        ? this.prisma.candidateConsent
            .findMany({
              where: { candidateProfileId: { in: candidateIds } },
              include: {
                referral: {
                  include: {
                    mandate: {
                      select: {
                        orgId: true,
                        title: true,
                        ...MANDATE_PUBLIC_EMPLOYER_SELECT,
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
      canSeePrivateLinks && candidateIds.length > 0 && this.prisma.referral?.findMany
        ? this.prisma.referral
            .findMany({
              where: { candidateProfileId: { in: candidateIds } },
              include: {
                mandate: {
                  select: {
                    id: true,
                    orgId: true,
                    title: true,
                    ...MANDATE_PUBLIC_EMPLOYER_SELECT,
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
      const recName = c.referral?.recruiter?.name || 'A talent scout';
      const mTitle = c.referral?.mandate?.title || 'Open Mandate';
      const orgName = resolvePublicEmployer(c.referral?.mandate)?.name || 'Company';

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
        canSeePrivateLinks ? applications || [] : this.withoutPrivateLinks(applications),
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
      const orgName = resolvePublicEmployer(ref.mandate)?.name || 'Company';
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
      canSeePrivateLinks ? candidateIds : [],
      applicationIds,
      pushItem,
      '/candidate/applications',
      'cand',
    );

    return items;
  }

  /** Which hiring activity a company user is told about. */
  private companyAccess(user: any): { isAdminOrHr: boolean; isOpsOrManager: boolean } {
    const role = (user?.role || '').toString().toUpperCase();
    const isAdminOrHr =
      !role ||
      role === 'ADMIN' ||
      role === 'HR' ||
      user?.userType === 'COMPANY_ADMIN' ||
      Boolean(user?.isDemoAccount);
    return { isAdminOrHr, isOpsOrManager: isAdminOrHr || role === 'HIRING_MANAGER' };
  }

  private async buildCompanyNotifications(user: any): Promise<NotificationItem[]> {
    const items: NotificationItem[] = [];
    const orgId = user?.orgId;
    const { isAdminOrHr, isOpsOrManager } = this.companyAccess(user);

    const dbWhere: any = { userId: user?.id };
    if (orgId) dbWhere.orgId = orgId;

    const dbRowsPromise =
      user?.id && this.prisma.notification?.findMany
        ? this.prisma.notification
            .findMany({
              where: dbWhere,
              orderBy: { createdAt: 'desc' },
              take: 50,
            })
            .catch(() => [])
        : Promise.resolve([]);

    if (!orgId) {
      const rows = await dbRowsPromise;
      return (rows || []).map((row: any) => ({
        id: row.id,
        type: row.type,
        title: row.title,
        body: row.body,
        read: Boolean(row.read),
        entityType: row.entityType,
        entityId: row.entityId,
        actionUrl: row.actionUrl,
        createdAt: row.createdAt,
      }));
    }

    const [
      dbRows,
      referrals,
      mandates,
      participations,
      applications,
      completedAttempts,
      completedVideos,
      bgvProfiles,
      rewards,
      bypassFlags,
    ] = await Promise.all([
      dbRowsPromise,
      this.prisma.referral?.findMany
        ? this.prisma.referral
            .findMany({
              where: { mandate: { orgId } },
              include: {
                mandate: { select: { id: true, title: true } },
                recruiter: { select: { name: true } },
                candidateProfile: { select: { name: true } },
                consent: {
                  select: { status: true, requestedAt: true, respondedAt: true },
                },
              },
              orderBy: { updatedAt: 'desc' },
              take: 30,
            })
            .catch(() => [])
        : Promise.resolve([]),
      this.prisma.mandate?.findMany
        ? this.prisma.mandate
            .findMany({
              where: {
                orgId,
                status: { in: ['ACTIVE', 'FILLED', 'PAUSED', 'CLOSED'] },
              },
              select: {
                id: true,
                title: true,
                status: true,
                numberOfOpenings: true,
                referralRewardAmount: true,
                referralRewardType: true,
                currency: true,
                publishedAt: true,
                filledAt: true,
                createdAt: true,
                updatedAt: true,
              },
              orderBy: { updatedAt: 'desc' },
              take: 20,
            })
            .catch(() => [])
        : Promise.resolve([]),
      this.prisma.mandateParticipation?.findMany
        ? this.prisma.mandateParticipation
            .findMany({
              where: { status: 'ACTIVE', mandate: { orgId } },
              include: {
                mandate: { select: { id: true, title: true } },
                recruiter: { select: { name: true } },
              },
              orderBy: { joinedAt: 'desc' },
              take: 20,
            })
            .catch(() => [])
        : Promise.resolve([]),
      this.prisma.candidateApplication?.findMany
        ? this.prisma.candidateApplication
            .findMany({
              where: {
                OR: [{ mandate: { orgId } }, { hiringPlan: { orgId } }],
              },
              include: {
                candidate: { select: { id: true, name: true } },
                mandate: { select: { id: true, title: true } },
                hiringPlan: {
                  select: { id: true, title: true, designation: true },
                },
                feedbacks: {
                  where: { isSubmitted: true },
                  select: {
                    id: true,
                    overallRating: true,
                    recommendation: true,
                    submittedAt: true,
                    updatedAt: true,
                    stage: { select: { name: true } },
                    interviewer: { select: { name: true } },
                  },
                },
                decision: {
                  select: {
                    id: true,
                    decision: true,
                    offerDesignation: true,
                    createdAt: true,
                  },
                },
                offer: {
                  select: {
                    id: true,
                    status: true,
                    firstViewedAt: true,
                    acceptedAt: true,
                    declinedAt: true,
                    declineReason: true,
                    createdAt: true,
                    updatedAt: true,
                    joining: {
                      select: {
                        id: true,
                        status: true,
                        joinDate: true,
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
      (this.prisma as any).assessmentAttempt?.findMany
        ? (this.prisma as any).assessmentAttempt
            .findMany({
              where: { status: 'COMPLETED', assessment: { orgId } },
              include: {
                assessment: { select: { id: true, title: true } },
                candidateProfile: { select: { name: true } },
                application: {
                  select: { candidate: { select: { name: true } } },
                },
              },
              orderBy: { completedAt: 'desc' },
              take: 20,
            })
            .catch(() => [])
        : Promise.resolve([]),
      (this.prisma as any).videoInterview?.findMany
        ? (this.prisma as any).videoInterview
            .findMany({
              where: { orgId, status: 'COMPLETED' },
              include: {
                candidateProfile: { select: { name: true } },
                application: {
                  select: { candidate: { select: { name: true } } },
                },
                mandate: { select: { title: true } },
                interviewer: { select: { name: true } },
              },
              orderBy: { updatedAt: 'desc' },
              take: 15,
            })
            .catch(() => [])
        : Promise.resolve([]),
      isAdminOrHr && (this.prisma as any).bgvProfile?.findMany
        ? (this.prisma as any).bgvProfile
            .findMany({
              where: { orgId, status: { not: 'NOT_STARTED' } },
              include: { candidate: { select: { id: true, name: true } } },
              orderBy: { updatedAt: 'desc' },
              take: 20,
            })
            .catch(() => [])
        : Promise.resolve([]),
      isAdminOrHr && this.prisma.rewardTracking?.findMany
        ? this.prisma.rewardTracking
            .findMany({
              where: {
                orgId,
                status: {
                  in: [
                    'ELIGIBLE',
                    'PENDING_APPROVAL',
                    'APPROVED',
                    'PAID',
                    'DISPUTED',
                  ],
                },
              },
              include: {
                recruiter: { select: { name: true } },
                referral: {
                  select: {
                    candidateProfile: { select: { name: true } },
                    mandate: { select: { title: true } },
                  },
                },
              },
              orderBy: { updatedAt: 'desc' },
              take: 25,
            })
            .catch(() => [])
        : Promise.resolve([]),
      isAdminOrHr && (this.prisma as any).hireBypassFlag?.findMany
        ? (this.prisma as any).hireBypassFlag
            .findMany({
              where: { orgId, isResolved: false },
              orderBy: { createdAt: 'desc' },
              take: 10,
            })
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    this.emitCompanyReferralNotifications(items, dbRows || [], referrals || []);
    this.emitCompanyMandateNotifications(items, mandates || [], participations || []);
    this.emitCompanyApplicationNotifications(items, applications || [], isOpsOrManager);
    this.emitCompanyOpsAndRewardNotifications(
      items,
      completedAttempts || [],
      completedVideos || [],
      bgvProfiles || [],
      rewards || [],
      bypassFlags || [],
    );

    return items;
  }

  private emitCompanyReferralNotifications(
    items: NotificationItem[],
    dbRows: any[],
    referrals: any[],
  ) {
    const legacyReferralDbRowsByRefId = new Map<string, any[]>();
    for (const row of dbRows) {
      if (
        row?.entityId &&
        (row.type === 'REFERRAL_SUBMITTED' || row.type === 'NEW_REFERRAL')
      ) {
        const list = legacyReferralDbRowsByRefId.get(row.entityId) || [];
        list.push(row);
        legacyReferralDbRowsByRefId.set(row.entityId, list);
      }
    }

    const coveredReferralIds = new Set<string>();

    for (const ref of referrals) {
      coveredReferralIds.add(ref.id);
      const cName = ref.candidateProfile?.name || 'Candidate';
      const rName = ref.recruiter?.name || 'Talent Scout';
      const mTitle = ref.mandate?.title || 'Mandate';
      const actionUrl = `/mandates/${ref.mandateId}/referrals`;
      const legacyRows = legacyReferralDbRowsByRefId.get(ref.id) || [];
      const inheritedRead =
        legacyRows.length > 0 && legacyRows.every((r) => Boolean(r.read));

      if (
        ref.status === 'PENDING_CONSENT' ||
        ref.status === 'CONSENT_REQUESTED'
      ) {
        items.push({
          id: `comp-ref-pending-${ref.id}`,
          type: 'REFERRAL',
          title: `Referral Awaiting Consent: ${mTitle}`,
          body: `${rName} referred a candidate for ${mTitle}. Their details are shown once they accept.`,
          read: inheritedRead,
          entityType: 'REFERRAL',
          entityId: ref.id,
          actionUrl,
          createdAt: ref.consentRequestedAt || ref.createdAt || ref.updatedAt,
        });
      } else if (ref.status === 'CANDIDATE_DECLINED') {
        items.push({
          id: `comp-ref-declined-${ref.id}`,
          type: 'REFERRAL',
          title: `Referral Consent Declined: ${mTitle}`,
          body: `A candidate declined ${rName}'s referral invitation for ${mTitle}.`,
          read: inheritedRead,
          entityType: 'REFERRAL',
          entityId: ref.id,
          actionUrl,
          createdAt: ref.consent?.respondedAt || ref.updatedAt,
        });
      } else if (hasCandidateConsent(ref)) {
        const hasScore =
          ref.aiMatchScore !== null &&
          ref.aiMatchScore !== undefined &&
          Number.isFinite(Number(ref.aiMatchScore));
        const scoreSuffix = hasScore
          ? ` (AI match: ${Math.round(Number(ref.aiMatchScore))}%)`
          : '';
        items.push({
          id: `comp-ref-active-${ref.id}`,
          type: 'REFERRAL',
          title: `New Verified Referral: ${cName}`,
          body: `${cName} accepted ${rName}'s referral for ${mTitle}${scoreSuffix}.`,
          read: inheritedRead,
          entityType: 'REFERRAL',
          entityId: ref.id,
          actionUrl,
          createdAt:
            ref.activatedAt ||
            ref.consent?.respondedAt ||
            ref.createdAt ||
            ref.updatedAt,
        });
      }
    }

    // Preserve non-duplicated DB rows (e.g. hire confirmation checks or custom notices)
    for (const row of dbRows) {
      const isReplacedReferralRow =
        row?.entityId &&
        coveredReferralIds.has(row.entityId) &&
        (row.type === 'REFERRAL_SUBMITTED' || row.type === 'NEW_REFERRAL');
      if (isReplacedReferralRow) continue;

      items.push({
        id: row.id,
        type: row.type,
        title: row.title,
        // Older rows of this type were saved with the candidate's name, before they had consented
        body:
          row.type === 'REFERRAL_SUBMITTED'
            ? row.body?.replace(/ referred .+? for /, ' referred a candidate for ')
            : row.body,
        read: Boolean(row.read),
        entityType: row.entityType,
        entityId: row.entityId,
        actionUrl: row.actionUrl,
        createdAt: row.createdAt,
      });
    }
  }

  private emitCompanyMandateNotifications(
    items: NotificationItem[],
    mandates: any[],
    participations: any[],
  ) {
    for (const m of mandates) {
      const actionUrl = `/mandates/${m.id}`;
      if (m.status === 'ACTIVE') {
        const openings = Number(m.numberOfOpenings) || 1;
        const hasBounty =
          m.referralRewardAmount !== null &&
          m.referralRewardAmount !== undefined &&
          Number(m.referralRewardAmount) > 0;
        const currSymbol =
          m.currency === 'USD'
            ? '$'
            : m.currency === 'GBP'
              ? '£'
              : m.currency === 'EUR'
                ? '€'
                : '₹';
        const bountyLabel = hasBounty
          ? m.referralRewardType === 'PERCENTAGE'
            ? ` and ${Number(m.referralRewardAmount)}% of CTC referral reward`
            : ` and ${currSymbol}${Number(m.referralRewardAmount).toLocaleString('en-IN')} referral reward`
          : '';
        items.push({
          id: `comp-mandate-active-${m.id}`,
          type: 'MANDATE',
          title: `Mandate Live: ${m.title}`,
          body: `${m.title} is published with ${openings} ${
            openings === 1 ? 'opening' : 'openings'
          }${bountyLabel}.`,
          read: false,
          entityType: 'MANDATE',
          entityId: m.id,
          actionUrl,
          createdAt: m.publishedAt || m.createdAt,
        });
      } else {
        const label =
          m.status === 'FILLED' ? 'Filled' : this.formatStatusLabel(m.status);
        items.push({
          id: `comp-mandate-${m.status.toLowerCase()}-${m.id}`,
          type: 'MANDATE',
          title: `Mandate ${label}: ${m.title}`,
          body: `${m.title} ${
            m.status === 'FILLED'
              ? 'has been marked as filled.'
              : `is now ${label.toLowerCase()}.`
          }`,
          read: false,
          entityType: 'MANDATE',
          entityId: m.id,
          actionUrl,
          createdAt: (m.status === 'FILLED' ? m.filledAt : null) || m.updatedAt,
        });
      }
    }

    for (const p of participations) {
      const rName = p.recruiter?.name || 'A talent scout';
      const mTitle = p.mandate?.title || 'Mandate';
      items.push({
        id: `comp-rec-joined-${p.id}`,
        type: 'MANDATE',
        title: `Talent Scout Joined Mandate: ${rName}`,
        body: `${rName} joined ${mTitle} to source candidates.`,
        read: false,
        entityType: 'MANDATE',
        entityId: p.mandateId,
        actionUrl: `/mandates/${p.mandateId}`,
        createdAt: p.joinedAt,
      });
    }
  }

  private emitCompanyApplicationNotifications(
    items: NotificationItem[],
    applications: any[],
    isOpsOrManager: boolean,
  ) {
    const offerMetaByStatus: Record<
      string,
      {
        slug: string;
        titlePrefix: string;
        bodyFn: (cName: string, roleTitle: string, offer: any) => string;
        atFn: (offer: any) => Date;
      }
    > = {
      PENDING_APPROVAL: {
        slug: 'pending',
        titlePrefix: 'Offer Approval Needed',
        bodyFn: (cName, roleTitle) =>
          `Offer letter for ${cName} (${roleTitle}) is awaiting approval.`,
        atFn: (o) => o.updatedAt || o.createdAt,
      },
      SENT: {
        slug: 'sent',
        titlePrefix: 'Offer Sent',
        bodyFn: (cName, roleTitle) =>
          `Offer letter for ${roleTitle} was sent to ${cName}.`,
        atFn: (o) => o.updatedAt || o.createdAt,
      },
      VIEWED: {
        slug: 'viewed',
        titlePrefix: 'Offer Viewed',
        bodyFn: (cName, roleTitle) =>
          `${cName} opened the offer letter for ${roleTitle}.`,
        atFn: (o) => o.firstViewedAt || o.updatedAt || o.createdAt,
      },
      ACCEPTED: {
        slug: 'accepted',
        titlePrefix: 'Offer Accepted',
        bodyFn: (cName, roleTitle) =>
          `${cName} accepted the employment offer for ${roleTitle}!`,
        atFn: (o) => o.acceptedAt || o.updatedAt || o.createdAt,
      },
      DECLINED: {
        slug: 'declined',
        titlePrefix: 'Offer Declined',
        bodyFn: (cName, roleTitle, o) =>
          `${cName} declined the offer for ${roleTitle}${
            o.declineReason ? ` (${o.declineReason})` : ''
          }.`,
        atFn: (o) => o.declinedAt || o.updatedAt || o.createdAt,
      },
      EXPIRED: {
        slug: 'expired',
        titlePrefix: 'Offer Expired',
        bodyFn: (cName, roleTitle) =>
          `The offer extended to ${cName} for ${roleTitle} has expired.`,
        atFn: (o) => o.updatedAt || o.createdAt,
      },
    };

    for (const app of applications) {
      const cName = app.candidate?.name || 'Candidate';
      const roleTitle =
        app.mandate?.title ||
        app.hiringPlan?.designation ||
        app.hiringPlan?.title ||
        'Open Role';
      const appUrl = app.mandateId
        ? `/mandates/${app.mandateId}/referrals`
        : '/candidates';

      if (!app.referralId) {
        const hasAi =
          app.aiMatchScore !== null &&
          app.aiMatchScore !== undefined &&
          Number.isFinite(Number(app.aiMatchScore));
        items.push({
          id: `comp-direct-app-${app.id}`,
          type: 'PIPELINE',
          title: `New Application: ${cName}`,
          body: `${cName} applied for ${roleTitle}${
            hasAi ? ` (AI match: ${Math.round(Number(app.aiMatchScore))}%)` : ''
          }.`,
          read: false,
          entityType: 'APPLICATION',
          entityId: app.id,
          actionUrl: appUrl,
          createdAt: app.appliedAt,
        });
      }

      for (const fb of app.feedbacks || []) {
        const stageName = fb.stage?.name || 'Interview';
        const interviewerName = fb.interviewer?.name || 'Interviewer';
        const recLabel = this.formatStatusLabel(fb.recommendation);
        items.push({
          id: `comp-feedback-${fb.id}`,
          type: 'PIPELINE',
          title: `Interview Feedback Submitted: ${cName}`,
          body: `${interviewerName} submitted ${stageName} feedback for ${cName} (${roleTitle}) — ${recLabel} (${fb.overallRating}/5).`,
          read: false,
          entityType: 'APPLICATION',
          entityId: app.id,
          actionUrl: '/candidates',
          createdAt: fb.submittedAt || fb.updatedAt,
        });
      }

      if (!isOpsOrManager) continue;

      if (app.decision?.decision === 'SELECTED' || app.status === 'SELECTED') {
        const selRole = app.decision?.offerDesignation || roleTitle;
        items.push({
          id: `comp-decision-sel-${app.decision?.id || app.id}`,
          type: 'DECISION',
          title: `Candidate Selected: ${cName}`,
          body: `${cName} was selected for ${selRole}.${
            app.offer ? '' : ' Ready to generate an offer letter.'
          }`,
          read: false,
          entityType: 'APPLICATION',
          entityId: app.id,
          actionUrl: app.offer ? `/offers/${app.offer.id}` : '/offers',
          createdAt:
            app.decision?.createdAt || app.completedAt || app.stageEnteredAt,
        });
      }

      const offer = app.offer;
      const offerMeta = offer ? offerMetaByStatus[offer.status] : undefined;
      if (offer && offerMeta) {
        items.push({
          id: `comp-offer-${offerMeta.slug}-${offer.id}`,
          type: 'OFFER',
          title: `${offerMeta.titlePrefix}: ${cName}`,
          body: offerMeta.bodyFn(cName, roleTitle, offer),
          read: false,
          entityType: 'OFFER',
          entityId: offer.id,
          actionUrl: `/offers/${offer.id}`,
          createdAt: offerMeta.atFn(offer),
        });
      }

      const joining = offer?.joining;
      if (
        joining &&
        (joining.status === 'READY_TO_JOIN' || joining.status === 'JOINED')
      ) {
        items.push({
          id: `comp-joining-${joining.id}-${joining.status}`,
          type: 'JOINING',
          title:
            joining.status === 'JOINED'
              ? `Candidate Joined: ${cName}`
              : `Onboarding Ready: ${cName}`,
          body:
            joining.status === 'JOINED'
              ? `${cName} has completed joining for ${roleTitle}.`
              : `${cName} completed onboarding tasks and is ready to join (${roleTitle}).`,
          read: false,
          entityType: 'JOINING',
          entityId: joining.id,
          actionUrl: `/candidates/${app.candidateId}/joining`,
          createdAt: joining.updatedAt || joining.createdAt,
        });
      }
    }
  }

  private emitCompanyOpsAndRewardNotifications(
    items: NotificationItem[],
    completedAttempts: any[],
    completedVideos: any[],
    bgvProfiles: any[],
    rewards: any[],
    bypassFlags: any[],
  ) {
    for (const attempt of completedAttempts) {
      const aTitle = attempt.assessment?.title || 'Hiring Assessment';
      const cName =
        attempt.candidateProfile?.name ||
        attempt.application?.candidate?.name ||
        'Candidate';
      const pct = Math.round(Number(attempt.percentage ?? 0));
      items.push({
        id: `comp-assess-done-${attempt.id}`,
        type: 'ASSESSMENT',
        title: `Assessment Completed: ${cName}`,
        body: `${cName} submitted ${aTitle} (${pct}% score — ${
          attempt.passed ? 'Passed' : 'Below cutoff'
        }).`,
        read: false,
        entityType: 'ASSESSMENT',
        entityId: attempt.assessmentId,
        actionUrl: `/assessments/${attempt.assessmentId}`,
        createdAt: attempt.completedAt || attempt.updatedAt,
      });
    }

    for (const vi of completedVideos) {
      const cName =
        vi.candidateProfile?.name ||
        vi.application?.candidate?.name ||
        'Candidate';
      const mTitle = vi.mandate?.title || 'Mandate';
      const interviewerName = vi.interviewer?.name || 'Interviewer';
      items.push({
        id: `comp-video-done-${vi.id}`,
        type: 'PIPELINE',
        title: `Video Interview Completed: ${cName}`,
        body: `${interviewerName} completed the video interview with ${cName} for ${mTitle}${
          vi.recommendation
            ? ` (${this.formatStatusLabel(vi.recommendation)})`
            : ''
        }.`,
        read: false,
        entityType: 'VIDEO',
        entityId: vi.id,
        actionUrl: `/assessments/video/${vi.id}`,
        createdAt: vi.endedAt || vi.updatedAt || vi.scheduledAt,
      });
    }

    const bgvMetaByStatus: Record<
      string,
      {
        slug: string;
        titleFn: (cName: string, risk: string) => string;
        bodyFn: (cName: string, risk: string) => string;
        atFn: (bgv: any) => Date;
      }
    > = {
      IN_PROGRESS: {
        slug: 'progress',
        titleFn: (cName) => `BGV Checks Running: ${cName}`,
        bodyFn: (cName) =>
          `${cName} granted background verification consent. Checks are in progress.`,
        atFn: (b) => b.consentedAt || b.updatedAt || b.createdAt,
      },
      NEEDS_REVIEW: {
        slug: 'review',
        titleFn: (cName) => `BGV Review Needed: ${cName}`,
        bodyFn: (cName) =>
          `Background verification for ${cName} flagged an item requiring HR review.`,
        atFn: (b) => b.updatedAt || b.createdAt,
      },
      COMPLETED: {
        slug: 'done',
        titleFn: (cName, risk) => `BGV Completed (${risk}): ${cName}`,
        bodyFn: (cName, risk) =>
          `Background verification report for ${cName} is finalized with risk rating ${risk}.`,
        atFn: (b) => b.completedAt || b.updatedAt || b.createdAt,
      },
    };

    for (const bgv of bgvProfiles) {
      const meta = bgvMetaByStatus[bgv.status];
      if (!meta) continue;
      const cName = bgv.candidate?.name || 'Candidate';
      const risk = bgv.riskScore || 'GREEN';
      items.push({
        id: `comp-bgv-${meta.slug}-${bgv.id}`,
        type: 'BGV',
        title: meta.titleFn(cName, risk),
        body: meta.bodyFn(cName, risk),
        read: false,
        entityType: 'BGV',
        entityId: bgv.id,
        actionUrl: `/bgv/${bgv.id}`,
        createdAt: meta.atFn(bgv),
      });
    }

    for (const rew of rewards) {
      const rStatus = rew.status;
      const rAmount = rew.rewardAmount
        ? Number(rew.rewardAmount).toLocaleString('en-IN')
        : '0';
      const rName = rew.recruiter?.name || 'Talent Scout';
      const cName = rew.referral?.candidateProfile?.name || 'Candidate';
      const mTitle = rew.referral?.mandate?.title || 'Mandate';

      const rewardTitle =
        rStatus === 'PENDING_APPROVAL' || rStatus === 'ELIGIBLE'
          ? `Referral Reward Approval Needed: ₹${rAmount}`
          : rStatus === 'APPROVED'
            ? `Reward Approved: ₹${rAmount}`
            : rStatus === 'PAID'
              ? `Reward Disbursed: ₹${rAmount}`
              : `Reward Disputed: ₹${rAmount}`;

      items.push({
        id: `comp-rew-${rew.id}-${rStatus}`,
        type: 'REWARD',
        title: rewardTitle,
        body:
          rStatus === 'PAID'
            ? `Disbursed ₹${rAmount} referral reward to ${rName} for placing ${cName} (${mTitle}).`
            : rStatus === 'DISPUTED'
              ? `Dispute flagged on ₹${rAmount} referral reward for ${cName} (${mTitle}). Review required.`
              : `₹${rAmount} referral reward for ${rName} (placing ${cName} on ${mTitle}) is ${this.formatStatusLabel(
                  rStatus,
                ).toLowerCase()}.`,
        read: false,
        entityType: 'REWARD',
        entityId: rew.id,
        actionUrl: '/mandates/rewards',
        createdAt: rew.paidAt || rew.approvedAt || rew.eligibleAt || rew.updatedAt,
      });
    }

    for (const flag of bypassFlags) {
      items.push({
        id: `comp-bypass-${flag.id}`,
        type: 'BYPASS_ALERT',
        title: `Hire Verification Alert (${flag.riskLevel})`,
        body: flag.description,
        read: false,
        entityType: 'REFERRAL',
        entityId: flag.id,
        actionUrl: `/mandates/${flag.mandateId}/referrals`,
        createdAt: flag.createdAt,
      });
    }
  }

  async getUnreadCount(user: any): Promise<{ unreadCount: number }> {
    try {
      return { unreadCount: await this.countUnread(user) };
    } catch (err: any) {
      this.logger.warn(`Unread count query failed, counting the list instead: ${err?.message}`);
      const res = await this.findAll(user, { unreadOnly: true, limit: 1 });
      return { unreadCount: res.meta.total };
    }
  }

  private async countUnread(user: any): Promise<number> {
    const userType =
      user?.userType || (user?.orgId ? 'COMPANY_USER' : 'RECRUITER');
    const principalKey = this.resolveVirtualPrincipalKey(user, userType);
    const inMemoryPrefix = `${principalKey}::`;
    const readState = {
      principalKey,
      readBefore: this.readAllBeforeByPrincipal.get(principalKey) || null,
      readItemIds: Array.from(this.readItemIds)
        .filter((key) => key.startsWith(inMemoryPrefix))
        .map((key) => key.slice(inMemoryPrefix.length)),
    };

    let query: Prisma.Sql;
    if (userType === 'COMPANY_USER' || userType === 'COMPANY_ADMIN') {
      query = companyUnreadCountSql(user, this.companyAccess(user), readState);
    } else if (userType === 'RECRUITER') {
      const identity = await this.resolveCandidateIdentity(user, false);
      query = recruiterUnreadCountSql(user.id, identity, readState);
    } else if (userType === 'CANDIDATE') {
      const identity = await this.resolveCandidateIdentity(user, true);
      query = candidateUnreadCountSql(identity, readState);
    } else {
      return 0;
    }
    const [row] = await this.prisma.$queryRaw<{ unreadCount: number }[]>(query);
    return row.unreadCount;
  }

  async markAsRead(user: any, ids: string[]) {
    const userType =
      user?.userType || (user?.orgId ? 'COMPANY_USER' : 'RECRUITER');

    const cleanIds = ids
      .filter((id) => typeof id === 'string' && id.trim().length > 0)
      .slice(0, 100);
    if (cleanIds.length === 0) {
      return { success: true };
    }

    if ((userType === 'COMPANY_USER' || userType === 'COMPANY_ADMIN') && user?.id) {
      await this.prisma.notification
        .updateMany({
          where: { id: { in: cleanIds }, userId: user.id },
          data: { read: true },
        })
        .catch(() => null);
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
      await this.prisma.notification
        .updateMany({
          where: { userId: user.id, read: false },
          data: { read: true },
        })
        .catch(() => null);
    }

    const principalKey = this.resolveVirtualPrincipalKey(user, userType);
    const items =
      userType === 'COMPANY_USER' || userType === 'COMPANY_ADMIN'
        ? await this.buildCompanyNotifications(user)
        : userType === 'RECRUITER'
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
