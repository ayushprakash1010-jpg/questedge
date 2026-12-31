import type { Mandate, PaginatedResult } from "@/lib/marketplace-api";

export interface PublicJobLink {
  slug: string;
  updatedAt: string;
}

const PAGE_SIZE = 100;
/** Search engines accept 50,000 links in one sitemap. */
const MAX_PAGES = 100;

/**
 * Links to every role on the public job board. The server leaves drafts, closed and invite-only
 * roles and the sample roles of demo accounts out of that list. Only the link and its date are kept.
 */
export async function collectPublicJobLinks(
  loadPage: (page: number, pageSize: number) => Promise<PaginatedResult<Mandate>>,
): Promise<PublicJobLink[]> {
  const links = new Map<string, PublicJobLink>();
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { data, meta } = await loadPage(page, PAGE_SIZE);
    for (const job of data) {
      if (job.status !== "ACTIVE") continue;
      const slug = job.publicSlug || job.id;
      links.set(slug, { slug, updatedAt: job.updatedAt });
    }
    if (!meta.hasNextPage) break;
  }
  return Array.from(links.values());
}
