const SYNCED_SOURCES = ["Greenhouse", "Lever", "Ashby", "Remotive", "RemoteOK"];

export function SyncedSourcesStrip() {
  return (
    <section
      aria-label="Job sources synced into QuestEdge"
      className="border-y border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] py-10"
    >
      <div className="mx-auto flex max-w-[1200px] flex-col items-center gap-5 px-5 sm:px-8 xl:px-0">
        <span className="text-center text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--qe-text-muted)]">
          Career boards synced in portal
        </span>
        <div className="flex flex-wrap items-center justify-center gap-x-10 gap-y-4 sm:gap-x-16">
          {SYNCED_SOURCES.map((source) => (
            <span
              key={source}
              className="text-[19px] font-bold leading-7 tracking-[-0.02em] text-[var(--qe-text-muted)] sm:text-[22px]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {source}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
