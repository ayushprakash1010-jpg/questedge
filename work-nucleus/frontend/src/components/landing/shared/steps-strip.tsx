export interface StepItem {
  number: string;
  title: string;
  description: string;
}

interface StepsStripProps {
  eyebrow: string;
  heading: string;
  variant?: "canvas" | "surface";
  borderTop?: boolean;
  steps: StepItem[];
}

export function StepsStrip({
  eyebrow,
  heading,
  variant = "canvas",
  borderTop = false,
  steps,
}: StepsStripProps) {
  const bgClass =
    variant === "surface"
      ? "bg-[var(--qe-bg-surface)]"
      : "bg-[var(--qe-bg-canvas)]";
  const borderClass = borderTop ? "border-t border-[var(--qe-border-subtle)]" : "";

  return (
    <section className={`${bgClass} ${borderClass} py-16 lg:py-[104px]`}>
      <div className="mx-auto flex max-w-[1200px] flex-col gap-12 px-5 sm:px-8 lg:gap-14 xl:px-0">
        <div className="flex max-w-[760px] flex-col gap-3">
          <span className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--qe-brand-primary)]">
            {eyebrow}
          </span>
          <h2
            className="text-[30px] font-extrabold leading-[38px] tracking-[-0.03em] text-[var(--qe-text-primary)] sm:text-[40px] sm:leading-[48px]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {heading}
          </h2>
        </div>

        <div className="grid gap-10 md:grid-cols-3">
          {steps.map((step) => (
            <div
              key={step.number}
              className="flex flex-col gap-3.5 border-t-2 border-[var(--qe-brand-primary)] pt-6"
            >
              <span
                className="text-[14px] font-semibold leading-5 text-[var(--qe-brand-primary)]"
                style={{ fontFamily: "var(--font-mono)" }}
              >
                {step.number}
              </span>
              <h3
                className="text-[20px] font-extrabold leading-[26px] tracking-[-0.02em] text-[var(--qe-text-primary)]"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {step.title}
              </h3>
              <p className="text-[16px] leading-[25px] text-[var(--qe-text-secondary)]">
                {step.description}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
