import { ImageResponse } from "next/og";
import { distinctValues } from "@/lib/mandate-utils";
import { fetchUnifiedPublicJob } from "@/lib/public-job";

export const runtime = "edge";
export const alt = "QuestEdge Open Role";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default async function Image({
  params,
}: {
  params: { slug: string };
}) {
  const job = await fetchUnifiedPublicJob(params.slug).catch(() => null);

  const title = job?.title || "Open Role on QuestEdge";
  const org = job?.organization || "QuestEdge";
  const metaPills = distinctValues([
    job?.location,
    job?.workModel,
    job?.requiredExperience,
    job?.compensationLabel,
  ]);
  const skills = (job?.mandatorySkills || []).slice(0, 4);

  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#081C15",
          backgroundImage:
            "radial-gradient(circle at 20% 20%, rgba(15, 77, 42, 0.55) 0%, transparent 55%), radial-gradient(circle at 85% 85%, rgba(78, 168, 85, 0.3) 0%, transparent 50%)",
          padding: "72px",
          fontFamily: "sans-serif",
          color: "#FFFFFF",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <div
              style={{
                width: "48px",
                height: "48px",
                borderRadius: "14px",
                backgroundColor: "#0F4D2A",
                border: "2px solid #4EA855",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#86EFAC",
                fontSize: "28px",
                fontWeight: 800,
              }}
            >
              Q
            </div>
            <span style={{ fontSize: "28px", fontWeight: 700, color: "#E2E8F0" }}>
              QuestEdge
            </span>
          </div>

          <div
            style={{
              display: "flex",
              padding: "8px 18px",
              borderRadius: "999px",
              backgroundColor: job?.isClosed
                ? "rgba(245, 158, 11, 0.2)"
                : "rgba(16, 185, 129, 0.18)",
              border: job?.isClosed
                ? "1px solid rgba(251, 191, 36, 0.5)"
                : "1px solid rgba(52, 211, 153, 0.5)",
              color: job?.isClosed ? "#FDE68A" : "#A7F3D0",
              fontSize: "18px",
              fontWeight: 700,
            }}
          >
            {job?.isClosed
              ? "Role Closed"
              : job?.acceptsDirectApply === false
              ? "Referral Only"
              : "Now Hiring"}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ display: "flex", fontSize: "26px", fontWeight: 600, color: "#86EFAC" }}>
            {org}
          </div>
          <div
            style={{
              display: "flex",
              fontSize: title.length > 44 ? "46px" : "56px",
              fontWeight: 900,
              lineHeight: 1.12,
              letterSpacing: "-1px",
              color: "#FFFFFF",
            }}
          >
            {title}
          </div>

          {metaPills.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", marginTop: "6px" }}>
              {metaPills.map((item) => (
                <div
                  key={item}
                  style={{
                    display: "flex",
                    padding: "8px 16px",
                    borderRadius: "10px",
                    backgroundColor: "rgba(255, 255, 255, 0.1)",
                    border: "1px solid rgba(255, 255, 255, 0.18)",
                    fontSize: "20px",
                    color: "#F1F5F9",
                  }}
                >
                  {item}
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            {skills.map((skill) => (
              <div
                key={skill}
                style={{
                  display: "flex",
                  padding: "6px 14px",
                  borderRadius: "999px",
                  backgroundColor: "rgba(99, 102, 241, 0.22)",
                  border: "1px solid rgba(129, 140, 248, 0.45)",
                  fontSize: "18px",
                  color: "#E0E7FF",
                }}
              >
                {skill}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", fontSize: "20px", color: "#94A3B8" }}>
            questedge.in
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
