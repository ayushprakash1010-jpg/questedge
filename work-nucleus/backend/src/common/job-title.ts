interface TitledApplication {
  mandate?: { title?: string | null } | null;
  hiringPlan?: object | null;
}

/**
 * Puts the job's current title on `application.hiringPlan`.
 *
 * The hiring plan behind a mandate gets a copy of the mandate's title when its pipeline first
 * opens, and the job can be renamed after that. The old title may hold a client code, so it must
 * not reach an offer. An application without a mandate keeps its plan's own title.
 *
 * Load the mandate's `title`, or nothing changes.
 */
export function withCurrentJobTitle<T extends TitledApplication | null | undefined>(
  application: T,
): T {
  const title = application?.mandate?.title;
  const plan = application?.hiringPlan;
  if (!title || !plan) return application;
  return {
    ...application,
    hiringPlan: {
      ...plan,
      // Only the fields that were loaded, so a public response gets nothing extra
      ...('title' in plan && { title }),
      ...('designation' in plan && { designation: title }),
    },
  };
}
