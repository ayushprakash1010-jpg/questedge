# Incident Response Runbook

> SOC 2 Type 1 control IR-1 / IR-4. Owners must update this runbook after every incident.

Names in `<angle brackets>` are placeholders. Keep the real contacts and every password outside this repository.

## What runs where

| Part | Service | Its log | Status page |
|---|---|---|---|
| Website and Support Admin | Vercel, one project each | Project > Logs | <https://www.vercel-status.com> |
| API and background jobs | Render, one Web Service | Service > Logs | <https://status.render.com> |
| Database and job queues (pg-boss) | Supabase Postgres | Project > Logs | <https://status.supabase.com> |
| Sign-in | Auth0 | Monitoring > Logs | <https://status.auth0.com> |
| Email | Resend, with Brevo as the standby | Each service's own log | <https://resend-status.com>, <https://status.brevo.com> |
| AI | Google Gemini, with Groq as the backup | The API's log | <https://groqstatus.com> |
| Files | S3-compatible storage, such as Cloudflare R2 | The API's log | <https://www.cloudflarestatus.com> |
| Error reports | Sentry, free Developer plan, EU region | Issues | <https://status.sentry.io> |

## Severity

| Level | Means | Start within | Tell |
|---|---|---|---|
| **SEV-1** | The site or API is down, data is lost, or someone has access they should not have | 15 minutes | `<owner email>` at once. For a security problem also `<legal contact>` |
| **SEV-2** | One company, or one important feature such as applying or offers, does not work | 1 hour | `<owner email>` |
| **SEV-3** | A small bug, or an internal tool is broken | 1 working day | A ticket |

One person leads: they decide what to do and keep the timeline. If someone else can help, they answer customers.

## How we find out

- **Sentry email: new error.** See the next section.
- **Sentry email: the site is down.** The uptime monitor calls `GET /api/v1/health/ready` on the API. It answers `200` when the API and its database work, and `503` when the database does not.
- **Render and Vercel** email about failed deploys.
- **Customers** write through the support tickets or the contact form.
- **Support Admin** shows System Health, AI Operations (AI errors and cost), Security and Audit Logs.

### What Sentry does and does not see

| | API (`SENTRY_DSN` on Render) | Website (`NEXT_PUBLIC_SENTRY_DSN` on Vercel) |
|---|---|---|
| Reported | Answers with a 5xx, crashes, background jobs that failed on their last try | Error pages and errors nothing handled |
| Not reported | 4xx answers, tries that will be repeated, jobs stopped for taking too long | 4xx answers, lost connections, cancelled requests, browser extensions |
| Limit | The same error once every 10 minutes, 100 a day | The same error once, 5 in all, per page load |

- So the count in Sentry is **not** how often something happened. Look in Render's log for that.
- Personal data, private links, request bodies and cookies are removed before a report is sent. A person's name inside an error message cannot be recognised, so never put names into error messages.
- Errors on Vercel's side only reach Sentry when they break a page. Support Admin does not report to Sentry.

### Limits of the free plan

- 5,000 errors a month for the API and the website together. After that Sentry drops new errors until the next month. Check **Stats & Usage** during a long incident.
- 1 uptime monitor, used for `/api/v1/health/ready`.
- 1 cron monitor, not used.
- Alerts by email, one user.

To stop all reports at once, remove the DSN on Render, or on Vercel and then redeploy.

## When a Sentry alert arrives

1. **Open the issue.** Note the time, the `release` (the git commit), and the tag:

   | Tag | Where to look next |
   |---|---|
   | `requestId` | Search for it in Render's log. The line shows the address, the answer and how long it took. |
   | `queue` | A background job. Search for the queue's name in Render's log. |
   | `digest` | The error happened on Vercel. Search for the digest in the website's log there. |

2. **Check the API:** `GET https://<api address>/api/v1/health/ready`. If it answers `503` or nothing, treat it as SEV-1 and look at the status pages of Supabase and Render.
3. **Set the severity.** One person or everyone? One company or all? Could data be lost or seen by the wrong person? If so, go to "Someone may have seen data".
4. **Did it start with a deploy?** Compare `release` with the last one. If so, roll back first and look for the cause afterwards:
   - **API:** Render > the service > Events > Rollback on the last good deploy.
   - **Website:** Vercel > Deployments > the last good one > Promote to Production.
   - Database migrations are **not** undone. Check that the older version works with the new tables.
5. **Check again:** `/api/v1/health/ready`, sign in, and open a public job page while signed out.
6. **Close the issue in Sentry** once the fix is live. It opens again if the error returns.

For a SEV-1 or SEV-2, write down each step with its time, and update customers at least every hour.

## Common problems

| What you see | First step |
|---|---|
| `/health/ready` answers `503` | Check Supabase: is the project paused, or out of connections or disk? `DATABASE_URL` must use the session pooler, port `5432`. |
| The API does not start | Read the start of Render's log. `EnvValidation` lists missing settings, and a failed migration stops the start. |
| Background jobs stand still | Look for `pg-boss error` in Render's log. `GET /api/v1/admin/jobs/queues` lists the queues (support admins only). Restarting the service is safe, because jobs are kept in the database. |
| Nobody can sign in | Check Auth0's status and log. A change to the Post-Login Action or the callback addresses is the usual cause. |
| Emails do not arrive | Look in Resend's log, then Brevo's. The API switches to Brevo by itself. Check both daily limits and the sender's domain. |
| AI features fail or are slow | Gemini switches to Groq by itself where that is allowed, and many features have a rule-based answer. `AI_PROVIDER_ORDER=gemini` turns Groq off. |
| Resumes or offers do not open | Check the storage service and its keys (`S3_…` on Render). |

## Someone may have seen data they should not

1. **Stop it.** Deactivate the account in Support Admin > Users, which also blocks it in Auth0. If a key leaked, replace it at the service and then on Render or Vercel.
2. **Save the evidence before it expires.** Download the logs from Render, Vercel, Auth0 and Supabase, and export the Audit Logs from Support Admin. Do not change or delete data.
3. **Check the security log.** A company admin calls `GET /api/v2/security/verify-chain`. `"ok": false` means that company's entries were changed.
4. **Tell `<legal contact>` and `<data protection contact>` within the hour.** They decide who has to be told. In India the deadlines are short:
   - CERT-In: within **6 hours** of noticing a cyber incident.
   - DPDP Rules 2025: the people affected and the Data Protection Board without delay, and the details to the Board within **72 hours**. These rules are expected to apply from May 2027.

   Confirm both with a lawyer. Customer contracts can ask for more.
5. **Write down** what was seen, whose it was, and since when.

## Afterwards

- **Within a day:** five lines on what happened, who noticed, and what fixed it.
- **Within a week:** the cause, without blame, and a short list of what will prevent it. Each item has an owner and a date.
- **Within a month:** those items are done. Update this runbook.

## Contacts

| Who | Contact |
|---|---|
| Owner, and account holder of every service above | `<owner email>`, `<owner phone>` |
| Second person with access | `<backup email>` |
| Legal | `<legal contact>` |
| Data protection | `<data protection contact>` |
| Support of Render, Vercel, Supabase, Auth0, Resend, Brevo, Sentry and the storage service | From each dashboard, signed in as the owner |
