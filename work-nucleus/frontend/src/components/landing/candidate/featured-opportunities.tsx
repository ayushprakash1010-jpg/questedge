import Link from "next/link";
import { ArrowRight, MapPin } from "lucide-react";
import { getMandateSharePath, type Mandate } from "@/lib/marketplace-api";
import {
  formatCompensationRange,
  formatLocationParts,
  previewGridClass,
} from "@/components/landing/shared/public-mandates";
import { RoleSearchBar } from "@/components/landing/shared/role-search-bar";

interface PreviewRole {
  id: string;
  sourceLabel: string;
  isLive: boolean;
  highlighted: boolean;
  hasCompensation?: boolean;
  title: string;
  locationText: string;
  workModel: string | null;
  compensation: string;
  href: string;
}

const EXAMPLE_ROLES: PreviewRole[] = [
  {
    id: "example-frontend",
    sourceLabel: "Example · Engineering",
    isLive: false,
    highlighted: false,
    title: "Senior Frontend Engineer",
    locationText: "Pune",
    workModel: "Hybrid",
    compensation: "₹28L–₹38L",
    href: "/jobs?q=Frontend",
  },
  {
    id: "example-pm",
    sourceLabel: "Example · Product",
    isLive: false,
    highlighted: true,
    title: "Product Manager, Payments",
    locationText: "Bengaluru",
    workModel: "On-site",
    compensation: "₹38L–₹52L",
    href: "/jobs?q=Product+Manager",
  },
  {
    id: "example-ds",
    sourceLabel: "Example · Data",
    isLive: false,
    highlighted: false,
    title: "Data Scientist",
    locationText: "Remote",
    workModel: "India",
    compensation: "₹24L–₹34L",
    href: "/jobs?q=Data+Scientist",
  },
];

export function FeaturedOpportunities({
  liveMandates,
  id = "jobs",
  showSearch = false,
}: {
  liveMandates: Mandate[];
  id?: string;
  showSearch?: boolean;
}) {
  const hasLiveRoles = liveMandates.length > 0;

  const roles: PreviewRole[] = hasLiveRoles
    ? liveMandates.map((m) => {
        const comp = formatCompensationRange(
          m.compensationMin,
          m.compensationMax,
          m.currency,
        );
        const loc = formatLocationParts(m.location, m.workModel);
        return {
          id: m.id,
          sourceLabel: m.organization?.name || m.department || "Company mandate",
          isLive: true,
          highlighted: false,
          hasCompensation: Boolean(comp),
          title: m.title,
          locationText: loc.location,
          workModel: loc.workModel,
          compensation: comp || "Compensation shared on role",
          href: getMandateSharePath(m),
        };
      })
    : EXAMPLE_ROLES;

  return (
    <section
      id={id}
      aria-labelledby="featured-roles-heading"
      className="scroll-mt-20 bg-[var(--qe-bg-surface)] py-16 lg:py-[96px]"
    >
      <div className="mx-auto flex max-w-[1200px] flex-col gap-10 px-5 sm:px-8 xl:px-0">
        {/* Section Header */}
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <div className="flex flex-col gap-3">
            <span className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--qe-brand-primary)]">
              Featured roles
            </span>
            <h2
              id="featured-roles-heading"
              className="text-[32px] font-extrabold leading-[40px] tracking-[-0.03em] text-[var(--qe-text-primary)] sm:text-[40px] sm:leading-[48px]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {hasLiveRoles ? "Open company roles" : "Sample open roles"}
            </h2>
            <p className="text-[17px] leading-[26px] text-[var(--qe-text-secondary)]">
              {hasLiveRoles
                ? "Active roles published on QuestEdge — apply directly or request a referral."
                : "Illustrative role formats — browse active company openings in the jobs directory."}
            </p>
          </div>

          <Link
            href="/jobs"
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap pb-1 text-[15px] font-semibold leading-5 text-[var(--qe-brand-primary)] transition-colors hover:text-[var(--qe-brand-primary-hover)]"
          >
            <span>Browse all jobs</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>

        {showSearch && <RoleSearchBar />}

        <div className={previewGridClass(roles.length)}>
          {roles.map((role) => (
            <div
              key={role.id}
              className={`min-w-0 flex flex-col justify-between gap-5 rounded-[16px] bg-[var(--qe-bg-canvas)] ${
                role.highlighted
                  ? "border-2 border-[var(--qe-brand-accent)] p-[27px] shadow-[0_24px_48px_-20px_rgba(5,150,105,0.28)]"
                  : "border border-[var(--qe-border-subtle)] p-7"
              }`}
            >
              <div className="flex flex-col gap-5">
                <div className="flex h-6 items-center justify-between gap-2">
                  <span className="truncate text-[13px] font-medium leading-4 text-[var(--qe-text-secondary)]">
                    {role.sourceLabel}
                  </span>

                  {role.isLive ? (
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--qe-brand-primary-subtle)] px-2.5 py-1 text-[13px] font-semibold leading-4 text-[var(--qe-brand-ink)]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--qe-brand-accent)]" />
                      Live
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-full border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-surface)] px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-[var(--qe-text-muted)]">
                      Example
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-2.5">
                  <h3
                    className="text-[21px] font-extrabold leading-7 tracking-[-0.02em] text-[var(--qe-text-primary)]"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    {role.title}
                  </h3>
                  <div
                    className="flex min-w-0 items-center gap-1.5 text-[15px] leading-[22px] text-[var(--qe-text-secondary)]"
                    title={
                      role.workModel
                        ? `${role.locationText} · ${role.workModel}`
                        : role.locationText
                    }
                  >
                    <MapPin className="h-4 w-4 shrink-0 text-[var(--qe-text-muted)]" aria-hidden="true" />
                    <span className="truncate">{role.locationText}</span>
                    {role.workModel && (
                      <span className="shrink-0 whitespace-nowrap">
                        · {role.workModel}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-5">
                <div
                  className={
                    role.hasCompensation !== false
                      ? "text-[18px] font-bold leading-6 text-[var(--qe-text-primary)]"
                      : "text-[15px] font-medium leading-6 text-[var(--qe-text-secondary)]"
                  }
                  style={
                    role.hasCompensation !== false
                      ? { fontFamily: "var(--font-display)", fontVariantNumeric: "tabular-nums" }
                      : undefined
                  }
                >
                  {role.compensation}
                </div>
                <Link
                  href={role.href}
                  className="inline-flex h-[46px] items-center justify-center rounded-[8px] bg-[var(--qe-bg-inverse)] text-[15px] font-semibold leading-5 text-[var(--qe-text-inverse)] transition-opacity hover:opacity-90"
                >
                  {role.isLive ? "View role" : "Explore similar"}
                </Link>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
