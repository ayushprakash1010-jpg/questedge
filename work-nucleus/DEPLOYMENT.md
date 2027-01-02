# QuestEdge Deployment Runbook

| Part | Runs on |
| --- | --- |
| Website (`frontend`) and Support Admin (`support-admin`), Next.js | Vercel, one project each |
| API and background jobs (`backend`), NestJS and pg-boss | Render, one Web Service |
| Database | Supabase Postgres |
| Files: resumes, joining documents, offer and compensation letters | S3-compatible storage, such as Cloudflare R2 |
| Email | Resend, with Brevo as the standby |
| AI | Google Gemini, with Groq as the backup |
| Sign-in | Auth0 |
| Error reports (optional) | Sentry, free Developer plan |

Background jobs and caching need no other service: pg-boss keeps its queues in Postgres, and the cache is in the API's memory.

The settings are listed with example values in `backend/.env.example`, `frontend/.env.example` and `support-admin/.env.example`. This guide covers the ones that need a decision. **Never commit real values.**

---

## Step 1: Database (Supabase)

1. Create a project on [supabase.com](https://supabase.com/).
2. Copy the **session pooler** connection string (port `5432`) and use it as `DATABASE_URL`, with `?sslmode=require` at the end.
   - Do not use the transaction pooler (port `6543`). Migrations and pg-boss need a connection that lasts for the whole session.
   - The direct connection needs IPv6, which Render does not have, unless you add Supabase's IPv4 add-on.
3. Turn off Supabase's **Data API**. The app does not use it, and it can serve tables in the `public` schema to anyone who has the project's public key.

---

## Step 2: Migrations

Migrations are in `backend/prisma/migrations`. The API applies new ones every time it starts, before it takes requests, so a normal deploy needs no extra step.

`npm run start:prod` does three things in order:

1. `prisma/ensure-baseline.js` looks for a database that was made with `prisma db push` and has no migration history. If it finds one, it marks `0001_baseline` as applied. It changes no data.
2. `prisma migrate deploy` applies what is missing.
3. `node dist/main` starts the API.

---

## Step 3: API (Render)

Create a **Web Service** from the repository:

- **Root Directory**: `work-nucleus/backend`
- **Build Command**: `npm install --legacy-peer-deps --include=dev && npx prisma generate && npm run build`
- **Start Command**: `npm run start:prod`
- **Health Check Path**: `/api/v1/health`

### Required

The API does not start in production without the first three.

- `DATABASE_URL`: from Step 1.
- `AUTH0_DOMAIN`: the Auth0 tenant or custom domain.
- `AUTH0_AUDIENCE`: the Auth0 API identifier.
- `NODE_ENV=production` and `PORT=3000`.
- `FRONTEND_URL`: the exact address of the website. Links in emails use it, and it is allowed to call the API. Put any other allowed addresses, such as Support Admin, in `EXTRA_CORS_ORIGINS`, separated by commas.
- `AUTH0_MANAGEMENT_CLIENT_ID` and `AUTH0_MANAGEMENT_CLIENT_SECRET`: a machine-to-machine application for Auth0's Management API. If `AUTH0_DOMAIN` is a custom domain, also set `AUTH0_MANAGEMENT_DOMAIN` to the tenant's own `*.auth0.com` domain.
- `AUTH0_SYNC_SECRET`: a long random value. See "Sync webhook" in Step 6.
- `INTERNAL_API_KEY`: a long random value. It signs video interview links if `AUTH0_SYNC_SECRET` is not set.
- `SUPPORT_ADMIN_SUBS` and `SUPPORT_ADMIN_EMAILS`: who may use Support Admin, separated by commas.

### Security and limits

- `PROXY_SHARED_SECRET`: a long random value, for example from `openssl rand -hex 32`. Set the same value here and on the website's Vercel project. The website calls this API for its visitors, so without it everyone who is not signed in shares one request limit. With it, each visitor gets their own. You can set it in any order: until both sides have the same value, the shared limit applies and nothing breaks. Signed-in people always have their own limit.
- `REQUIRE_VERIFIED_EMAIL_TO_PUBLISH`: off unless exactly `true`. **Production runs with `true`.** Company users then need a verified email in Auth0 to publish a job. They can still sign in and save drafts. Before you turn it on somewhere new, check that every live company account shows a verified email in Auth0.
- `GUEST_CONFIRM_DAILY_CAP`: default `60`. The most emails a day to people who apply without signing in, including the link that adds the application to an existing account.
- `ENABLE_SWAGGER=false`: keeps the API documentation private.
- Leave `ENABLE_DEMO_MODE` and `ENABLE_SIMULATED_PAYOUTS` unset.

### Email

- `RESEND_API_KEY` and `RESEND_FROM_EMAIL`: sends all email. The sender's domain must be verified in Resend.
- `BREVO_API_KEY` and `BREVO_FROM_EMAIL`: the standby, used when Resend fails or runs out of quota. The sender must be verified in Brevo too. The API contacts Brevo when it starts and once a week, so that the key is not switched off for being unused.
- `CONTACT_INBOX_EMAIL`: who gets messages from the contact form. Falls back to `SUPPORT_ADMIN_EMAILS`.

### AI

- `GEMINI_API_KEY`: used for all AI features.
- `GROQ_API_KEY`: the backup when Gemini is rate-limited or down, for candidate matching and screening, reports, job descriptions, interview questions, feedback and analytics. Background check, appraisal, peer feedback, decision and offer data only goes to Gemini. Turn on Zero Data Retention in the Groq console first. Set `AI_PROVIDER_ORDER=gemini` to switch Groq off.
- `AI_DAILY_CALLS_PER_COMPANY`: default `1000`. The most AI answers one company gets in a day, so that one company cannot use up the quota everyone shares. `0` turns the limit off. The count starts again at midnight UTC (05:30 IST). Matching candidates to a company's jobs is counted separately, with the same limit. Over the limit, AI features use their fallbacks or say that AI is unavailable, and the log names the company once a day.
- `RESUME_SCORING_NIGHTLY_CAP`: default `100`. The most resumes one scoring run picks up. The daily run starts at 06:30 UTC (12:00 IST), shortly before Gemini's free quota resets, so that daytime requests keep theirs.
- `GEMINI_MODEL`, `GEMINI_FAST_MODELS`, `GEMINI_HEAVY_MODELS`, `GROQ_MODEL` and `GROQ_TPM_LIMIT`: optional. See `backend/.env.example`.

### Files

- `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET` and `S3_OFFERS_BUCKET`. The key needs to read, write, delete and list objects in both buckets. Deleting an account removes the person's files. Without delete and list access those jobs keep failing for about two weeks and then stop, and the files stay.

### Error reports

- `SENTRY_DSN`: optional. Sends 5xx answers, crashes and failed background jobs to Sentry, without personal data. Nothing is sent while it is empty. See Step 7.

### Optional integrations

Everything below can be added later without code changes. Until then the feature is off or says that it is not available. Leave `DIGIO_SANDBOX`, `AUTHBRIDGE_SANDBOX` and `MSG91_SANDBOX` unset in production.

- **Coding assessments:** `JUDGE0_API_URL`, `JUDGE0_API_KEY` and `JUDGE0_API_HOST`. Coding challenges unlock once `GET /api/v2/assessment-take/coding-status` reports `enabled: true`.
- **SMS and WhatsApp codes for background check consent (MSG91):** `MSG91_AUTH_KEY`, `MSG91_SMS_SENDER_ID` and `MSG91_WEBHOOK_SECRET`. Codes go by email without it.
- **WhatsApp messages to hiring managers (Twilio):** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_NUMBER` and `TWILIO_CONTENT_SID`.
- **E-signatures (Digio):** `DIGIO_CLIENT_ID`, `DIGIO_CLIENT_SECRET` and `DIGIO_WEBHOOK_SECRET`.
- **Background checks (AuthBridge):** `AUTHBRIDGE_API_KEY` and `AUTHBRIDGE_WEBHOOK_SECRET`.
- **Jobs from other sites:** `FEATURE_EXTERNAL_JOBS=true`, and `RAPIDAPI_KEY` for the search source. The website has its own switch, `NEXT_PUBLIC_FEATURE_EXTERNAL_JOBS`.

The API does not start in production if a vendor's key is set without its webhook secret, or if a secret still has a development value.

---

## Step 4: Website (Vercel)

Create a Vercel project with **Root Directory** `work-nucleus/frontend`, and set:

- `AUTH0_SECRET`: 32 random bytes, for example from `openssl rand -hex 32`.
- `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID` and `AUTH0_CLIENT_SECRET`: from an Auth0 application of type **Regular Web Application**.
- `AUTH0_AUDIENCE`: the same API identifier as on Render.
- `APP_BASE_URL`: the exact address of the website, such as `https://app.example.com`.
- `NEXT_PUBLIC_API_URL`: the address of the API on Render.
- `PROXY_SHARED_SECRET`: the same value as on Render. Never give it a name that starts with `NEXT_PUBLIC_`, because those values are sent to every browser.
- `NEXT_PUBLIC_POSTHOG_KEY` and `NEXT_PUBLIC_POSTHOG_HOST=/ingest`: optional, for analytics.
- `NEXT_PUBLIC_SENTRY_DSN`: optional, for error reports. Set it for **Production only**, so that previews do not use up the quota, and then redeploy. See Step 7.

---

## Step 5: Support Admin (Vercel)

Create a second project with **Root Directory** `work-nucleus/support-admin`. It uses the same setting names as the website, but with **its own Auth0 application**, and it also needs:

- `AUTH0_CONNECTION`: an Auth0 database connection with sign-ups turned off, so that nobody can register for it.
- `APP_BASE_URL`: its own address.
- `NEXT_PUBLIC_MAIN_APP_URL`: the address of the website.

Add its address to `EXTRA_CORS_ORIGINS` on Render. On the website's project, set `NEXT_PUBLIC_SUPPORT_ADMIN_URL` to the same address.

---

## Step 6: Auth0

### Addresses

For each of the two applications:

- **Allowed Callback URLs**: `https://<address>/auth/callback`
- **Allowed Logout URLs**: `https://<address>`
- **Allowed Web Origins**: `https://<address>`

### Post-Login Action

This Action turns away people who have not verified their email, and tells the API when the email is verified. Add it under **Actions > Triggers > post-login**.

```js
exports.onExecutePostLogin = async (event, api) => {
  if (!event.user.email_verified) {
    api.access.deny('Please verify your email address before you sign in.');
    return;
  }
  api.accessToken.setCustomClaim('https://api.questedge.com/email_verified', true);
};
```

- Keep the words "verify" and "email" in the message. The website looks for them to show its `/verify-email` page. For any other refusal it shows `/sign-in-error`. It never shows Auth0's own text.
- Keep the name of the claim as it is. Candidates and talent scouts only see referral requests, offers and background checks once their email is verified. Without the claim the API still works, but has to ask Auth0 about it.

### Verification emails

Auth0's built-in email sender is only for testing. Under **Branding > Email Provider**, choose Resend and use a sender on the domain you verified there. If people say the email did not arrive, look at Resend's log first.

### Sync webhook

`POST /api/v1/auth/sync` saves a user from Auth0. It needs the header `x-auth0-webhook-secret` with the value of `AUTH0_SYNC_SECRET`. If you call it from an Action, send `emailVerified: event.user.email_verified`. Without `true` there, the email is not saved.

---

## Step 7: Error reports (Sentry, optional)

1. Create the organization in the **EU** region. Both addresses (DSN) then contain `ingest.de.sentry.io`. The region cannot be changed later.
2. Create two projects: Node.js for the API and Next.js for the website. Skip Sentry's setup wizard, because the code is already in place. Put each project's DSN in the setting above. On Vercel, keep **Automatically expose System Environment Variables** on, so that a website error shows which commit it came from.
3. In both projects, under **Settings > Security & Privacy**, turn on **Prevent Storing of IP Addresses** and leave the data scrubber on.
4. Add an alert that emails you about every new issue, and an uptime monitor for `https://<api address>/api/v1/health/ready`.

`docs/runbooks/incident-response.md` says what is reported, the limits of the free plan, and what to do when an alert arrives.

---

## After a deploy

1. `GET /api/v1/health?db=true` on the API answers `"status": "ok"` and `"db": "ok"`.
2. The API's log has no warnings from `EnvValidation` that you did not expect.
3. Sign in on the website, and open a public job link while signed out.
4. Sign up with a new address and check that the verification email arrives, and that `/verify-email` appears if you sign in before you open its link.

To undo a deploy, redeploy the previous version on Render and Vercel. Migrations are not undone, so write new ones so that the previous version still works with them.
