import Link from "next/link";
import { ArrowRight, MapPin } from "lucide-react";
import { formatMandateRewardLabel, type Mandate } from "@/lib/marketplace-api";
import {
  formatLocationParts,
  previewGridClass,
} from "@/components/landing/shared/public-mandates";

interface PreviewMandate {
  id: string;
  domain: string;
  isLive: boolean;
  title: string;
  locationText: string;
  workModel: string | null;
  rewardValue: string;
  rewardUnit: string;
  highlighted: boolean;
}

const EXAMPLE_MANDATES: PreviewMandate[] = [
  {
    id: "example-de",
    domain: "Engineering",
    isLive: false,
    title: "Senior Data Engineer",
    locationText: "Hyderabad",
    workModel: "Hybrid",
    rewardValue: "₹1,50,000",
    rewardUnit: "fixed example",
    highlighted: false,
  },
  {
    id: "example-em",
    domain: "Leadership",
    isLive: false,
    title: "Engineering Manager, Platform",
    locationText: "Bengaluru",
    workModel: "On-site",
    rewardValue: "8.33%",
    rewardUnit: "of CTC example",
    highlighted: true,
  },
  {
    id: "example-pd",
    domain: "Design",
    isLive: false,
    title: "Product Designer",
    locationText: "Remote",
    workModel: "India",
    rewardValue: "₹1,00,000",
    rewardUnit: "fixed example",
    highlighted: false,
  },
];

export function ScoutActiveMandates({ liveMandates }: { liveMandates: Mandate[] }) {
  const hasLiveMandates = liveMandates.length > 0;

  const mandates: PreviewMandate[] = hasLiveMandates
    ? liveMandates.map((m) => {
        const rewardLabel = formatMandateRewardLabel(
          m.referralRewardAmount,
          m.referralRewardType,
          m.currency,
        );
        const isPct = m.referralRewardType === "PERCENTAGE";
        const loc = formatLocationParts(m.location, m.workModel);
        return {
          id: m.id,
          domain: m.department || m.organization?.industry || "Role",
          isLive: true,
          title: m.title,
          locationText: loc.location,
          workModel: loc.workModel,
          rewardValue: isPct && m.referralRewardAmount
            ? `${Number(m.referralRewardAmount)}%`
            : rewardLabel || "Shared in mandate details",
          rewardUnit: isPct
            ? "of hired CTC"
            : rewardLabel
              ? "fixed"
              : "",
          highlighted: false,
        };
      })
    : EXAMPLE_MANDATES;

  return (
    <section
      id="mandates"
      aria-labelledby="active-mandates-heading"
      className="scroll-mt-20 border-t border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] py-16 lg:py-[96px]"
    >
      <div className="mx-auto flex max-w-[1200px] flex-col gap-10 px-5 sm:px-8 xl:px-0">
        {/* Header */}
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <div className="flex flex-col gap-3">
            <span className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--qe-brand-primary)]">
              {hasLiveMandates ? "Open mandates" : "Sample mandate formats"}
            </span>
            <h2
              id="active-mandates-heading"
              className="text-[32px] font-extrabold leading-[40px] tracking-[-0.03em] text-[var(--qe-text-primary)] sm:text-[40px] sm:leading-[48px]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {hasLiveMandates
                ? mandates.some((m) => m.rewardUnit !== "")
                  ? "Open roles, rewards shown upfront"
                  : "Open mandates ready for referrals"
                : "Reward structures shown upfront"}
            </h2>
          </div>

          <Link
            href="/jobs"
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap pb-1 text-[15px] font-semibold leading-5 text-[var(--qe-brand-primary)] transition-colors hover:text-[var(--qe-brand-primary-hover)]"
          >
            <span>Browse all mandates</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>

        <div className={previewGridClass(mandates.length)}>
          {mandates.map((mandate) => (
            <div
              key={mandate.id}
              className={`min-w-0 flex flex-col justify-between gap-5 rounded-[16px] bg-[var(--qe-bg-canvas)] ${
                mandate.highlighted
                  ? "border-2 border-[var(--qe-brand-accent)] p-[27px] shadow-[0_24px_48px_-20px_rgba(5,150,105,0.28)]"
                  : "border border-[var(--qe-border-subtle)] p-7"
              }`}
            >
              <div className="flex flex-col gap-5">
                <div className="flex h-[26px] items-center justify-between gap-2">
                  <span className="rounded-full border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-surface)] px-2.5 py-1 text-[13px] font-medium leading-[18px] text-[var(--qe-text-secondary)]">
                    {mandate.domain}
                  </span>

                  {mandate.isLive ? (
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-medium leading-4 text-[var(--qe-text-secondary)]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--qe-brand-accent)]" />
                      Open
                    </span>
                  ) : (
                    <span className="rounded-full border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-surface)] px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-[var(--qe-text-muted)]">
                      Example
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-2.5">
                  <h3
                    className="text-[21px] font-extrabold leading-7 tracking-[-0.02em] text-[var(--qe-text-primary)]"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    {mandate.title}
                  </h3>
                  <div
                    className="flex min-w-0 items-center gap-1.5 text-[15px] leading-[22px] text-[var(--qe-text-secondary)]"
                    title={
                      mandate.workModel
                        ? `${mandate.locationText} · ${mandate.workModel}`
                        : mandate.locationText
                    }
                  >
                    <MapPin className="h-4 w-4 shrink-0 text-[var(--qe-text-muted)]" aria-hidden="true" />
                    <span className="truncate">{mandate.locationText}</span>
                    {mandate.workModel && (
                      <span className="shrink-0 whitespace-nowrap">
                        · {mandate.workModel}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-1 border-t border-[var(--qe-border-subtle)] pt-4">
                  <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--qe-text-muted)]">
                    Reward per hire
                  </span>
                  <div className="flex items-baseline gap-2">
                    <span
                      className={
                        mandate.rewardUnit === ""
                          ? "text-[15px] font-medium leading-6 text-[var(--qe-text-secondary)]"
                          : "text-[28px] font-bold leading-9 tracking-[-0.02em] text-[var(--qe-brand-primary)] sm:text-[30px] sm:leading-[38px]"
                      }
                      style={
                        mandate.rewardUnit === ""
                          ? undefined
                          : {
                              fontFamily: "var(--font-display)",
                              fontVariantNumeric: "tabular-nums",
                            }
                      }
                    >
                      {mandate.rewardValue}
                    </span>
                    {mandate.rewardUnit && (
                      <span className="text-[14px] leading-5 text-[var(--qe-text-muted)]">
                        {mandate.rewardUnit}
                      </span>
                    )}
                  </div>
                </div>

                <a
                  href={
                    mandate.isLive
                      ? `/auth/login?returnTo=${encodeURIComponent(`/recruiter/mandates/${mandate.id}`)}`
                      : "/auth/login?returnTo=/recruiter/discover"
                  }
                  className="inline-flex h-[46px] items-center justify-center rounded-[8px] bg-[var(--qe-bg-inverse)] text-[15px] font-semibold leading-5 text-[var(--qe-text-inverse)] transition-opacity hover:opacity-90"
                >
                  Refer candidate
                </a>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
