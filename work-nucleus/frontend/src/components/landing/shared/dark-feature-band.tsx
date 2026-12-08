import Link from "next/link";
import { ArrowRight } from "lucide-react";

export interface FeaturePill {
  icon: React.ReactNode;
  label: string;
}

interface DarkFeatureBandProps {
  headingPrefix: string;
  headingAccent: string;
  description: string;
  pills: FeaturePill[];
  ctaLabel: string;
  ctaHref: string;
  externalAuth?: boolean;
  tone?: "navy" | "forest";
  reverse?: boolean;
  children: React.ReactNode;
}

export function DarkFeatureBand({
  headingPrefix,
  headingAccent,
  description,
  pills,
  ctaLabel,
  ctaHref,
  externalAuth = true,
  tone = "navy",
  reverse = false,
  children,
}: DarkFeatureBandProps) {
  const ctaClass =
    "inline-flex h-[52px] items-center justify-center gap-2 rounded-[8px] bg-[var(--qe-brand-accent)] px-6 text-[16px] font-semibold leading-5 text-[var(--qe-bg-inverse)] transition-opacity hover:opacity-95 w-full sm:w-auto";
  const bgClass =
    tone === "forest" ? "bg-[var(--qe-brand-secondary)]" : "bg-[var(--qe-bg-inverse)]";
  const accentClass =
    tone === "forest"
      ? "text-[var(--qe-border-brand-subtle)]"
      : "text-[var(--qe-brand-accent)]";
  const directionClass = reverse ? "lg:flex-row-reverse" : "lg:flex-row";

  return (
    <section className={`${bgClass} py-16 lg:py-[104px]`}>
      <div
        className={`mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-12 px-5 sm:px-8 ${directionClass} lg:items-center lg:gap-20 xl:px-0`}
      >
        <div className="flex w-full flex-col items-start gap-7 lg:max-w-[560px]">
          <h2
            className="text-[32px] font-extrabold leading-[40px] tracking-[-0.03em] text-[var(--qe-text-inverse)] sm:text-[44px] sm:leading-[52px]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {headingPrefix}{" "}
            <span className={accentClass}>{headingAccent}</span>
          </h2>

          <p className="max-w-[500px] text-[17px] leading-[27px] text-[#CBD5E1]">
            {description}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            {pills.map((pill) => (
              <div
                key={pill.label}
                className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-2 text-[14px] font-medium leading-5 text-[var(--qe-text-inverse)]"
              >
                <span className={`shrink-0 ${accentClass}`}>{pill.icon}</span>
                <span>{pill.label}</span>
              </div>
            ))}
          </div>

          {externalAuth ? (
            <a href={ctaHref} className={ctaClass}>
              <span>{ctaLabel}</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </a>
          ) : (
            <Link href={ctaHref} className={ctaClass}>
              <span>{ctaLabel}</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </Link>
          )}
        </div>

        <div className="w-full lg:w-[480px] lg:shrink-0">{children}</div>
      </div>
    </section>
  );
}
