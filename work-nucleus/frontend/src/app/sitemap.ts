import { MetadataRoute } from "next";
import { getApiUrl } from "@/lib/api-url";
import type { Mandate, PaginatedResult } from "@/lib/marketplace-api";
import { collectPublicJobLinks } from "@/lib/public-job-links";
import { sendRequest } from "@/lib/request";
import { loadWithCopy, type CopyLimits } from "@/lib/stored-copy";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const JOB_LINKS_COPY: CopyLimits = {
  freshMs: 15 * 60_000,
  // Only links and dates, so an old copy is still better than none.
  usableMs: 7 * 24 * 60 * 60_000,
  waitMs: 20_000,
};

function loadJobPage(page: number, pageSize: number): Promise<PaginatedResult<Mandate>> {
  return sendRequest(
    `${getApiUrl()}/api/v1/mandates/public?page=${page}&limit=${pageSize}`,
    { cache: "no-store" },
    async (res) => {
      if (!res.ok) throw new Error(`Job list failed (HTTP ${res.status})`);
      return res.json();
    },
    { timeoutMs: 25_000, maxTries: 2 },
  );
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = (process.env.APP_BASE_URL || "https://questedge.in").replace(/\/+$/, "");
  const now = new Date();
  // When this fails the request fails, and search engines keep the sitemap they have.
  const jobLinks = await loadWithCopy(
    ["public-job-links"],
    () => collectPublicJobLinks(loadJobPage),
    JOB_LINKS_COPY,
  );

  return [
    {
      url: baseUrl,
      lastModified: now,
      changeFrequency: "daily",
      priority: 1.0,
    },
    {
      url: `${baseUrl}/for-candidates`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/companies`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/scouts`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/jobs`,
      lastModified: now,
      changeFrequency: "hourly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/contact`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${baseUrl}/privacy-policy`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/terms-of-service`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/cookie-policy`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/gdpr`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    ...jobLinks.map(({ slug, updatedAt }) => ({
      url: `${baseUrl}/jobs/${encodeURIComponent(slug)}`,
      lastModified: updatedAt,
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
  ];
}
