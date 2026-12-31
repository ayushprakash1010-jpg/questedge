# QuestEdge Deployment Runbook

Production architecture: **Vercel** (Next.js frontend) + **Render** (NestJS backend + pg-boss background workers) + **Neon** (PostgreSQL) + **S3 / Cloudflare R2** (resumes, joining documents, offer letters, compensation letters) + **SendGrid / Resend** (transactional emails and BGV consent OTPs).

---

## Step 1: Database (Neon PostgreSQL)

1. Create a PostgreSQL project on [neon.tech](https://neon.tech/) (`questedge-db`) and copy the pooled / direct `DATABASE_URL` (`postgresql://...sslmode=require`).
2. Background job queues (`pg-boss`) and transactional persistence both run on Neon PostgreSQL, so no separate Redis service is required.

---

## Step 2: Baseline vs. Fresh Schema Migration

Migration history is stored in `backend/prisma/migrations/0001_baseline`.

- **Fresh Neon database:**
  ```bash
  cd backend
  npx prisma migrate deploy
  ```
- **Existing Neon database (previously synced with `prisma db push`):**
  Mark the baseline applied once without dropping or modifying existing data, then run `migrate deploy`:
  ```bash
  cd backend
  npx prisma migrate resolve --applied 0001_baseline
  npx prisma migrate deploy
  ```

---

## Step 3: Backend API (Render)

1. Create a **Web Service** on [render.com](https://render.com/) connected to your repository.
2. Configure build settings:
   - **Root Directory**: `backend`
   - **Build Command**: `npm install --legacy-peer-deps --include=dev && npx prisma generate && npm run build`
   - **Start Command**: `npm run start:prod` *(runs baseline check, `npx prisma migrate deploy`, and `node dist/main`)*
3. Set required **Environment Variables**:
   - `NODE_ENV=production`
   - `PORT=3000`
   - `DATABASE_URL` *(Neon connection string)*
   - `AUTH0_DOMAIN` *(Auth0 tenant or custom domain)*
   - `AUTH0_AUDIENCE` *(Auth0 API identifier)*
   - `AUTH0_MANAGEMENT_DOMAIN`, `AUTH0_MANAGEMENT_CLIENT_ID`, `AUTH0_MANAGEMENT_CLIENT_SECRET`
   - `AUTH0_SYNC_SECRET` *(strong random secret for post-login sync webhook. The webhook must send `emailVerified: event.user.email_verified`; without `true` there, the email it sends is not saved)*
   - `REQUIRE_VERIFIED_EMAIL_TO_PUBLISH` *(optional, off unless exactly `true`. When on, company users need a verified email in Auth0 to publish a job; they can still sign in and save drafts. Check that every live company account shows a verified email in Auth0 before turning it on)*
   - `GUEST_CONFIRM_DAILY_CAP` *(optional, default `60`; most emails a day to people who apply without signing in, including the link that adds the application to an existing account)*
   - `SUPPORT_ADMIN_SUBS` / `SUPPORT_ADMIN_EMAILS` *(comma-separated allowlist for platform admins)*
   - `FRONTEND_URL` *(exact production Vercel URL, e.g. `https://app.questedge.in`)*
   - `EXTRA_CORS_ORIGINS` *(optional comma-separated additional origins)*
   - `PROXY_SHARED_SECRET` *(optional; a long random value, e.g. `openssl rand -hex 32`, set to the same value here and on Vercel. The website calls this API for its visitors, so without it everyone who isn't signed in shares one request limit. With it, each visitor gets their own. Set it in any order: until both sides have the same value, nothing breaks and the shared limit applies. Signed-in people always have their own limit)*
   - `SENDGRID_API_KEY` + `SENDGRID_FROM_EMAIL` *(or `RESEND_API_KEY` + `RESEND_FROM_EMAIL`)*
   - `GEMINI_API_KEY` *(AI JD generation, match scoring, feedback & BGV summaries)*
   - `GROQ_API_KEY` *(optional backup when Gemini is rate-limited or down, for candidate matching and screening, reports, job descriptions, interview questions, feedback and analytics. BGV, appraisal, peer feedback, decision and offer data only goes to Gemini. Turn on Zero Data Retention in the Groq console first. Set `AI_PROVIDER_ORDER=gemini` to switch Groq off)*
   - `GEMINI_MODEL`, `GEMINI_FAST_MODELS`, `GEMINI_HEAVY_MODELS`, `GROQ_MODEL`, `GROQ_TPM_LIMIT` *(optional; defaults and usage in `backend/.env.example`)*
   - `AI_DAILY_CALLS_PER_COMPANY` *(optional, default `1000`; the most AI answers one company gets in a day, so one company can't use up the quota everyone shares. `0` turns the limit off. The count starts again at midnight UTC / 05:30 IST. Matching candidates to a company's jobs is counted separately, with the same limit. Over the limit, AI features use their fallbacks or say AI is unavailable, and the log names the company once a day)*
   - `RESUME_SCORING_NIGHTLY_CAP` *(optional, default `100`; most resumes one scoring run picks up. The daily run starts at 06:30 UTC / 12:00 IST, shortly before Gemini's free quota resets, so daytime requests keep theirs)*
   - `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`, `S3_OFFERS_BUCKET` *(the key needs to read, write, delete and list objects in both buckets. Deleting an account removes the person's files; without delete and list access those jobs keep failing for about two weeks and then stop, and the files stay)*
   - Vendor webhook secrets (unique strong secrets; required if corresponding vendor API key is configured):
     - `DIGIO_WEBHOOK_SECRET` *(when `DIGIO_CLIENT_ID` / `DIGIO_CLIENT_SECRET` are set)*
     - `AUTHBRIDGE_WEBHOOK_SECRET` *(when `AUTHBRIDGE_API_KEY` is set)*
     - `MSG91_WEBHOOK_SECRET` *(when `MSG91_AUTH_KEY` is set)*
   - Keep `ENABLE_SWAGGER=false` in production.

---

## Step 4: Frontend (Vercel)

1. Create a Vercel project with **Root Directory** set to `frontend`.
2. Add **Environment Variables**:
   - `AUTH0_SECRET` *(32+ byte random hex string, e.g. `openssl rand -hex 32`)*
   - `AUTH0_DOMAIN` *(same Auth0 domain)*
   - `AUTH0_CLIENT_ID` and `AUTH0_CLIENT_SECRET` *(Auth0 Regular Web / SPA app credentials)*
   - `AUTH0_AUDIENCE` *(same Auth0 API identifier)*
   - `APP_BASE_URL` *(production frontend URL, e.g. `https://app.questedge.in`)*
   - `NEXT_PUBLIC_API_URL` *(Render backend URL, e.g. `https://questedge-api.onrender.com`)*
   - `PROXY_SHARED_SECRET` *(optional; the same value as on Render, see Step 3. Keep it a server-side variable, never `NEXT_PUBLIC_`)*
   - `NEXT_PUBLIC_POSTHOG_KEY` *(optional PostHog project key)* and `NEXT_PUBLIC_POSTHOG_HOST=/ingest`

---

## Step 5: Auth0 Callback & Origin URLs (v4 SDK)

This frontend uses `@auth0/nextjs-auth0` v4 with custom `/auth/*` routes configured in `frontend/src/lib/auth0.ts`.

In the Auth0 Dashboard for your application:
- **Allowed Callback URLs**: `https://<your-vercel-domain>/auth/callback`
- **Allowed Logout URLs**: `https://<your-vercel-domain>`
- **Allowed Web Origins**: `https://<your-vercel-domain>`

Candidates and talent scouts see referral requests, offers and background checks in the portal only once their email is verified in Auth0. The API asks Auth0's `/userinfo` for this. To save those calls, let the post-login Action also add it to the access token: `api.accessToken.setCustomClaim('https://api.questedge.com/email_verified', event.user.email_verified === true)`.

---

## Post-Launch Optional Integrations

The items below are intentionally gated / safe to enable after launch without code changes:
- **Coding IDE Assessments:** Configure `JUDGE0_API_URL`, `JUDGE0_API_KEY`, and `JUDGE0_API_HOST` on Render. The UI automatically unlocks `CODING` challenge creation and execution once `GET /api/v2/assessment-take/coding-status` reports `enabled: true`.
- **BGV Consent SMS / WhatsApp OTP (MSG91):** BGV DPDP consent OTPs send via Email (`RESEND_API_KEY`) by default. Add `MSG91_AUTH_KEY`, `MSG91_SMS_SENDER_ID`, and `MSG91_WEBHOOK_SECRET` when ready to enable SMS/WhatsApp channels.
- **Native Vendor BGV / e-Sign Adapters:** Configure `AUTHBRIDGE_*`, `ONGRID_*`, `IDFY_*`, `DIGIO_*`, or `LEGALITY_*` keys when onboarding commercial accounts; in production without credentials, endpoints fail closed cleanly instead of silently simulating verifications.
