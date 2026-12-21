"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowRight, BarChart3, Check, Lock, Mail } from "lucide-react";
import styles from "@/components/landing/landing-marketing.module.css";

interface ContactOption {
  name: string;
  skill: string;
  reason: string;
}

interface ScoutJob {
  field: string;
  title: string;
  company: string;
  city: string;
  reward: number;
  brief: string;
  contacts: [ContactOption, ContactOption];
}

const SCOUT_JOBS: ScoutJob[] = [
  {
    field: "Design",
    title: "Product Designer",
    company: "Studio Kite",
    city: "Mumbai · Hybrid",
    reward: 25000,
    brief: "Design a mobile checkout and test prototypes with shoppers.",
    contacts: [
      {
        name: "Ayush Prakash",
        skill: "Mobile app designer",
        reason:
          "I remember how you simplified checkout on our last project. Studio Kite is looking for that same skill.",
      },
      {
        name: "Maya Shah",
        skill: "Product designer",
        reason:
          "Your usability tests helped us fix the sign-up flow. This role has a similar research challenge.",
      },
    ],
  },
  {
    field: "Marketing",
    title: "Content Strategist",
    company: "Lemon Lane",
    city: "Bengaluru · Remote",
    reward: 20000,
    brief:
      "Build a content calendar and lead product launches for a consumer brand.",
    contacts: [
      {
        name: "Ira Sen",
        skill: "Brand writer",
        reason:
          "Your launch campaign made a complicated product easy to understand. This team could use your storytelling.",
      },
      {
        name: "Neha Roy",
        skill: "Content lead",
        reason:
          "You brought our writers and designers together around one calendar. This role sounds right up your street.",
      },
    ],
  },
  {
    field: "Engineering",
    title: "Frontend Engineer",
    company: "Orbit Works",
    city: "Pune · Hybrid",
    reward: 30000,
    brief:
      "Build accessible React components for a customer support platform.",
    contacts: [
      {
        name: "Rohan Das",
        skill: "React developer",
        reason:
          "I still use the component library you built. Orbit Works needs someone who can do the same for their team.",
      },
      {
        name: "Sara Ali",
        skill: "UI engineer",
        reason:
          "You made our checkout work with a keyboard. This team is looking for someone who cares about accessibility.",
      },
    ],
  },
];

const STATES = [
  "Invite sent",
  "Accepted",
  "Interview",
  "Joined",
  "Approved",
  "Paid",
  "Declined",
] as const;

const FILTERS = [
  "All referrals",
  "Active",
  "Interviews",
  "Placements",
  "Paid out",
] as const;

const TIMELINE_LABELS = [
  "Private invite sent",
  "Referral accepted",
  "Interview scheduled",
  "Candidate joined",
  "Reward approved",
  "Reward paid",
];

const STATUS_NOTES = [
  "Waiting for a response. The company cannot see this profile yet.",
  "The application is with the hiring team.",
  "The hiring team has arranged an interview.",
  "Waiting for company-confirmed tenure (90 days in this sample).",
  "The company confirmed eligibility. Payment is pending.",
  "Payment completed after the company confirmed eligibility.",
  "The invitation was declined. No reward is due.",
];

interface ReferralRecord {
  name: string;
  jobIndex: number;
  status: number;
}

const SEED_RECORDS: ReferralRecord[] = [
  { name: "Zoya Khan", jobIndex: 0, status: 2 },
  { name: "Amit Sen", jobIndex: 2, status: 1 },
  { name: "Nina Rao", jobIndex: 1, status: 2 },
  { name: "Ishaan Roy", jobIndex: 0, status: 0 },
  { name: "Riya Bose", jobIndex: 1, status: 1 },
  { name: "Kabir Jain", jobIndex: 2, status: 2 },
  { name: "Asha Nair", jobIndex: 1, status: 3 },
  { name: "Neil Patel", jobIndex: 0, status: 4 },
  { name: "Tara Roy", jobIndex: 1, status: 5 },
  { name: "Arya Shah", jobIndex: 0, status: 5 },
  { name: "Vikram Das", jobIndex: 2, status: 5 },
];

const AVATAR_TINTS = [
  "bg-[#d9f6e9] text-[#046748]",
  "bg-[#e7edfc] text-[#34548d]",
  "bg-[#fef3c7] text-[#92400e]",
];

function formatInr(amount: number) {
  return `₹${amount.toLocaleString("en-IN")}`;
}

function getInitials(name: string) {
  return name
    .split(" ")
    .map((x) => x[0])
    .join("");
}

function filterGroup(records: ReferralRecord[], filterIdx: number) {
  return records.filter((r) => {
    if (filterIdx === 0) return true;
    if (filterIdx === 1) return r.status <= 2;
    if (filterIdx === 2) return r.status === 2;
    if (filterIdx === 3) return r.status >= 3 && r.status <= 5;
    return r.status === 5;
  });
}

export function ScoutInteractiveDemos() {
  const [records, setRecords] = useState<ReferralRecord[]>(() =>
    SEED_RECORDS.map((r) => ({ ...r })),
  );
  const [jobIndex, setJobIndex] = useState(0);
  const [personIndex, setPersonIndex] = useState<0 | 1>(0);
  const [mode, setMode] = useState<"choose" | "respond" | "result">("choose");
  const [roleFilter, setRoleFilter] = useState("");
  const [stageFilter, setStageFilter] = useState(0);
  const [chosenName, setChosenName] = useState<string>("Zoya Khan");

  const listRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLElement>(null);

  const activeJob = SCOUT_JOBS[jobIndex];
  const activeContact = activeJob.contacts[personIndex];
  const firstName = activeContact.name.split(" ")[0];
  const activeEntry = records.find((r) => r.name === activeContact.name);

  const roleFilteredRecords = useMemo(
    () =>
      records.filter(
        (r) => !roleFilter || SCOUT_JOBS[r.jobIndex].title === roleFilter,
      ),
    [records, roleFilter],
  );

  const visibleRecords = useMemo(
    () => filterGroup(roleFilteredRecords, stageFilter),
    [roleFilteredRecords, stageFilter],
  );

  const resolvedRecord =
    visibleRecords.find((r) => r.name === chosenName) ?? visibleRecords[0];

  const perspectiveLabel =
    mode === "choose"
      ? "Your referral"
      : mode === "respond"
        ? `${firstName}’s invitation`
        : "Scout update";

  function focusReferral(name: string) {
    setChosenName(name);
    setStageFilter(0);
    setRoleFilter("");
    if (listRef.current) listRef.current.scrollTop = 0;
  }

  function handleSendInvite() {
    if (!activeEntry) {
      setRecords((prev) => [
        { name: activeContact.name, jobIndex, status: 0 },
        ...prev,
      ]);
    }
    focusReferral(activeContact.name);
    setMode("respond");
  }

  function handleCandidateResponse(nextStatus: 1 | 6) {
    setRecords((prev) =>
      prev.map((r) =>
        r.name === activeContact.name ? { ...r, status: nextStatus } : r,
      ),
    );
    focusReferral(activeContact.name);
    setMode("result");
  }

  function resetDemo() {
    setRecords(SEED_RECORDS.map((r) => ({ ...r })));
    setJobIndex(0);
    setPersonIndex(0);
    setMode("choose");
    setRoleFilter("");
    setStageFilter(0);
    setChosenName("Zoya Khan");
    if (listRef.current) listRef.current.scrollTop = 0;
  }

  const timelineItems = resolvedRecord
    ? resolvedRecord.status === 6
      ? ["Private invite sent", "Invitation declined"]
      : TIMELINE_LABELS.slice(0, resolvedRecord.status + 1)
    : [];

  const resolvedJob = resolvedRecord
    ? SCOUT_JOBS[resolvedRecord.jobIndex]
    : undefined;
  const resolvedContactIdx =
    resolvedRecord && resolvedJob
      ? resolvedJob.contacts.findIndex((c) => c.name === resolvedRecord.name)
      : -1;

  return (
    <>
      {/* Interactive Referral Flow */}
      <section
        id="referrals"
        className="scroll-mt-20 bg-[var(--qe-bg-canvas)] py-14 lg:py-[88px]"
      >
        <div className="mx-auto grid max-w-[1200px] items-center gap-10 px-5 sm:px-8 lg:grid-cols-[0.83fr_1.17fr] lg:gap-[6%] xl:px-0">
          <div className="flex flex-col items-start">
            <h2
              className="text-[32px] font-extrabold leading-[1.15] tracking-[-0.03em] text-[#0f172a] sm:text-[42px]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              A good word can go a long way.
            </h2>
            <p className="mt-4 text-[17px] leading-[1.6] text-[#475569] sm:text-[18px]">
              You’ve seen how someone solves problems, works with others and
              delivers under pressure. A referral lets you put that experience
              behind their application.
            </p>
            <p className="my-6 border-l-[3px] border-[#a7f3d0] pl-4 text-[15px] leading-[1.6] text-[#475569] sm:text-[16px]">
              Try a referral as Dev, a Talent Scout. Pick a role and someone you
              know, then switch to their view to see what happens next.
            </p>
            <a
              href="#dashboard"
              className="inline-flex items-center gap-2 text-[15px] font-semibold text-[#047857] hover:underline hover:underline-offset-4"
            >
              <span>See the Scout dashboard</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </a>
          </div>

          <div className="min-w-0 overflow-hidden rounded-[17px] border border-[#d6e3dd] bg-white text-[14px] shadow-[0_16px_42px_-22px_rgba(15,56,38,0.2)]">
            <div className="flex flex-wrap items-center gap-2.5 border-b border-[#dce8e3] bg-[#f6fbf8] px-4 py-4 sm:px-6">
              <strong
                className="flex items-center gap-2.5 text-[16px] font-bold tracking-[-0.025em] text-[#0f172a] sm:text-[18px]"
                style={{ fontFamily: "var(--font-display)" }}
              >
                <Mail className="h-5 w-5 text-[#047857]" aria-hidden="true" />
                <span>{perspectiveLabel}</span>
              </strong>
              <small className="ml-auto text-[13px] text-[#475569]">
                Interactive example
              </small>
            </div>

            <div aria-live="polite" className="p-4 sm:p-6">
              {mode === "choose" && (
                <div>
                  <div
                    role="group"
                    aria-label="Choose an opening"
                    className="mb-5 flex items-center gap-1 rounded-[10px] bg-[#f1f5f9] p-1"
                  >
                    {SCOUT_JOBS.map((job, idx) => {
                      const active = idx === jobIndex;
                      return (
                        <button
                          key={job.title}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setJobIndex(idx);
                            setPersonIndex(0);
                          }}
                          className={`flex-1 rounded-[7px] px-2 py-2 text-[12px] font-semibold transition-all sm:text-[14px] ${
                            active
                              ? "bg-white text-[#0f172a] shadow-[0_1px_4px_rgba(15,23,42,0.12)]"
                              : "text-[#475569] hover:text-[#0f172a]"
                          }`}
                        >
                          {job.field}
                        </button>
                      );
                    })}
                  </div>

                  <h3
                    className="text-[22px] font-extrabold tracking-[-0.02em] text-[#0f172a]"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    {activeJob.title}
                  </h3>
                  <p className="mt-1 text-[14px] text-[#475569]">
                    {activeJob.company} · {activeJob.city}
                  </p>
                  <p className="mt-2.5 text-[14px] text-[#475569]">
                    {activeJob.brief}
                  </p>

                  <div className="my-4 flex items-start justify-between gap-3 border-y border-[#dce8e3] py-3.5 sm:items-center">
                    <div>
                      <small className="block text-[12px] text-[#475569]">
                        Sample reward
                      </small>
                      <strong
                        className="text-[20px] font-bold text-[#047857]"
                        style={{
                          fontFamily: "var(--font-display)",
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {formatInr(activeJob.reward)}
                      </strong>
                    </div>
                    <p className="max-w-[60%] text-[13px] leading-snug text-[#475569]">
                      Payable after company-confirmed tenure (90 days in this
                      sample).
                    </p>
                  </div>

                  <b className="text-[14px] font-semibold text-[#0f172a]">
                    Who would you recommend?
                  </b>
                  <div className="mb-5 mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {activeJob.contacts.map((contact, idx) => {
                      const pressed = idx === personIndex;
                      return (
                        <button
                          key={contact.name}
                          type="button"
                          aria-pressed={pressed}
                          onClick={() => setPersonIndex(idx as 0 | 1)}
                          className={`flex items-center gap-2.5 rounded-[10px] border px-3 py-3 text-left transition-colors ${
                            pressed
                              ? "border-[#059669] bg-[#ecfdf5]"
                              : "border-[#dce8e3] hover:border-[#059669] hover:bg-[#ecfdf5]"
                          }`}
                        >
                          <span
                            className={`inline-grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full text-[11px] font-bold ${AVATAR_TINTS[idx % 2]}`}
                          >
                            {getInitials(contact.name)}
                          </span>
                          <span>
                            <b className="block text-[14px] font-semibold text-[#0f172a]">
                              {contact.name}
                            </b>
                            <small className="block text-[12px] text-[#475569]">
                              {contact.skill}
                            </small>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {activeEntry ? (
                      <button
                        type="button"
                        onClick={() =>
                          setMode(
                            activeEntry.status === 0 ? "respond" : "result",
                          )
                        }
                        className="inline-flex min-h-[43px] items-center justify-center rounded-[8px] bg-[#047857] px-4 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#065f46]"
                      >
                        {activeEntry.status === 0
                          ? "View invitation"
                          : "View response"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSendInvite}
                        className="inline-flex min-h-[43px] items-center justify-center rounded-[8px] bg-[#047857] px-4 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#065f46]"
                      >
                        Send sample invite to {firstName}
                      </button>
                    )}
                    <small className="text-[12px] text-[#475569]">
                      {activeEntry
                        ? "Already invited"
                        : "No messages leave this demo."}
                    </small>
                  </div>
                </div>
              )}

              {mode === "respond" && (
                <div className={styles.demoAppear}>
                  <div className="mb-3 flex items-center gap-2.5 font-medium text-[#0f172a]">
                    <span className="inline-grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full bg-[#d9f6e9] text-[11px] font-bold text-[#046748]">
                      DM
                    </span>
                    <span>Dev invited you to apply</span>
                  </div>
                  <h3
                    className="text-[22px] font-extrabold tracking-[-0.02em] text-[#0f172a]"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    {activeJob.title}
                  </h3>
                  <p className="mt-1 text-[14px] text-[#475569]">
                    {activeJob.company} · {activeJob.city}
                  </p>
                  <p className="mt-2.5 text-[14px] text-[#475569]">
                    {activeJob.brief}
                  </p>
                  <blockquote className="my-4 border-l-[3px] border-[#6ee7b7] bg-[#f6fbf8] p-4 text-[15px] leading-[1.6] text-[#0f172a] sm:text-[16px]">
                    “{activeContact.reason}”
                  </blockquote>
                  <p className="text-[14px] leading-relaxed text-[#475569]">
                    Accepting sends your application and shares your profile
                    with {activeJob.company} for this role. Declining keeps
                    your profile private.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleCandidateResponse(1)}
                      className="inline-flex min-h-[43px] items-center justify-center rounded-[8px] bg-[#047857] px-4 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#065f46]"
                    >
                      Accept referral
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCandidateResponse(6)}
                      className="inline-flex min-h-[43px] items-center justify-center rounded-[8px] border border-[#cddbd5] bg-white px-4 py-2.5 text-[14px] font-semibold text-[#0f172a] transition-colors hover:bg-[#ecfdf5] hover:text-[#047857]"
                    >
                      Decline
                    </button>
                  </div>
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setMode("choose")}
                      className="text-[14px] font-semibold text-[#047857] hover:underline hover:underline-offset-4"
                    >
                      Back to Scout view
                    </button>
                    <small className="text-[12px] text-[#475569]">
                      Candidate view · Simulation
                    </small>
                  </div>
                </div>
              )}

              {mode === "result" && activeEntry && (
                <div className={styles.demoAppear}>
                  <div className="my-3">
                    <span className="mb-3 inline-grid h-12 w-12 place-items-center rounded-full bg-[#d9f6e9] text-[#047857]">
                      {activeEntry.status === 6 ? (
                        <Lock className="h-5 w-5" aria-hidden="true" />
                      ) : (
                        <Check className="h-5 w-5 stroke-[2.5]" aria-hidden="true" />
                      )}
                    </span>
                    <h3
                      className="text-[22px] font-extrabold tracking-[-0.02em] text-[#0f172a]"
                      style={{ fontFamily: "var(--font-display)" }}
                    >
                      {firstName}
                      {activeEntry.status === 6
                        ? " declined the invitation."
                        : " accepted your referral."}
                    </h3>
                    <p className="mt-2 text-[14px] leading-relaxed text-[#475569]">
                      {activeEntry.status === 6
                        ? "Their profile stays private. This referral is closed."
                        : `${activeJob.company} received ${firstName}’s application for ${activeJob.title}. You can follow the next steps in your dashboard.`}
                    </p>
                  </div>
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                    <a
                      href="#dashboard"
                      onClick={() => focusReferral(activeEntry.name)}
                      className="inline-flex min-h-[43px] items-center justify-center gap-2 rounded-[8px] bg-[#047857] px-4 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#065f46]"
                    >
                      <span>Track referral</span>
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </a>
                    <button
                      type="button"
                      onClick={() => setMode("choose")}
                      className="text-[14px] font-semibold text-[#047857] hover:underline hover:underline-offset-4"
                    >
                      Try another referral
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Scout Dashboard */}
      <section
        id="dashboard"
        className="scroll-mt-20 border-t border-[#dce8e3] bg-[#f6fbf8] py-14 lg:py-[88px]"
      >
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8 xl:px-0">
          <h2
            className="text-balance text-center text-[30px] font-extrabold leading-[1.16] tracking-[-0.03em] text-[#0f172a] sm:text-[42px]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Every referral. Every update. One dashboard.
          </h2>
          <p className="mx-auto mt-4 max-w-[740px] text-balance text-center text-[17px] leading-[1.6] text-[#475569] sm:text-[18px]">
            Choose a stage or a person to see where a referral stands and when a
            reward is due.
          </p>

          <div className="mt-9 overflow-hidden rounded-[17px] border border-[#d6e3dd] bg-white text-[14px] shadow-[0_16px_42px_-22px_rgba(15,56,38,0.2)]">
            <div className="flex flex-wrap items-center gap-2.5 border-b border-[#dce8e3] bg-white px-4 py-4 sm:px-6">
              <strong
                className="flex items-center gap-2.5 text-[16px] font-bold tracking-[-0.025em] text-[#0f172a] sm:text-[18px]"
                style={{ fontFamily: "var(--font-display)" }}
              >
                <BarChart3 className="h-5 w-5 text-[#047857]" aria-hidden="true" />
                <span>Dev’s dashboard</span>
              </strong>
              <small className="order-3 w-full text-[13px] text-[#475569] sm:order-none sm:w-auto">
                Sample referrals and rewards
              </small>
              <button
                type="button"
                onClick={resetDemo}
                className="ml-auto text-[13px] font-semibold text-[#047857] hover:underline hover:underline-offset-4 sm:text-[14px]"
              >
                Reset demo
              </button>
            </div>

            <div className="p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3
                  className="text-[19px] font-extrabold tracking-[-0.02em] text-[#0f172a] sm:text-[22px]"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Referral overview
                </h3>
                <select
                  id="scout-demo-role-filter"
                  name="scoutDemoRole"
                  aria-label="Filter referrals by role"
                  value={roleFilter}
                  onChange={(e) => {
                    setRoleFilter(e.target.value);
                    setStageFilter(0);
                    setChosenName("");
                    if (listRef.current) listRef.current.scrollTop = 0;
                  }}
                  className="w-full cursor-pointer rounded-[8px] border border-[#c9d8d1] bg-white px-3.5 py-2 text-[14px] text-[#0f172a] sm:w-auto"
                >
                  <option value="">All roles</option>
                  {SCOUT_JOBS.map((j) => (
                    <option key={j.title} value={j.title}>
                      {j.title}
                    </option>
                  ))}
                </select>
              </div>

              <div
                role="group"
                aria-label="Filter referrals"
                className="my-5 grid grid-cols-2 gap-2 sm:flex"
              >
                {FILTERS.map((label, idx) => {
                  const active = stageFilter === idx;
                  const bucket = filterGroup(roleFilteredRecords, idx);
                  const displayVal =
                    idx === 4
                      ? formatInr(
                          bucket.reduce(
                            (sum, r) => sum + SCOUT_JOBS[r.jobIndex].reward,
                            0,
                          ),
                        )
                      : String(bucket.length);
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setStageFilter(idx);
                        setChosenName("");
                        if (listRef.current) listRef.current.scrollTop = 0;
                      }}
                      className={`rounded-[10px] border px-2.5 py-2.5 text-left text-[13px] font-medium transition-colors sm:flex-1 sm:px-4 sm:py-3.5 sm:text-[14px] ${
                        idx === 0
                          ? "col-span-2 flex items-center justify-between sm:col-span-1 sm:block"
                          : ""
                      } ${
                        active
                          ? "border-[#059669] bg-[#ecfdf5] text-[#065f46]"
                          : "border-[#e2e8f0] bg-[#f8fafc] text-[#475569] hover:border-[#059669] hover:bg-[#ecfdf5] hover:text-[#065f46]"
                      }`}
                    >
                      <span>{label}</span>
                      <strong
                        className={`text-[20px] font-bold sm:mt-1 sm:block sm:text-[25px] ${
                          idx === 0 ? "block" : "mt-0.5 block"
                        } ${
                          active ? "text-[#065f46]" : "text-[#0f172a]"
                        }`}
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {displayVal}
                      </strong>
                    </button>
                  );
                })}
              </div>

              <div className="grid gap-6 lg:grid-cols-[minmax(0,1.75fr)_minmax(260px,1fr)]">
                <div className="min-w-0">
                  <div className="hidden grid-cols-[1.2fr_1fr_0.8fr] gap-2 bg-[#f8fafc] px-3 py-2.5 text-[13px] font-semibold text-[#526478] sm:grid">
                    <span>Candidate</span>
                    <span>Role</span>
                    <span>Status</span>
                  </div>
                  <div ref={listRef} className="max-h-[340px] overflow-auto">
                    {visibleRecords.length === 0 ? (
                      <p className="px-3 py-6 text-[#475569]">
                        No referrals in this view. Try another role or stage.
                      </p>
                    ) : (
                      visibleRecords.map((rec, idx) => {
                        const isSelected = resolvedRecord?.name === rec.name;
                        return (
                          <button
                            key={rec.name}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => {
                              setChosenName(rec.name);
                              if (
                                typeof window !== "undefined" &&
                                window.matchMedia("(max-width: 970px)").matches
                              ) {
                                detailRef.current?.scrollIntoView({ block: "nearest" });
                              }
                            }}
                            className={`grid w-full grid-cols-[1fr_auto] items-center gap-1.5 border-b border-[#dce8e3] px-3 py-3 text-left transition-colors sm:grid-cols-[1.2fr_1fr_0.8fr] ${
                              isSelected
                                ? "bg-[#f3fbf7] text-[#046748] shadow-[inset_3px_0_#059669]"
                                : "hover:bg-[#f3fbf7] hover:text-[#046748]"
                            }`}
                          >
                            <span className="flex items-center gap-2.5 text-[14px] font-semibold text-[#0f172a]">
                              <span
                                className={`inline-grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full text-[11px] font-bold ${AVATAR_TINTS[idx % 3]}`}
                              >
                                {getInitials(rec.name)}
                              </span>
                              <span className="truncate">{rec.name}</span>
                            </span>
                            <span className="pl-10 text-[12px] text-[#475569] sm:pl-0 sm:text-[13px]">
                              {SCOUT_JOBS[rec.jobIndex].title}
                            </span>
                            <span className="col-start-2 row-span-2 row-start-1 max-w-[96px] text-right text-[12px] font-medium text-[#0f172a] sm:col-auto sm:row-auto sm:max-w-none sm:text-left sm:text-[13px]">
                              {STATES[rec.status]}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                <aside
                  ref={detailRef}
                  aria-live="polite"
                  className="self-start rounded-[12px] border border-[#e2e8f0] bg-[#f8fafc] p-4 sm:p-5"
                >
                  {!resolvedRecord || !resolvedJob ? (
                    <>
                      <b className="font-semibold text-[#0f172a]">
                        No referrals selected
                      </b>
                      <p className="mt-1 text-[14px] text-[#475569]">
                        Choose All referrals to see the full list for this role.
                      </p>
                    </>
                  ) : (
                    <>
                      <small className="text-[13px] font-semibold text-[#047857]">
                        {STATES[resolvedRecord.status]} · {resolvedJob.company}
                      </small>
                      <h3
                        className="mt-1.5 text-[22px] font-extrabold tracking-[-0.02em] text-[#0f172a]"
                        style={{ fontFamily: "var(--font-display)" }}
                      >
                        {resolvedRecord.name}
                      </h3>
                      <p className="mt-1 text-[14px] text-[#475569]">
                        {resolvedJob.title}
                      </p>
                      <ol className={styles.timeline}>
                        {timelineItems.map((label) => (
                          <li key={label} className={styles.timelineItem}>
                            {label}
                          </li>
                        ))}
                      </ol>
                      <b
                        className="font-semibold text-[#0f172a]"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {resolvedRecord.status === 6
                          ? "Referral closed"
                          : `${
                              resolvedRecord.status === 5
                                ? "Paid out"
                                : resolvedRecord.status === 4
                                  ? "Pending payout"
                                  : "Potential reward"
                            } · ${formatInr(resolvedJob.reward)}`}
                      </b>
                      <p className="mt-1.5 text-[14px] leading-relaxed text-[#475569]">
                        {STATUS_NOTES[resolvedRecord.status]}
                      </p>
                      {resolvedRecord.status < 3 && (
                        <p className="mt-3 text-[12px] text-[#475569]">
                          Sample terms require 90 days of employment and company
                          confirmation.
                        </p>
                      )}
                      {resolvedRecord.status === 0 && resolvedContactIdx >= 0 && (
                        <a
                          href="#referrals"
                          onClick={() => {
                            setJobIndex(resolvedRecord.jobIndex);
                            setPersonIndex(resolvedContactIdx as 0 | 1);
                            setMode("respond");
                          }}
                          className="mt-3 inline-block text-[14px] font-semibold text-[#047857] underline underline-offset-4"
                        >
                          View as candidate
                        </a>
                      )}
                    </>
                  )}
                </aside>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
