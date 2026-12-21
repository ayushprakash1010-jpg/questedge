import { Metadata } from "next";

export const metadata: Metadata = {
  title: "GDPR Compliance",
};

export default function GDPRPage() {
  return (
    <section className="qe-public bg-[var(--qe-bg-canvas)] dark:bg-slate-900">
      <div className="border-b border-[var(--qe-border-subtle)] bg-[var(--qe-bg-surface)] py-12 sm:py-16 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <span className="inline-flex items-center rounded-full border border-[var(--qe-border-brand-subtle)] bg-[var(--qe-brand-primary-subtle)] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--qe-brand-ink)]">
            Legal
          </span>
          <h1
            className="mt-4 text-3xl font-extrabold tracking-[-0.03em] text-[var(--qe-text-primary)] dark:text-slate-100 sm:text-4xl"
            style={{ fontFamily: "var(--font-display)" }}
          >
            GDPR Compliance
          </h1>
          <p className="mt-3 text-sm text-[var(--qe-text-muted)] dark:text-slate-400">
            Last updated: March 26, 2026
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <div className="space-y-8 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              1. Our Commitment
            </h2>
            <p className="mt-3">
              QuestEdge is committed to complying with the General Data
              Protection Regulation (GDPR) for all users in the European
              Economic Area (EEA), United Kingdom, and Switzerland. This page
              explains how we handle personal data under GDPR requirements.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              2. Data Controller & Processor
            </h2>
            <p className="mt-3">
              When you use QuestEdge, your organization acts as the{" "}
              <strong>Data Controller</strong> for candidate and hiring data.
              QuestEdge acts as the <strong>Data Processor</strong>,
              processing data on your behalf according to your instructions and
              our Data Processing Agreement (DPA).
            </p>
            <p className="mt-3">
              For account and usage data, QuestEdge acts as the Data
              Controller.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              3. Legal Basis for Processing
            </h2>
            <p className="mt-3">
              We process personal data under the following legal bases:
            </p>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>
                <strong>Contract performance</strong> — processing necessary to
                provide the QuestEdge service as agreed in our Terms of
                Service
              </li>
              <li>
                <strong>Legitimate interest</strong> — improving and securing
                the platform, preventing fraud, and providing customer support
              </li>
              <li>
                <strong>Consent</strong> — for optional analytics cookies and
                marketing communications, where applicable
              </li>
              <li>
                <strong>Legal obligation</strong> — where we are required to
                retain or disclose data by law
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              4. Your Rights Under GDPR
            </h2>
            <p className="mt-3">
              As a data subject, you have the following rights:
            </p>

            <div className="mt-4 space-y-4">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4">
                <h3 className="font-semibold text-slate-800 dark:text-slate-200">
                  Right to Access
                </h3>
                <p className="mt-1">
                  You can request a copy of the personal data we hold about you.
                  We will respond within 30 days.
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4">
                <h3 className="font-semibold text-slate-800 dark:text-slate-200">
                  Right to Rectification
                </h3>
                <p className="mt-1">
                  You can request that we correct inaccurate personal data. You
                  can also update your profile information directly in the
                  platform.
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4">
                <h3 className="font-semibold text-slate-800 dark:text-slate-200">
                  Right to Erasure
                </h3>
                <p className="mt-1">
                  Candidates can trigger instant self-service cryptographic
                  anonymization directly from their profile settings. For
                  manual deletion requests, we will comply unless we have a
                  legal obligation to retain data, with completion within 30
                  days.
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4">
                <h3 className="font-semibold text-slate-800 dark:text-slate-200">
                  Right to Data Portability
                </h3>
                <p className="mt-1">
                  Candidates can export a complete machine-readable JSON archive
                  of their profile, applications, referrals, and consents
                  directly from their profile settings, or request an export in
                  JSON or CSV format.
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4">
                <h3 className="font-semibold text-slate-800 dark:text-slate-200">
                  Right to Object
                </h3>
                <p className="mt-1">
                  You can object to processing based on legitimate interest. We
                  will cease processing unless we have compelling legitimate
                  grounds.
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4">
                <h3 className="font-semibold text-slate-800 dark:text-slate-200">
                  Right to Restrict Processing
                </h3>
                <p className="mt-1">
                  You can request that we restrict processing of your data while
                  a complaint or dispute is being resolved.
                </p>
              </div>
            </div>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              5. AI Processing & Automated Decisions
            </h2>
            <p className="mt-3">
              QuestEdge uses AI to generate suggestions such as candidate
              scores and feedback summaries. These are{" "}
              <strong>recommendations only</strong> — no hiring decisions are
              made automatically by the platform. Human oversight is required for
              all hiring decisions.
            </p>
            <p className="mt-3">
              Under GDPR Article 22, you have the right not to be subject to
              decisions based solely on automated processing. QuestEdge is
              designed so that all AI outputs require human review before action
              is taken.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              6. Data Transfers
            </h2>
            <p className="mt-3">
              If your data is transferred outside the EEA, we ensure appropriate
              safeguards are in place, including Standard Contractual Clauses
              (SCCs) approved by the European Commission. Our AI processing
              providers maintain their own GDPR compliance
              measures.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              7. Data Protection Officer
            </h2>
            <p className="mt-3">
              For GDPR-related inquiries, you can contact our data protection
              team at{" "}
              <a
                href="mailto:dpo@questedge.com"
                className="text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                dpo@questedge.com
              </a>
              .
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              8. Data Processing Agreement
            </h2>
            <p className="mt-3">
              Enterprise customers can request a Data Processing Agreement (DPA)
              that details our obligations as a data processor. Contact{" "}
              <a
                href="mailto:legal@questedge.com"
                className="text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                legal@questedge.com
              </a>{" "}
              to request a DPA.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              9. Data Breach Notification
            </h2>
            <p className="mt-3">
              In the event of a personal data breach that poses a risk to your
              rights and freedoms, we will notify the relevant supervisory
              authority within 72 hours and affected individuals without undue
              delay, as required by GDPR Article 33 and 34.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              10. Supervisory Authority
            </h2>
            <p className="mt-3">
              If you believe your data protection rights have been violated, you
              have the right to lodge a complaint with your local data protection
              supervisory authority.
            </p>
          </section>
        </div>
      </div>
    </section>
  );
}
