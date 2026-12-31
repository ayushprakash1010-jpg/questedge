import { NextResponse } from "next/server";

export const VERIFY_EMAIL_PATH = "/verify-email";
export const SIGN_IN_ERROR_PATH = "/sign-in-error";

/** An error as Auth0's library reports it. `cause` holds the code and text Auth0 sent. */
interface CallbackError {
  code?: string;
  cause?: unknown;
}

function auth0Answer(error: CallbackError): { code: string; message: string } {
  const { code, message } = (error.cause ?? {}) as { code?: unknown; message?: unknown };
  return { code: String(code ?? ""), message: String(message ?? "") };
}

/** Our sign-in rule in Auth0 turns away people who have not verified their email yet. */
function needsEmailVerification(error: CallbackError): boolean {
  const { code, message } = auth0Answer(error);
  return code === "access_denied" && /verif/i.test(message) && /e-?mail/i.test(message);
}

/**
 * Where people go after Auth0 sends them back. Auth0's text arrives in the web address, where
 * anyone could change it, so it only picks the page. It is never shown, passed on or logged.
 */
export function finishSignIn(
  error: CallbackError | null,
  returnTo: string | undefined,
  appBaseUrl: string,
): NextResponse {
  const baseUrl = appBaseUrl.replace(/\/+$/, "");
  if (!error) {
    const path = `/${(returnTo ?? "").replace(/^\/+/, "")}`;
    return NextResponse.redirect(`${baseUrl}${path}`);
  }

  const isUnverified = needsEmailVerification(error);
  console.warn(`Sign-in stopped: ${isUnverified ? "email not verified" : error.code ?? "unknown"}`);
  return NextResponse.redirect(
    `${baseUrl}${isUnverified ? VERIFY_EMAIL_PATH : SIGN_IN_ERROR_PATH}`,
    303,
  );
}
