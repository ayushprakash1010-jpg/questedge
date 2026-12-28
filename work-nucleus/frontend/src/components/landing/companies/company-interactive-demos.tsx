"use client";

import { useState } from "react";
import { ArrowRight, ChevronRight, Sparkles } from "lucide-react";
import {
  CompanyDashboardPreview,
  type CompanyPreviewPerson,
} from "@/components/landing/companies/company-dashboard-preview";

const ROLES = ["Product Designer", "Product Manager", "Frontend Engineer"] as const;
const STAGES = [
  "All candidates",
  "In review",
  "Shortlisted",
  "Interview",
  "Offer",
] as const;
const REQUIREMENTS = [
  "Mobile product design",
  "User research",
  "Design systems",
] as const;

interface ReviewFinding {
  quote: string;
  reason: string;
  ask?: boolean;
}

const REVIEWS: [ReviewFinding, ReviewFinding, ReviewFinding][] = [
  [
    {
      quote: "Redesigned the Android checkout flow for a grocery delivery app.",
      reason:
        "Maya redesigned a mobile checkout. Ask which design choices made the biggest difference.",
    },
    {
      quote: "Ran eight usability sessions and revised the checkout prototype.",
      reason:
        "Maya tested a prototype with users. Ask what changed after the sessions.",
    },
    {
      quote: "Used the existing component library for checkout screens.",
      reason:
        "Using a library is clear. Ask whether Maya has built or maintained shared components.",
      ask: true,
    },
  ],
  [
    {
      quote: "Built a responsive web dashboard for logistics teams.",
      reason:
        "The résumé describes web work. Ask Ayush for a native mobile example.",
      ask: true,
    },
    {
      quote: "Interviewed 12 dispatchers to map their daily workflows.",
      reason:
        "Ayush has conducted user interviews. Ask how the findings influenced the dashboard.",
    },
    {
      quote: "Maintained 45 Figma components across three product teams.",
      reason:
        "Ayush has maintained a shared library. Ask how teams requested changes.",
    },
  ],
  [
    {
      quote: "Designed the onboarding experience for a mobile banking app.",
      reason:
        "Leena has designed a mobile onboarding flow. Ask how she handled identity checks.",
    },
    {
      quote: "Partnered with researchers to refine the sign-up process.",
      reason:
        "Research collaboration is clear. Ask which sessions Leena led herself.",
      ask: true,
    },
    {
      quote: "Created accessible form controls for our mobile design library.",
      reason:
        "Leena built reusable mobile components. Ask how she tested their accessibility.",
    },
  ],
];

type SamplePerson = CompanyPreviewPerson;

const INITIAL_PEOPLE: SamplePerson[] = [
  { name: "Maya Shah", roleIndex: 0, stageIndex: 1, source: "Direct application" },
  { name: "Ayush Prakash", roleIndex: 0, stageIndex: 1, source: "Scout referral" },
  { name: "Leena Das", roleIndex: 0, stageIndex: 1, source: "Direct application" },
  {
    name: "Zoya Khan",
    roleIndex: 0,
    stageIndex: 3,
    source: "Scout referral",
    note: "Design lead · Clear explanation of the onboarding redesign.",
    next: "Portfolio interview · Thursday at 11 am.",
  },
  {
    name: "Neil Patel",
    roleIndex: 1,
    stageIndex: 2,
    source: "Direct application",
    note: "Product lead · Launched a new payments feature.",
    next: "Arrange a product case interview.",
  },
  {
    name: "Tara Roy",
    roleIndex: 1,
    stageIndex: 3,
    source: "Scout referral",
    note: "Product lead · Ask about measuring adoption.",
    next: "Case review · Friday at 3 pm.",
  },
  {
    name: "Ishan Sen",
    roleIndex: 1,
    stageIndex: 4,
    source: "Direct application",
    note: "Panel · Team agreed to extend an offer.",
    next: "Follow up on the offer by Friday.",
  },
  {
    name: "Asha Nair",
    roleIndex: 2,
    stageIndex: 1,
    source: "Direct application",
    note: "Engineering lead · Check experience with accessibility.",
    next: "Review the portfolio with the engineering lead.",
  },
  {
    name: "Kabir Jain",
    roleIndex: 2,
    stageIndex: 2,
    source: "Scout referral",
    note: "Engineering lead · Strong component testing examples.",
    next: "Schedule a technical conversation.",
  },
  {
    name: "Ria Bose",
    roleIndex: 2,
    stageIndex: 3,
    source: "Direct application",
    note: "Engineering lead · Discuss the performance audit.",
    next: "Technical interview · Wednesday at 4 pm.",
  },
  {
    name: "Sara Rao",
    roleIndex: 1,
    stageIndex: 1,
    source: "Direct application",
    note: "Product lead · Review product analytics experience.",
    next: "Read the project summary.",
  },
  {
    name: "Vikram Shah",
    roleIndex: 2,
    stageIndex: 4,
    source: "Scout referral",
    note: "Panel · Offer accepted.",
    next: "Confirm the joining date.",
  },
];

const AVATAR_TINTS = [
  "bg-[#d9f6e9] text-[#046748]",
  "bg-[#e7edfc] text-[#34548d]",
  "bg-[#fef3c7] text-[#92400e]",
];

function getInitials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("");
}

export function CompanyInteractiveDemos() {
  const [candidate, setCandidate] = useState(0);
  const [criterion, setCriterion] = useState(0);
  const [decisions, setDecisions] = useState<[number, number, number]>([0, 0, 0]);
  const [people, setPeople] = useState<SamplePerson[]>(() =>
    INITIAL_PEOPLE.map((p) => ({ ...p })),
  );
  const [roleFilter, setRoleFilter] = useState<string>("");
  const [stageFilter, setStageFilter] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);

  const activeFinding = REVIEWS[candidate][criterion];
  const candidateFirstName = people[candidate].name.split(" ")[0];

  function getCandidateInsight(personIdx: number) {
    if (personIdx < 3) {
      return (
        REVIEWS[personIdx].find((r) => r.ask)?.reason ??
        REVIEWS[personIdx][0].reason
      );
    }
    return people[personIdx]?.note ?? "";
  }

  function decide(nextStage: 1 | 2) {
    setDecisions((prev) => {
      const copy: [number, number, number] = [...prev];
      copy[candidate] = nextStage;
      return copy;
    });
    setPeople((prev) =>
      prev.map((p, idx) =>
        idx === candidate ? { ...p, stageIndex: nextStage } : p,
      ),
    );
    setSelectedIndex(candidate);
    setStageFilter(0);
    setRoleFilter("");
  }

  function resetDemo() {
    setCandidate(0);
    setCriterion(0);
    setDecisions([0, 0, 0]);
    setPeople(INITIAL_PEOPLE.map((p) => ({ ...p })));
    setRoleFilter("");
    setStageFilter(0);
    setSelectedIndex(0);
  }

  return (
    <>
      {/* Interactive AI Screening Section */}
      <section
        id="screening"
        className="scroll-mt-20 bg-[var(--qe-bg-canvas)] py-14 lg:py-[88px]"
      >
        <div className="mx-auto grid max-w-[1200px] items-center gap-10 px-5 sm:px-8 lg:grid-cols-[0.83fr_1.17fr] lg:gap-[6%] xl:px-0">
          <div className="flex flex-col items-start">
            <h2
              className="text-[32px] font-extrabold leading-[1.15] tracking-[-0.03em] text-[#0f172a] sm:text-[42px]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              AI-assisted. Human-led.
            </h2>
            <p className="mt-4 text-[17px] leading-[1.6] text-[#475569] sm:text-[18px]">
              QuestEdge AI highlights evidence in each résumé and flags what’s
              unclear. Your team decides who moves forward.
            </p>
            <p className="my-6 border-l-[3px] border-[#a7f3d0] pl-4 text-[15px] leading-[1.6] text-[#475569] sm:text-[16px]">
              Try reviewing a Product Designer for Studio Kite. Choose a
              candidate and a requirement to see the evidence behind each
              finding.
            </p>
            <a
              href="#dashboard"
              className="inline-flex items-center gap-2 text-[15px] font-semibold text-[#047857] hover:underline hover:underline-offset-4"
            >
              <span>See the hiring dashboard</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </a>
          </div>

          <div className="min-w-0 overflow-hidden rounded-[17px] border border-[#d6e3dd] bg-white text-[14px] shadow-[0_16px_42px_-22px_rgba(15,56,38,0.2)]">
            <div className="flex flex-wrap items-center gap-2.5 border-b border-[#dce8e3] bg-[#f6fbf8] px-4 py-4 sm:px-6">
              <strong
                className="flex items-center gap-2.5 text-[16px] font-bold tracking-[-0.025em] text-[#0f172a] sm:text-[18px]"
                style={{ fontFamily: "var(--font-display)" }}
              >
                <Sparkles className="h-5 w-5 text-[#047857]" aria-hidden="true" />
                <span>AI screening</span>
              </strong>
              <small className="ml-auto text-[13px] text-[#475569]">
                Interactive example
              </small>
            </div>

            <div className="p-4 sm:p-6">
              <div
                role="group"
                aria-label="Select a candidate"
                className="flex items-center gap-1 rounded-[10px] bg-[#f1f5f9] p-1"
              >
                {REVIEWS.map((_, idx) => {
                  const pressed = candidate === idx;
                  return (
                    <button
                      key={people[idx].name}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => setCandidate(idx)}
                      className={`flex flex-1 flex-col items-center justify-center gap-1 rounded-[7px] px-1.5 py-2 text-[13px] font-semibold transition-all sm:flex-row sm:gap-2 sm:text-[14px] ${
                        pressed
                          ? "bg-white text-[#0f172a] shadow-[0_1px_4px_rgba(15,23,42,0.12)]"
                          : "text-[#475569] hover:text-[#0f172a]"
                      }`}
                    >
                      <span
                        className={`inline-grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full text-[11px] font-bold ${AVATAR_TINTS[idx % 3]}`}
                      >
                        {getInitials(people[idx].name)}
                      </span>
                      <span className="truncate">{people[idx].name}</span>
                    </button>
                  );
                })}
              </div>

              <div
                role="group"
                aria-label="Select a job requirement"
                className="mt-3.5"
              >
                {REQUIREMENTS.map((req, idx) => {
                  const pressed = criterion === idx;
                  const ask = Boolean(REVIEWS[candidate][idx].ask);
                  return (
                    <button
                      key={req}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => setCriterion(idx)}
                      className={`flex w-full items-center gap-2 border-b border-[#dce8e3] px-1.5 py-3 text-left text-[13px] font-medium transition-colors sm:px-2.5 sm:text-[14px] ${
                        pressed
                          ? "bg-[#f3fbf7] text-[#046748]"
                          : "text-[#0f172a] hover:bg-[#f3fbf7] hover:text-[#046748]"
                      }`}
                    >
                      <span>{req}</span>
                      <span
                        className={`ml-auto shrink-0 text-[11px] font-semibold sm:text-[12px] ${
                          ask ? "text-[#92400e]" : "text-[#047857]"
                        }`}
                      >
                        {ask ? "Ask about this" : "Evidence found"}
                      </span>
                      <ChevronRight
                        className={`h-4 w-4 shrink-0 transition-transform ${
                          pressed ? "rotate-90" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>

              <div aria-live="polite" className="min-h-[152px] px-1 pt-4 sm:px-3">
                <b className="font-semibold text-[#0f172a]">
                  From {candidateFirstName}’s résumé
                </b>
                <blockquote className="my-2 text-[15px] leading-relaxed text-[#334155]">
                  “{activeFinding.quote}”
                </blockquote>
                <p className="text-[14px] leading-relaxed text-[#475569]">
                  <b className="font-semibold text-[#0f172a]">AI insight</b>
                  <br />
                  {activeFinding.reason}
                </p>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  aria-pressed={decisions[candidate] === 2}
                  onClick={() => decide(2)}
                  className="inline-flex min-h-[42px] items-center justify-center rounded-[8px] bg-[#047857] px-4 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#065f46]"
                >
                  {decisions[candidate] === 2 ? "Shortlisted ✓" : "Shortlist"}
                </button>
                <button
                  type="button"
                  aria-pressed={decisions[candidate] === 1}
                  onClick={() => decide(1)}
                  className="inline-flex min-h-[42px] items-center justify-center rounded-[8px] border border-[#cddbd5] bg-white px-4 py-2.5 text-[14px] font-semibold text-[#0f172a] transition-colors hover:bg-[#ecfdf5] hover:text-[#047857]"
                >
                  Keep in review
                </button>
              </div>

              <div role="status" className="mt-3 text-[13px] text-[#475569]">
                {decisions[candidate] ? (
                  <>
                    {people[candidate].name}
                    {decisions[candidate] === 2
                      ? " was shortlisted. "
                      : " is still in review. "}
                    <a
                      href="#dashboard"
                      className="font-semibold text-[#047857] underline underline-offset-4"
                    >
                      View in dashboard
                    </a>
                  </>
                ) : (
                  "Your decision updates the sample dashboard only."
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Sample Hiring Dashboard */}
      <section
        id="dashboard"
        className="scroll-mt-20 border-t border-[#dce8e3] bg-[#f6fbf8] py-14 lg:py-[88px]"
      >
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8 xl:px-0">
          <h2
            className="text-balance text-center text-[30px] font-extrabold leading-[1.16] tracking-[-0.03em] text-[#0f172a] sm:text-[42px]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            See the bigger picture. Stay close to every detail.
          </h2>
          <p className="mx-auto mt-4 max-w-[720px] text-balance text-center text-[17px] leading-[1.6] text-[#475569] sm:text-[18px]">
            Filter by role or hiring stage, then select a candidate to see
            feedback and next steps.
          </p>

          <CompanyDashboardPreview
            roles={ROLES}
            stages={STAGES}
            people={people}
            roleFilter={roleFilter}
            onRoleFilterChange={setRoleFilter}
            stageFilter={stageFilter}
            onStageFilterChange={setStageFilter}
            selectedIndex={selectedIndex}
            onSelectPerson={setSelectedIndex}
            decisions={decisions}
            getInsight={getCandidateInsight}
            onReviewScreening={(personIdx) => {
              setCandidate(personIdx);
              const askIdx = REVIEWS[personIdx].findIndex((r) => r.ask);
              setCriterion(askIdx >= 0 ? askIdx : 0);
            }}
            onReset={resetDemo}
          />
        </div>
      </section>
    </>
  );
}
