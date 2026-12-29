# QuestEdge

A hiring marketplace built on referrals, for companies, recruiters and candidates. Nothing moves until the candidate says yes.

**[See it at questedge.in](https://www.questedge.in)**

<picture>
  <source media="(max-width: 640px) and (prefers-color-scheme:dark)" srcset="docs/images/questedge-narrow-dark.svg">
  <source media="(max-width: 640px)" srcset="docs/images/questedge-narrow-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/questedge-dark.svg">
  <img src="docs/images/questedge-light.svg" width="100%" alt="A plan of five rooms in a row: asked first, under review, shortlisted, interview, hired. The door out of the first room is shut until the candidate agrees to be referred. One candidate says yes and walks through to hired. The next says no, and the door never opens.">
</picture>

- **The candidate decides first.** A referral starts as a question to the candidate. Until they accept, a company cannot move it forward, and [the server enforces that](work-nucleus/backend/src/modules/mandates/mandates.service.ts), not just the screen.
- **AI advises, people decide.** It can score a match or sum up a background check, but a person makes every hiring decision.
- **It covers the rest of the hire too.** Interviews, offers with e-signature, background checks and joining, and appraisals after that.

---

## 🏗️ Repository Architecture

The monorepo contains the following core services:

```
work-nucleus-ai/
├── .github/workflows/          # Continuous Integration pipeline (type-check, build, test)
├── work-nucleus/
│   ├── backend/                # NestJS 10 REST API (PostgreSQL + Prisma, Auth0, pg-boss)
│   ├── frontend/               # Next.js 14 Web Application (App Router, TailwindCSS, Lucide)
│   ├── support-admin/          # Platform Support Portal (Next.js 14, system administration)
│   ├── ai-service/             # Python FastAPI service for advanced AI screening & JD tasks
│   └── DEPLOYMENT.md           # Production deployment & environment variable runbook
```

---

## 🚀 Quick Start (Local Development)

### Prerequisites
- Node.js `>= 20.x`
- PostgreSQL `>= 15.x` (background jobs run on it too, through pg-boss)

### 1. Backend Setup
```bash
cd work-nucleus/backend
npm install
npx prisma generate
npm run start:dev
```
The API starts on `http://localhost:3000`. Swagger docs available at `http://localhost:3000/api/docs`.

### 2. Frontend Setup
```bash
cd work-nucleus/frontend
npm install
npm run dev
```
The application opens at `http://localhost:3001`.

### 3. Support Admin Setup
```bash
cd work-nucleus/support-admin
npm install
npm run dev
```
The administration portal opens at `http://localhost:3002`.

---

## 🔒 Security & Architecture Highlights

> **Never commit credentials or secrets to this repository.** Set them through environment variables or a secret manager. See [`work-nucleus/DEPLOYMENT.md`](work-nucleus/DEPLOYMENT.md).

- **Multi-Tenant Isolation:** All candidate pipelines, decisions, feedback, offers, and JDs are scoped by tenant organization ID (`orgId`).
- **Fail-Fast Environment Validation:** In production (`NODE_ENV=production`), the backend verifies required secrets and blocks insecure placeholder defaults at boot time.
- **Request Tracing & Redaction:** Every HTTP transaction is tracked with correlation IDs (`x-request-id`), and sensitive query parameters/tokens are redacted from stdout logs.
- **Security Headers:** Enforces `nosniff`, `DENY` framing, referrer policies, and HSTS.
- **File Upload Protection:** Direct resume uploads inspect magic bytes (PDF, DOC, DOCX) and sanitize object storage keys against path traversal.