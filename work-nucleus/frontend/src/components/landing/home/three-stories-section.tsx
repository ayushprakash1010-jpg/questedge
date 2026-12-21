"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Pause, Play, RotateCcw } from "lucide-react";
import styles from "@/components/landing/landing-story.module.css";

interface StoryScene {
  headline: string;
  body: string;
}

interface StoryConfig {
  id: "candidate" | "scout" | "company";
  name: string;
  roleLabel: string;
  whoLabel: string;
  tagline: string;
  ctaLabel: string;
  ctaHref: string;
  scenes: [StoryScene, StoryScene, StoryScene];
  palette: [string, string, string, string, string, string];
}

const DURATION_MS = 6800;
const TOTAL_SCENES = 9;

const STORIES: [StoryConfig, StoryConfig, StoryConfig] = [
  {
    id: "candidate",
    name: "Maya",
    roleLabel: "Candidate",
    whoLabel: "Maya · Candidate",
    tagline: "Finding the right role",
    ctaLabel: "For candidates",
    ctaHref: "/for-candidates",
    palette: ["#e8a477", "#bb714b", "#282339", "#078365", "#055e4c", "#cdf1de"],
    scenes: [
      {
        headline: "Which of these jobs actually fits me?",
        body: "I want a product design job in Mumbai. One listing is in Pune, another needs eight years of experience, and the third is closed.",
      },
      {
        headline: "Now I can narrow it down.",
        body: "On QuestEdge, I search for product design roles in Mumbai. Studio Kite is looking for someone with two to four years of experience.",
      },
      {
        headline: "Three years in design. That’s me.",
        body: "The location works, and I’ve designed the kind of apps they build. I apply directly and can follow my application on QuestEdge.",
      },
    ],
  },
  {
    id: "scout",
    name: "Dev",
    roleLabel: "Talent Scout",
    whoLabel: "Dev · Talent Scout",
    tagline: "Making an introduction",
    ctaLabel: "For Talent Scouts",
    ctaHref: "/scouts",
    palette: ["#b96c43", "#95472f", "#192738", "#4565ac", "#304c88", "#deebff"],
    scenes: [
      {
        headline: "I know a great designer. Who’s hiring?",
        body: "Ayush just showed me his latest project. I’d love to introduce him to a team in Mumbai, but I don’t know which teams are looking.",
      },
      {
        headline: "This role sounds like Ayush.",
        body: "I find Studio Kite on QuestEdge. They need a product designer for their mobile app, so I send Ayush a private referral invite.",
      },
      {
        headline: "Ayush’s interested. He’s in.",
        body: "Ayush reviews the opening and accepts. Studio Kite gets his application, and I can follow the referral on QuestEdge.",
      },
    ],
  },
  {
    id: "company",
    name: "Riya",
    roleLabel: "Company",
    whoLabel: "Riya · Hiring lead at Studio Kite",
    tagline: "Bringing hiring together",
    ctaLabel: "For companies",
    ctaHref: "/companies",
    palette: ["#d88a56", "#aa583b", "#352538", "#f3a54b", "#c87636", "#ffebcc"],
    scenes: [
      {
        headline: "Why is hiring spread across so many tools?",
        body: "Applications are in my inbox. Referrals come through chat. My team keeps a spreadsheet, and we’re never sure who’s on it.",
      },
      {
        headline: "One opening brings it all together.",
        body: "I post our Product Designer role on QuestEdge and invite Scout referrals. Everyone who applies for the role appears in the same place.",
      },
      {
        headline: "Now we can plan interviews together.",
        body: "Maya applied directly. Dev referred Ayush. Our team can review both applications side by side and decide who to meet.",
      },
    ],
  },
];

function CharacterFace({
  index,
  happy,
  animated,
}: {
  index: 0 | 1 | 2;
  happy: boolean;
  animated?: boolean;
}) {
  const [skin, shadow, hair] = STORIES[index].palette;
  const hairBack =
    index === 0 ? (
      <>
        <path d="M-72 10Q-90-90-13-89 73-104 73-2L85 87Q17 128-75 73Z" />
        <circle cx="37" cy="-74" r="39" />
      </>
    ) : index === 1 ? (
      <>
        <rect x="-65" y="-82" width="128" height="118" rx="49" />
        <circle cx="-42" cy="-62" r="31" />
        <circle cx="-7" cy="-74" r="30" />
        <circle cx="27" cy="-60" r="36" />
      </>
    ) : (
      <>
        <path d="M-70 71Q-88-85-16-90 67-102 73-16L93 98Q16 61-70 71" />
        <ellipse cx="56" cy="-21" rx="33" ry="56" />
      </>
    );

  return (
    <g
      data-anim={animated ? "head" : undefined}
      style={animated ? { transformOrigin: "0px 60px" } : undefined}
    >
      <g fill={hair}>{hairBack}</g>
      <path d="M-29 42v43q26 42 57 1V28Z" fill={skin} />
      <path d="M-29 47v28q38 0 51-45Z" fill={shadow} />
      <path d="M-60-20Q-62-72-10-70 39-73 42-17L39 20Q24 64-21 64-66 58-60-20Z" fill={skin} />
      <circle cx="41" cy="5" r="15" fill={skin} />
      <path d="M38 9q3-11 10-6" fill="none" stroke={shadow} strokeWidth="4" />
      <path
        fill={hair}
        d={
          index === 1
            ? "M-65-23Q-68-79-26-76L38-65 45-12 33 0 24-43Q-16-27-53-42Z"
            : "M-66-11Q-78-81-12-79 57-87 52-15L33-2Q3-15-6-53-25-26-66-21"
        }
      />
      {index === 1 ? (
        <path
          fill="#192738"
          d="M-58 22q32 38 76 8L35 4Q33 68-18 68q-31 0-40-46"
        />
      ) : (
        <circle cx="43" cy="18" r="5" fill="#ffe599" />
      )}
      <g fill="none" stroke={hair} strokeWidth="4.3" strokeLinecap="round">
        <path
          d={
            happy
              ? "M-55-11q7-6 16-3M-7-14q10-4 19 2"
              : "M-54-9l15-7M-6-15l16 5"
          }
        />
      </g>
      <g data-anim={animated ? "eyes" : undefined} fill="#172337">
        <ellipse cx="-48" cy="1" rx="4" ry="6" />
        <ellipse cx="-1" cy="1" rx="4" ry="6" />
      </g>
      <path
        d="M-27 1l-6 17 8 2"
        fill="none"
        stroke={shadow}
        strokeWidth="3.4"
        strokeLinecap="round"
      />
      <path
        d={happy ? "M-32 32q12 14 25-3" : "M-33 36q11-7 21-1"}
        fill="none"
        stroke="#6c3329"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      {index === 2 && (
        <g stroke="#382e42" fill="none" strokeWidth="3">
          <circle cx="-45" cy="0" r="19" />
          <circle cx="1" cy="0" r="20" />
          <path d="M-26 0h7M21 0l17-5" />
        </g>
      )}
    </g>
  );
}

function ActorSvg({ index, step }: { index: 0 | 1 | 2; step: number }) {
  const [skin, , , shirt, shade] = STORIES[index].palette;
  return (
    <g data-anim="actor">
      <path
        fill="#a3cdc0"
        d="M454 424V298q0-44 40-44h57q40 0 37 43l-13 127Z"
      />
      <g transform={`translate(478 190) rotate(${step ? 0 : -7})`}>
        <CharacterFace index={index} happy={step > 0} animated />
      </g>
      <path
        d="M449 264Q426 265 404 283L343 394 386 426H554Q565 302 523 274L506 264Q477 303 449 264"
        fill={shirt}
      />
      <path
        d="M524 300Q494 310 501 384l-66 9 8 33h97l-6-113Z"
        fill={shade}
      />
      <g data-anim="typing">
        <path
          d="M536 308l20 92q2 24-22 24h-94v-33l60-13-12-56"
          fill={skin}
        />
        <path
          d="M518 276q27 6 32 49l6 27-67 15-8-42q-5-34 37-49"
          fill={shirt}
        />
        <path d="M489 360l65-14" stroke={shade} strokeWidth="5" />
      </g>
      {step === 0 ? (
        <text x="560" y="94" fontSize="49" transform="rotate(13 560 94)">
          ?
        </text>
      ) : (
        <path
          d="M558 88l13-23m-2 37 25-11"
          stroke="#059669"
          strokeWidth="6"
          strokeLinecap="round"
        />
      )}
    </g>
  );
}

function NoteBubble({
  x,
  y,
  rotate,
  title,
  sub,
  letter,
  color = "#ba573b",
  width = 267,
}: {
  x: number;
  y: number;
  rotate: number;
  title: string;
  sub: string;
  letter: string;
  color?: string;
  width?: number;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate} 130 34)`}>
      <g className={styles.bubble} data-anim="pop">
        <rect className={styles.paper} width={width} height="74" rx="13" />
        <circle cx="35" cy="37" r="20" fill={color} opacity=".12" />
        <text
          x="35"
          y="43"
          textAnchor="middle"
          style={{ fill: color }}
          fontSize="18"
        >
          {letter}
        </text>
        <text x="65" y="32" fontSize="17">
          {title}
        </text>
        <text x="65" y="54" className={styles.fine}>
          {sub}
        </text>
      </g>
    </g>
  );
}

function ProblemsSvg({ index }: { index: 0 | 1 | 2 }) {
  if (index === 0) {
    return (
      <>
        <NoteBubble x={58} y={39} rotate={-6} title="Product Designer" sub="Pune · On-site" letter="↗" />
        <NoteBubble x={115} y={128} rotate={5} title="Lead Designer" sub="8+ years required" letter="8+" />
        <NoteBubble x={35} y={215} rotate={-3} title="App Designer" sub="Applications closed" letter="×" />
      </>
    );
  }
  if (index === 1) {
    return (
      <>
        <NoteBubble x={42} y={58} rotate={-5} title="Ayush Prakash" sub="Product designer" letter="AP" color="#047857" />
        <NoteBubble x={97} y={150} rotate={3} title="“Know any teams" sub="hiring in Mumbai?”" letter="…" color="#4565ac" width={264} />
        <NoteBubble x={38} y={238} rotate={-5} title="New message" sub="To whom?" letter="?" color="#ba573b" width={224} />
      </>
    );
  }
  return (
    <>
      <NoteBubble x={35} y={40} rotate={-7} title="Inbox" sub="New application" letter="@" color="#4565ac" />
      <NoteBubble x={116} y={127} rotate={6} title="Team chat" sub="“Did you see my referral?”" letter="…" color="#047857" width={281} />
      <NoteBubble x={49} y={219} rotate={-5} title="Hiring_final_v3.xlsx" sub="Last edited on Monday" letter="▦" color="#ba573b" width={275} />
    </>
  );
}

function OutcomeSvg({ index, step }: { index: 0 | 1 | 2; step: number }) {
  const last = step === 2;
  const rows: [string, string, string, string][] = last
    ? [
        ["Maya Shah", "Application submitted", "MS", "Track application"],
        ["Ayush Prakash", "Invitation accepted", "AP", "Track referral"],
        ["Maya Shah", "Direct application", "MS", "Review applications"],
      ]
    : [
        ["Mumbai · Hybrid", "2–4 years of experience", "⌕", "Apply directly"],
        ["Ayush Prakash", "Mobile app designer", "AP", "Send private invite"],
        ["Applications", "Direct and Scout referrals", "+", "Publish opening"],
      ];
  const activeRow = rows[index];

  return (
    <>
      <g transform="translate(36 35)">
        <g className={styles.bubble} data-anim="pop">
          <rect className={styles.paper} width="333" height="259" rx="17" />
          <text x="22" y="36" fontSize="19" className={styles.good} style={{ fontWeight: 800 }}>
            QuestEdge
          </text>
          <text x="22" y="73" fontSize="23" style={{ fontWeight: 700 }}>
            Product Designer
          </text>
          <text x="22" y="98" className={styles.fine}>
            Studio Kite · Mumbai
          </text>
          <path d="M22 115h289" stroke="#d5e3de" />

          {index === 2 && last ? (
            <>
              <g data-anim="pop">
                <text x="22" y="148">Maya Shah</text>
                <text x="310" y="148" textAnchor="end" className={styles.fine}>
                  Direct application
                </text>
              </g>
              <g data-anim="pop">
                <text x="22" y="184">Ayush Prakash</text>
                <text x="310" y="184" textAnchor="end" className={styles.fine}>
                  Scout referral
                </text>
              </g>
            </>
          ) : (
            <g data-anim="pop">
              <circle cx="46" cy="158" r="24" fill="#d9f5e9" />
              <text x="46" y="164" textAnchor="middle" className={styles.good}>
                {activeRow[2]}
              </text>
              <text x="82" y="153" fontSize="17">
                {activeRow[0]}
              </text>
              <text x="82" y="176" className={styles.fine}>
                {activeRow[1]}
              </text>
            </g>
          )}

          <g data-anim="pop">
            <rect x="20" y="202" width="293" height="41" rx="8" fill="#047857" />
            <text x="166" y="228" textAnchor="middle" style={{ fill: "#ffffff" }}>
              {activeRow[3]}
            </text>
          </g>

          {last ? (
            <g data-anim="pop">
              <circle cx="309" cy="24" r="25" fill="#10b981" stroke="#ffffff" strokeWidth="4" />
              <path
                d="M299 23l7 8 13-15"
                fill="none"
                stroke="#ffffff"
                strokeWidth="4"
                strokeLinecap="round"
              />
            </g>
          ) : (
            <path
              data-anim="pointer"
              d="M0 0l3 30 7-8 7 13 6-3-7-13 10-1Z"
              fill="#142338"
              stroke="#ffffff"
              strokeWidth="2"
              style={{ transform: "translate(247px, 224px)" }}
            />
          )}
        </g>
      </g>

      {step === 1 && index === 0 && (
        <g data-anim="detail" style={{ opacity: 0 }}>
          <rect width="307" height="49" rx="24" fill="#047857" />
          <g transform="translate(16 12)" stroke="#ffffff" strokeWidth="2" fill="none" strokeLinecap="round">
            <circle cx="10" cy="10" r="7" />
            <path d="m15 15 6 6" />
          </g>
          <text x="54" y="31" style={{ fill: "#ffffff" }} fontSize="17">
            Product design · Mumbai
          </text>
        </g>
      )}
      {step === 1 && index === 1 && (
        <g data-anim="detail" style={{ opacity: 0 }}>
          <circle r="32" fill="#047857" />
          <g transform="translate(-18 -18) scale(1.5)" stroke="#ffffff" strokeWidth="1.7" strokeLinejoin="round" fill="none">
            <path d="m21 3-7 18-4-7-7-4 18-7ZM10 14 21 3" />
          </g>
        </g>
      )}
      {step === 1 && index === 2 && (
        <>
          <g data-anim="detail" style={{ opacity: 0 }}>
            <circle r="25" fill="#047857" />
            <g transform="translate(-13 -13) scale(1.08)" stroke="#ffffff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="4" width="20" height="16" rx="3" />
              <path d="m3 6 9 7 9-7" />
            </g>
          </g>
          <g data-anim="second" style={{ opacity: 0 }}>
            <circle r="25" fill="#4565ac" />
            <g transform="translate(-13 -13) scale(1.08)" stroke="#ffffff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 16a9 9 0 1 1 5 4l-6 1Z" />
              <path d="M8 10h8m-8 4h5" />
            </g>
          </g>
        </>
      )}
    </>
  );
}

export function ThreeStoriesSection() {
  const sectionRef = useRef<HTMLElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const wordsRef = useRef<HTMLDivElement>(null);
  const selectorRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);

  const currentRef = useRef(0);
  const playingRef = useRef(false);
  const elapsedRef = useRef(0);
  const stampRef = useRef(0);
  const frameRef = useRef<number | null>(null);
  const animationsRef = useRef<Animation[]>([]);
  const autoPausedRef = useRef(false);
  const reduceMotionRef = useRef(false);

  const storyIndex = Math.floor(current / 3) as 0 | 1 | 2;
  const step = current % 3;
  const activeStory = STORIES[storyIndex];
  const activeScene = activeStory.scenes[step];

  const paintProgress = useCallback(() => {
    const t = elapsedRef.current;
    animationsRef.current.forEach((a) => {
      try {
        a.currentTime = t;
      } catch {
        // Ignore cancelled animation edge cases
      }
    });
    const cur = currentRef.current;
    selectorRefs.current.forEach((btn, idx) => {
      if (!btn) return;
      const p = Math.min(1, Math.max(0, (cur + t / DURATION_MS - 3 * idx) / 3));
      btn.style.setProperty("--progress", String(p));
    });
  }, []);

  const stopLoop = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
  }, []);

  const buildAnimations = useCallback(() => {
    animationsRef.current.forEach((a) => a.cancel());
    animationsRef.current = [];
    if (reduceMotionRef.current || !svgRef.current) return;

    const svg = svgRef.current;
    const i = Math.floor(currentRef.current / 3);
    const s = currentRef.current % 3;

    const queue = (
      node: Element | null | undefined,
      frames: Keyframe[],
      duration: number,
      delay = 0,
      iterations = 1,
    ) => {
      if (!node || typeof node.animate !== "function") return;
      const anim = node.animate(frames, {
        duration,
        delay,
        iterations,
        fill: delay >= 5900 ? "forwards" : "both",
        easing: "cubic-bezier(.25,.7,.3,1)",
      });
      anim.pause();
      animationsRef.current.push(anim);
    };

    queue(wordsRef.current, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], 480);
    if (s === 0) {
      queue(svg.querySelector('[data-anim="actor"]'), [{ opacity: 0, transform: "translateX(25px)" }, { opacity: 1, transform: "none" }], 550);
    }
    queue(svg.querySelector('[data-anim="head"]'), [{ transform: "rotate(0deg)" }, { transform: s ? "rotate(4deg)" : "rotate(-6deg)" }, { transform: "rotate(0deg)" }], 2900, 0, 3);
    queue(svg.querySelector('[data-anim="eyes"]'), [{ transform: "scaleY(1)", offset: 0.89 }, { transform: "scaleY(.04)", offset: 0.94 }, { transform: "scaleY(1)" }], 2400, 0, 3);
    queue(svg.querySelector('[data-anim="typing"]'), [{ transform: "translateY(0)" }, { transform: "translateY(-5px)" }, { transform: "translateY(0)" }], s ? 460 : 1900, 0, 16);
    queue(svg.querySelector('[data-anim="steam"]'), [{ opacity: 0, transform: "translateY(7px)" }, { opacity: 0.85 }, { opacity: 0, transform: "translateY(-14px)" }], 2250, 0, 4);

    svg.querySelectorAll('[data-anim="pop"]').forEach((node, k) => {
      queue(
        node,
        [
          { opacity: 0, transform: s ? "translateY(14px)" : "translate(-23px, 13px)" },
          { opacity: 1, transform: "translate(0, 0)" },
        ],
        580,
        (s === 1 && i === 0 ? 1400 : 110) + k * (s ? 470 : 790),
      );
      if (s === 0) {
        queue(
          node,
          [
            { opacity: 1, transform: "translate(0, 0)" },
            { opacity: 0, transform: "translate(172px, 112px) scale(.25)" },
          ],
          500,
          5910 + k * 140,
        );
      }
    });

    if (s === 1) {
      const path =
        i === 0
          ? ["translate(45px,95px)", "translate(45px,145px)", "translate(45px,178px) scale(.8)"]
          : i === 1
            ? ["translate(242px,246px) scale(.4)", "translate(314px,156px)", "translate(385px,38px) scale(.5)"]
            : ["translate(28px,70px)", "translate(114px,93px)", "translate(203px,201px) scale(.5)"];
      const moving = (pts: string[]) => pts.map((transform, j) => ({ transform, opacity: j === 1 ? 1 : 0 }));
      queue(svg.querySelector('[data-anim="detail"]'), moving(path), i === 0 ? 1850 : 1530, i === 0 ? 0 : 4900);
      if (i === 2) {
        queue(
          svg.querySelector('[data-anim="second"]'),
          moving(["translate(374px,75px)", "translate(289px,106px)", "translate(203px,201px) scale(.5)"]),
          1510,
          5080,
        );
      }
    }

    queue(
      svg.querySelector('[data-anim="pointer"]'),
      [
        { opacity: 0, transform: "translate(305px,273px)" },
        { opacity: 1, transform: "translate(247px,224px)", offset: 0.72 },
        { opacity: 1, transform: "translate(247px,224px) scale(.74)", offset: 0.85 },
        { opacity: 1, transform: "translate(247px,224px)" },
      ],
      1610,
      3150,
    );
  }, []);

  const tick = useCallback(
    (now: number) => {
      if (!playingRef.current) return;
      elapsedRef.current += Math.min(100, now - stampRef.current);
      stampRef.current = now;
      if (elapsedRef.current >= DURATION_MS) {
        if (currentRef.current < TOTAL_SCENES - 1) {
          const nextScene = currentRef.current + 1;
          currentRef.current = nextScene;
          elapsedRef.current = 0;
          setCurrent(nextScene);
          setIsCompleted(false);
          frameRef.current = requestAnimationFrame(tick);
          return;
        }
        elapsedRef.current = DURATION_MS;
        playingRef.current = false;
        setPlaying(false);
        setIsCompleted(true);
        paintProgress();
        stopLoop();
        return;
      }
      paintProgress();
      frameRef.current = requestAnimationFrame(tick);
    },
    [paintProgress, stopLoop],
  );

  const setRunning = useCallback(
    (shouldPlay: boolean) => {
      stopLoop();
      playingRef.current = shouldPlay;
      setPlaying(shouldPlay);
      if (shouldPlay) {
        setIsCompleted(false);
        stampRef.current = performance.now();
        frameRef.current = requestAnimationFrame(tick);
      }
    },
    [stopLoop, tick],
  );

  const goToScene = useCallback(
    (target: number, shouldPlay: boolean) => {
      const normalized = (target + TOTAL_SCENES) % TOTAL_SCENES;
      currentRef.current = normalized;
      elapsedRef.current = shouldPlay ? 0 : 4600;
      setIsCompleted(false);
      setCurrent(normalized);
      setRunning(shouldPlay);
    },
    [setRunning],
  );

  // Rebuild & paint WAAPI animations whenever the rendered scene changes
  useEffect(() => {
    buildAnimations();
    paintProgress();
  }, [current, buildAnimations, paintProgress]);

  // Initial mount: honor prefers-reduced-motion and pause when scrolled out of view
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    reduceMotionRef.current = mq.matches;
    if (!mq.matches) {
      elapsedRef.current = 0;
      setRunning(true);
    } else {
      elapsedRef.current = 4600;
      paintProgress();
      setRunning(false);
    }

    const handleChange = () => {
      reduceMotionRef.current = mq.matches;
      goToScene(currentRef.current, !mq.matches);
    };
    mq.addEventListener("change", handleChange);

    const host = sectionRef.current;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting && playingRef.current) {
          setRunning(false);
          autoPausedRef.current = true;
        } else if (entry.isIntersecting && autoPausedRef.current) {
          autoPausedRef.current = false;
          setRunning(true);
        }
      },
      { threshold: 0.1 },
    );
    if (host) observer.observe(host);

    return () => {
      stopLoop();
      animationsRef.current.forEach((a) => a.cancel());
      animationsRef.current = [];
      mq.removeEventListener("change", handleChange);
      observer.disconnect();
    };
  }, [goToScene, paintProgress, setRunning, stopLoop]);

  const handleToggle = () => {
    if (elapsedRef.current >= DURATION_MS) {
      goToScene(0, true);
    } else {
      setRunning(!playingRef.current);
    }
  };

  return (
    <section
      ref={sectionRef}
      aria-label="One job. Three stories."
      className={styles.section}
    >
      <div className={styles.sceneBody}>
        <div className={styles.sceneHeader}>
          <h1 className={styles.sceneTitle}>One job. Three stories.</h1>
          <div className={styles.transport}>
            <button
              type="button"
              className={styles.roundBtn}
              aria-label="Previous scene"
              onClick={() => goToScene(currentRef.current - 1, playingRef.current)}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`${styles.roundBtn} ${styles.toggleBtn}`}
              aria-label={playing ? "Pause" : isCompleted ? "Replay" : "Play"}
              onClick={handleToggle}
            >
              {playing ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : isCompleted ? (
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 translate-x-[1px]" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              className={styles.roundBtn}
              aria-label="Next scene"
              onClick={() => goToScene(currentRef.current + 1, playingRef.current)}
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className={styles.stage}>
          <div className={styles.copy}>
            <div className={styles.who}>{activeStory.whoLabel}</div>
            <div ref={wordsRef} className={styles.words}>
              <h2 className={styles.headline}>{activeScene.headline}</h2>
              <p className={styles.body}>{activeScene.body}</p>
            </div>
            <Link href={activeStory.ctaHref} className={styles.action}>
              <span>{activeStory.ctaLabel}</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </Link>
          </div>

          <div className={styles.drawing}>
            <svg
              ref={svgRef}
              className={styles.art}
              viewBox="0 0 680 470"
              aria-hidden="true"
            >
              <path
                d="M85 427Q4 352 57 220T283 58Q462-22 573 72T616 427Z"
                fill="#e1f6ec"
              />
              <circle cx="498" cy="188" r="171" fill="#d2f1e2" />
              <path
                d="M86 337Q-16 95 233 73T459 44"
                stroke="#8acbb1"
                strokeWidth="2"
                strokeDasharray="6 8"
                fill="none"
              />
              <g fill="#aadac7">
                <circle cx="68" cy="83" r="6" />
                <circle cx="90" cy="63" r="3" />
                <path d="M608 143q0-18 15-18-15 0-15-18 0 18-15 18 15 0 15 18" />
              </g>
              <g transform="translate(606 357)">
                <g fill="none" stroke="#257455" strokeWidth="3">
                  <path d="M4 18Q12-80 40-106M5 20Q1-67-20-85M7 17Q22-20 51-29" />
                </g>
                <path
                  fill="#399a73"
                  d="M13-59q-5-45 39-61-1 42-39 61M0-25q-38-14-35-70 32 9 35 70"
                />
                <path fill="#0f6f50" d="M13-5q15-53 51-37Q57-10 13-5" />
                <path fill="#ffbb79" d="M-20 0h62l-9 69h-44Z" />
                <rect x="-24" width="70" height="12" rx="4" fill="#de8952" />
              </g>
              <path
                d="M50 428H660"
                stroke="#386756"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <ellipse cx="372" cy="439" rx="278" ry="9" fill="#dbece4" />

              <ActorSvg key={`actor-${storyIndex}-${step}`} index={storyIndex} step={step} />
              <g key={`props-${storyIndex}-${step}`}>
                {step === 0 ? (
                  <ProblemsSvg index={storyIndex} />
                ) : (
                  <OutcomeSvg index={storyIndex} step={step} />
                )}
              </g>

              <g>
                <path
                  d="M241 319q-2-11 10-11h180q11 0 14 11l27 98H267Z"
                  fill="#152c41"
                />
                <path
                  d="M236 319q-2-11 10-11h178q11 0 14 11l27 98H262Z"
                  fill="#365269"
                />
                <path
                  d="M262 415h250v5q0 7-8 7H270q-8 0-8-7Z"
                  fill="#162c40"
                />
                <path
                  d="M355 352a12 12 0 1 0 2 17l7 5-4-12a12 12 0 0 0-5-10"
                  fill="#c2f5de"
                />
                <circle cx="349" cy="362" r="6" fill="#365269" />
              </g>

              <g transform="translate(121 365)">
                <path
                  d="M3 10Q-37 3-26 32q6 13 30 11"
                  fill="none"
                  stroke="#087a59"
                  strokeWidth="8"
                />
                <path
                  d="M-3 0h60l-5 50q-1 12-13 12H16Q2 62 2 50Z"
                  fill="#09986c"
                />
                <path d="M8 6h8v45h-3Z" fill="#44ba8b" />
                <path
                  data-anim="steam"
                  d="M12-10q-10-10 0-19t0-18M31-9q-8-10 0-19"
                  fill="none"
                  stroke="#86bda8"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              </g>
            </svg>
          </div>
        </div>

        <nav className={styles.selectorNav} aria-label="Choose a story">
          {STORIES.map((story, idx) => (
            <button
              key={story.id}
              ref={(el) => {
                selectorRefs.current[idx] = el;
              }}
              type="button"
              aria-current={storyIndex === idx ? "true" : undefined}
              className={styles.selectorBtn}
              onClick={() => goToScene(idx * 3, playingRef.current)}
            >
              <svg
                aria-hidden="true"
                viewBox="-100 -109 200 200"
                className={styles.selectorAvatar}
              >
                <circle cy="-9" r="100" fill={story.palette[5]} />
                <CharacterFace index={idx as 0 | 1 | 2} happy />
              </svg>
              <span>
                <span className={styles.selectorLabel}>{story.roleLabel}</span>
                <span className={styles.selectorSub}>{story.tagline}</span>
              </span>
            </button>
          ))}
        </nav>
      </div>
    </section>
  );
}
