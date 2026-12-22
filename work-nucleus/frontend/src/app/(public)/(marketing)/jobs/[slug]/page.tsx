import type { Metadata } from "next";
import { buildPublicJobExcerpt, fetchUnifiedPublicJob } from "@/lib/public-job";
import { PublicJobView } from "./public-job-view";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: { slug: string };
}): Promise<Metadata> {
  let job: Awaited<ReturnType<typeof fetchUnifiedPublicJob>>;
  try {
    job = await fetchUnifiedPublicJob(params.slug);
  } catch {
    return {
      title: "Open Role",
      description:
        "View role details and apply or refer directly on QuestEdge.",
    };
  }
  const baseUrl = (process.env.APP_BASE_URL || "https://questedge.in").replace(
    /\/+$/,
    "",
  );

  if (!job) {
    return {
      title: "Job Not Found",
      robots: { index: false, follow: false },
    };
  }

  const pageTitle = `${job.title} at ${job.organization}`;
  const description = buildPublicJobExcerpt(job);
  const canonical = `${baseUrl}/jobs/${encodeURIComponent(job.slug)}`;

  return {
    title: pageTitle,
    description,
    alternates: { canonical },
    openGraph: {
      title: `${pageTitle} | QuestEdge`,
      description,
      url: canonical,
      type: "website",
      siteName: "QuestEdge",
    },
    twitter: {
      card: "summary_large_image",
      title: `${pageTitle} | QuestEdge`,
      description,
    },
    ...(job.isClosed ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function PublicJobPage({
  params,
}: {
  params: { slug: string };
}) {
  const job = await fetchUnifiedPublicJob(params.slug);
  const baseUrl = (process.env.APP_BASE_URL || "https://questedge.in").replace(
    /\/+$/,
    "",
  );

  const jsonLd =
    job && !job.isClosed
      ? {
          "@context": "https://schema.org/",
          "@type": "JobPosting",
          title: job.title,
          description: buildPublicJobExcerpt(job),
          datePosted: job.publishedAt || undefined,
          validThrough: job.applicationDeadline || undefined,
          employmentType: job.employmentType || undefined,
          hiringOrganization: {
            "@type": "Organization",
            name: job.organization,
            sameAs: job.organizationProfile?.website || undefined,
          },
          ...(job.workModel?.toLowerCase() === "remote"
            ? { jobLocationType: "TELECOMMUTE" }
            : job.location
            ? {
                jobLocation: {
                  "@type": "Place",
                  address: {
                    "@type": "PostalAddress",
                    addressLocality: job.location,
                  },
                },
              }
            : {}),
          url: `${baseUrl}/jobs/${encodeURIComponent(job.slug)}`,
        }
      : null;

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
          }}
        />
      )}
      <PublicJobView initialJob={job} />
    </>
  );
}
