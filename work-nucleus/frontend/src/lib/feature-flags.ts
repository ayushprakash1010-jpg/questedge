/**
 * Centralized launch feature flags for Company, Recruiter, and Candidate portal UI surfaces.
 *
 * Hides deferred v2 / post-hire HR modules and redundant navigation links cleanly in the UI
 * without removing underlying routes, APIs, components, or database models.
 * Set any flag back to `true` (or override via env) to re-enable immediately.
 */
export const PORTAL_LAUNCH_FLAGS = {
  company: {
    hiringPlans: false,
    training: false,
    appraisals: false,
    compensation: false,
    reports: false,
    sidebarNotifications: false,
    aiHiringBrief: false,
    assessments: true,
    resumeRanker: true,
    bgv: true,
    offers: true,
    financials: true,
  },
  recruiter: {
    sidebarNotifications: false,
  },
  candidate: {
    sidebarNotifications: false,
  },
} as const;
