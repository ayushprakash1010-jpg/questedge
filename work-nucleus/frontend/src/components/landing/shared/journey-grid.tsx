"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Check,
  ChevronRight,
  Lock,
  Mail,
  Search,
  Sparkles,
  User,
  Users,
  Wallet,
} from "lucide-react";
import styles from "@/components/landing/landing-marketing.module.css";

export type JourneyStepKind =
  | "cand-profile"
  | "cand-search"
  | "cand-invite"
  | "cand-consent"
  | "cand-interview"
  | "cand-progress"
  | "comp-brief"
  | "comp-reach"
  | "comp-screen"
  | "comp-dash"
  | "comp-feedback"
  | "comp-offer"
  | "scout-intro"
  | "scout-roles"
  | "scout-trust"
  | "scout-invite"
  | "scout-track"
  | "scout-paid";

export interface JourneyStepData {
  kind: JourneyStepKind;
  title: string;
  body: string;
}

interface CenteredJourneyHeroProps {
  id: string;
  title: React.ReactNode;
  titleCompact?: boolean;
  voice: React.ReactNode;
  point: React.ReactNode;
  primaryCta: {
    label: string;
    href: string;
    externalAuth?: boolean;
  };
  secondaryCta: {
    label: string;
    href: string;
  };
  journeyLabel: string;
  steps: JourneyStepData[];
}

function StepVisual({ kind }: { kind: JourneyStepKind }) {
  switch (kind) {
    case "cand-profile":
      return (
        <div className={`${styles.paper} ${styles.tiltLeft}`}>
          <span className={styles.avatar}>
            <svg viewBox="0 0 40 40" className="h-full w-full" aria-hidden="true">
              <circle fill="#d1fae5" cx="20" cy="20" r="20" />
              <path fill="#252239" d="M6 34Q9 2 20 4q14-2 14 30" />
              <path fill="#047857" d="M4 41q2-13 16-13t16 13" />
              <path fill="#a65736" d="M16 22v8q4 6 8 0v-8" />
              <path fill="#cf8356" d="M11 15q7-1 11-6l7 7q-1 11-9 11t-9-12" />
              <path stroke="#332a27" strokeWidth="2" d="M16 17v2m8-2v2" />
              <path stroke="#fff" fill="none" d="M17 22q3 3 6 0" />
            </svg>
          </span>
          <div>
            <b className={styles.paperTitle}>Maya Shah</b>
            <small className={styles.paperSub}>Product Designer</small>
          </div>
          <span className={styles.bubble}>
            <Check className="h-3.5 w-3.5 stroke-[2.6]" aria-hidden="true" />
          </span>
        </div>
      );
    case "cand-search":
      return (
        <div className={`flex flex-col items-center gap-1.5 ${styles.searchMock}`}>
          <div className={`${styles.paper} ${styles.searchPill}`}>
            <Search className="h-4 w-4 shrink-0 text-[#047857]" aria-hidden="true" />
            <span className={styles.typed}>Product design in Mumbai</span>
          </div>
          <div className={styles.chipRow}>
            <span className={styles.hint}>Hybrid</span>
            <span className={styles.hint}>Full-time</span>
          </div>
        </div>
      );
    case "cand-invite":
      return (
        <div className={`${styles.paper} ${styles.tiltRight}`}>
          <span className={`${styles.tile} ${styles.tileMail}`}>
            <Mail className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <b className={styles.paperTitle}>Referral invitation</b>
            <small className={styles.paperSub}>Dev · Talent Scout</small>
          </div>
        </div>
      );
    case "cand-consent":
      return (
        <div className={styles.paper}>
          <span className={styles.tile}>
            <Lock className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <b className={styles.paperTitle}>Share profile</b>
            <small className={styles.paperSub}>With Studio Kite</small>
          </div>
          <span className={styles.switchTrack}>
            <i className={styles.switchThumb} />
          </span>
        </div>
      );
    case "cand-interview":
      return (
        <div className={`${styles.paper} ${styles.tiltSlight}`}>
          <div className={styles.calDay}>
            <span className={styles.calMonth}>Mar</span>
            <strong className={styles.calNum}>12</strong>
          </div>
          <div>
            <b className={styles.paperTitle}>Design interview</b>
            <small className={styles.paperSub}>11:00 am · Studio Kite</small>
          </div>
        </div>
      );
    case "cand-progress":
      return (
        <div className={styles.progressTrack}>
          <div className={styles.progressNode}>
            <span className={styles.progressCircle}>
              <Check className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
            </span>
            <b className={styles.progressLabel}>Applied</b>
          </div>
          <div className={styles.progressNode}>
            <span className={styles.progressCircle}>
              <Check className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
            </span>
            <b className={styles.progressLabel}>Interview</b>
          </div>
          <div className={styles.progressNode}>
            <span className={styles.progressCircle}>
              <Mail className="h-4 w-4" aria-hidden="true" />
            </span>
            <b className={styles.progressLabel}>Offer</b>
          </div>
        </div>
      );
    case "comp-brief":
      return (
        <div className={`${styles.paper} ${styles.tiltLeft}`}>
          <span className={styles.tile}>
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <b className={styles.paperTitle}>Product Designer</b>
            <small className={styles.paperSub}>AI draft · Ready to edit</small>
          </div>
        </div>
      );
    case "comp-reach":
      return (
        <div className={styles.paper}>
          <span className={styles.tile}>
            <Users className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <b className={styles.paperTitle}>New applications</b>
            <small className={styles.paperSub}>Direct and Scout referrals</small>
          </div>
        </div>
      );
    case "comp-screen":
      return (
        <div className={`${styles.paper} ${styles.tiltRight}`}>
          <span className={`${styles.tile} ${styles.tileMail}`}>
            <Search className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <b className={styles.paperTitle}>Résumé review</b>
            <small className={styles.paperSub}>Evidence by requirement</small>
          </div>
        </div>
      );
    case "comp-dash":
      return (
        <div className={styles.paper}>
          <span className={styles.tile}>
            <BarChart3 className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <b className={styles.paperTitle}>Hiring dashboard</b>
            <small className={styles.paperSub}>3 open roles · 12 applicants</small>
          </div>
        </div>
      );
    case "comp-feedback":
      return (
        <div className={`${styles.paper} ${styles.tiltSlight}`}>
          <span className={styles.tile}>
            <Users className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <b className={styles.paperTitle}>Interview feedback</b>
            <small className={styles.paperSub}>Design lead · Product lead</small>
          </div>
        </div>
      );
    case "comp-offer":
      return (
        <div className={styles.paper}>
          <span className={styles.tile}>
            <Mail className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <b className={styles.paperTitle}>Offer accepted</b>
            <small className={styles.paperSub}>Joining date confirmed</small>
          </div>
          <span className={styles.bubble}>
            <Check className="h-3.5 w-3.5 stroke-[2.6]" aria-hidden="true" />
          </span>
        </div>
      );
    case "scout-intro":
      return (
        <div className={`${styles.paper} ${styles.tiltLeft}`}>
          <span className={styles.tile}>
            <User className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <b className={styles.paperTitle}>Dev Mehta</b>
            <small className={styles.paperSub}>Design · Mumbai</small>
          </div>
        </div>
      );
    case "scout-roles":
      return (
        <div className={styles.paper}>
          <span className={styles.tile}>
            <Search className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <b className={styles.paperTitle}>Product Designer</b>
            <small className={styles.paperSub}>Studio Kite · Mumbai</small>
          </div>
        </div>
      );
    case "scout-trust":
      return (
        <div className={`${styles.paper} ${styles.tiltSlight}`}>
          <span className={styles.tile}>
            <Users className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <b className={styles.paperTitle}>Ayush Prakash</b>
            <small className={styles.paperSub}>Mobile app designer</small>
          </div>
        </div>
      );
    case "scout-invite":
      return (
        <div className={`${styles.paper} ${styles.tiltRight}`}>
          <span className={`${styles.tile} ${styles.tileMail}`}>
            <Mail className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <b className={styles.paperTitle}>Private invitation</b>
            <small className={styles.paperSub}>Sent to Ayush</small>
          </div>
        </div>
      );
    case "scout-track":
      return (
        <div className={styles.paper}>
          <span className={styles.tile}>
            <BarChart3 className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <b className={styles.paperTitle}>Interview scheduled</b>
            <small className={styles.paperSub}>Ayush · Studio Kite</small>
          </div>
        </div>
      );
    case "scout-paid":
      return (
        <div className={styles.paper}>
          <span className={styles.tile}>
            <Wallet className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <b className={styles.paperTitle}>Reward paid</b>
            <small className={styles.paperSub}>₹25,000 · Sample payout</small>
          </div>
          <span className={styles.bubble}>
            <Check className="h-3.5 w-3.5 stroke-[2.6]" aria-hidden="true" />
          </span>
        </div>
      );
  }
}

export function CenteredJourneyHero({
  id,
  title,
  titleCompact = false,
  voice,
  point,
  primaryCta,
  secondaryCta,
  journeyLabel,
  steps,
}: CenteredJourneyHeroProps) {
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const root = listRef.current;
    if (!root) return;
    const visuals = Array.from(root.querySelectorAll<HTMLElement>("[data-journey-visual]"));
    if (visuals.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add(styles.show);
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.35 },
    );

    visuals.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const primaryClass =
    "inline-flex min-h-[50px] items-center justify-center gap-2.5 rounded-[8px] bg-[#047857] px-6 py-3 text-[15px] font-semibold leading-5 text-white transition-colors hover:bg-[#065f46] sm:text-[16px]";
  const secondaryClass =
    "inline-flex min-h-[50px] items-center justify-center gap-2.5 rounded-[8px] border border-[#cddbd5] bg-white px-6 py-3 text-[15px] font-semibold leading-5 text-[#0f172a] transition-colors hover:bg-[#ecfdf5] hover:text-[#047857] sm:text-[16px]";

  return (
    <section id={id} className={styles.intro}>
      <div className={styles.wrap}>
        <div className={styles.hero}>
          <h1
            className={`${styles.heroTitle} ${titleCompact ? styles.heroTitleScout : ""}`}
          >
            {title}
          </h1>
          <p className={styles.voice}>{voice}</p>
          <p className={styles.point}>{point}</p>
          <div className={styles.actions}>
            {primaryCta.externalAuth ? (
              <a href={primaryCta.href} className={primaryClass}>
                {primaryCta.label}
              </a>
            ) : (
              <Link href={primaryCta.href} className={primaryClass}>
                {primaryCta.label}
              </Link>
            )}
            <a href={secondaryCta.href} className={secondaryClass}>
              <span>{secondaryCta.label}</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </a>
          </div>
        </div>

        <ol ref={listRef} className={styles.journey} aria-label={journeyLabel}>
          {steps.map((step, idx) => {
            const isWrap = idx === 2;
            const hasConnector = idx < steps.length - 1;
            return (
              <li key={step.kind} className={styles.stepCard}>
                <div
                  data-journey-visual
                  className={styles.visual}
                  aria-hidden="true"
                >
                  <StepVisual kind={step.kind} />
                </div>
                <h2 className={styles.stepTitle}>{step.title}</h2>
                <p className={styles.stepBody}>{step.body}</p>
                {hasConnector && (
                  <span
                    className={`${styles.connector} ${isWrap ? styles.connectorWrap : ""}`}
                    aria-hidden="true"
                  >
                    {isWrap && <i className={styles.bend} />}
                    <ChevronRight
                      className={`${styles.connectorIcon} stroke-[2.8]`}
                      aria-hidden="true"
                    />
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
