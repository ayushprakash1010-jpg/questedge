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
  children,
}: DarkFeatureBandProps) {
  const ctaClass =
    "inline-flex h-[52px] items-center justify-center gap-2 rounded-[8px] bg-[var(--qe-brand-accent)] px-6 text-[16px] font-semibold leading-5 text-[var(--qe-bg-inverse)] transition-opacity hover:opacity-95 w-full sm:w-auto";

  return (
    <section className="bg-[var(--qe-bg-inverse)] py-16 lg:py-[104px]">
      <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-12 px-5 sm:px-8 lg:flex-row lg:items-center lg:gap-20 xl:px-0">
        {/* Copy Column */}
        <div className="flex w-full flex-col items-start gap-7 lg:max-w-[560px]">
          <h2
            className="text-[32px] font-extrabold leading-[40px] tracking-[-0.03em] text-[var(--qe-text-inverse)] sm:text-[44px] sm:leading-[52px]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {headingPrefix}{" "}
            <span className="text-[var(--qe-brand-accent)]">{headingAccent}</span>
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
                <span className="shrink-0 text-[var(--qe-brand-accent)]">{pill.icon}</span>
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

        {/* Visual Card Slot */}
        <div className="w-full lg:w-[480px] lg:shrink-0">{children}</div>
      </div>
    </section>
  );
}
