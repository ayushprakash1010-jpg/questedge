import { NextRequest, NextResponse } from "next/server";
import { auth0 } from "@/lib/auth0";
import { getApiUrl } from "@/lib/api-url";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const session = await auth0.getSession();
    if (!session) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    console.log("[Onboarding API] Session found:", !!session);

    let accessToken;
    try {
      const tokenObj = await auth0.getAccessToken();
      accessToken = tokenObj.token;
      console.log("[Onboarding API] Access token fetched. Length:", accessToken?.length);
    } catch (e: any) {
      console.error("[Onboarding API] getAccessToken error:", e);
      return NextResponse.json({ error: "getAccessToken error: " + e.message }, { status: 400 });
    }

    const body = await req.json();
    const apiUrl = getApiUrl();
    const role = body.role || (body.orgName ? "company" : undefined);

    let targetEndpoint = `${apiUrl}/api/v1/auth/provision`;
    let payload: any = {};

      const trimOrUndefined = (val: unknown) => {
        if (typeof val !== "string") return undefined;
        const trimmed = val.trim();
        return trimmed ? trimmed : undefined;
      };

      const expVal =
        body.experienceYears !== undefined &&
        body.experienceYears !== null &&
        String(body.experienceYears).trim() !== "" &&
        Number.isFinite(Number(body.experienceYears))
          ? Number(body.experienceYears)
          : undefined;
      if (role === "recruiter") {
        targetEndpoint = `${apiUrl}/api/v1/recruiter/profile`;
        // Recruiter email is derived server-side from verified Auth0 claims / /userinfo.
        payload = {
          name: trimOrUndefined(body.name) || session.user.name || "Talent Scout",
          phone: trimOrUndefined(body.phone),
          headline: trimOrUndefined(body.headline),
          specializations: Array.isArray(body.specializations) ? body.specializations : [],
          experienceYears: expVal,
          bio: trimOrUndefined(body.bio),
          linkedinUrl: trimOrUndefined(body.linkedinUrl),
          portfolioUrl: trimOrUndefined(body.portfolioUrl),
          ...(body.aiResumeEval && typeof body.aiResumeEval === "object"
            ? { aiResumeEval: body.aiResumeEval }
            : {}),
        };
      } else if (role === "candidate") {
        targetEndpoint = `${apiUrl}/api/v1/candidate/profile`;
        payload = {
          name: trimOrUndefined(body.name) || session.user.name || "Candidate",
          phone: trimOrUndefined(body.phone),
          headline: trimOrUndefined(body.headline),
          currentCompany: trimOrUndefined(body.currentCompany),
          currentDesignation: trimOrUndefined(body.currentDesignation),
          experienceYears: expVal,
          skills: Array.isArray(body.skills) ? body.skills : [],
          ...(Array.isArray(body.education) ? { education: body.education } : {}),
          ...(Array.isArray(body.certifications)
            ? { certifications: body.certifications }
            : {}),
          ...(Array.isArray(body.projects) ? { projects: body.projects } : {}),
          currentLocation: trimOrUndefined(body.currentLocation),
          workModel: trimOrUndefined(body.workModel),
          ...(body.profileLinks && typeof body.profileLinks === "object"
            ? { profileLinks: body.profileLinks }
            : {}),
          ...(trimOrUndefined(body.resumeSummary)
            ? { resumeSummary: trimOrUndefined(body.resumeSummary) }
            : {}),
          fallbackEmail: session.user.email,
        };
      } else {
      // Company provisioning
      payload = {
        orgName: trimOrUndefined(body.orgName) || "",
        industry: trimOrUndefined(body.industry),
        description: trimOrUndefined(body.description),
        website: trimOrUndefined(body.website),
        location: trimOrUndefined(body.location),
        companySize: trimOrUndefined(body.companySize),
        name: trimOrUndefined(body.name) || session.user.name,
        email: session.user.email,
      };
    }

    console.log("[Onboarding API] Sending to backend:", targetEndpoint, "for role:", role);

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    };
    if (session.user?.email) {
      headers["X-User-Email"] = session.user.email;
    }
    if (session.user?.name) {
      headers["X-User-Name"] = session.user.name;
    }

    const res = await fetch(targetEndpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });

    console.log("[Onboarding API] Backend responded with status:", res.status);
    
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }

    if (!res.ok) {
      let errMsg = data?.message || data?.error?.message || data?.error;
      if (Array.isArray(errMsg)) {
        errMsg = errMsg.filter(Boolean).join(", ");
      } else if (errMsg && typeof errMsg === "object") {
        errMsg = errMsg.message || JSON.stringify(errMsg);
      }
      return NextResponse.json(
        { error: errMsg || `Provisioning failed (${res.status})` },
        { status: res.status }
      );
    }

    return NextResponse.json({ success: true, role, data });
  } catch (err: any) {
    console.error("[Onboarding API] Catch-all error:", err?.message);
    return NextResponse.json(
      { error: "Unable to complete onboarding request. Please try again." },
      { status: 500 }
    );
  }
}
