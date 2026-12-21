import { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy",
};

export default function PrivacyPolicyPage() {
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
            Privacy Policy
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
              1. Introduction
            </h2>
            <p className="mt-3">
              QuestEdge (&quot;we&quot;, &quot;our&quot;, or &quot;us&quot;)
              is committed to protecting the privacy of our users. This Privacy
              Policy explains how we collect, use, disclose, and safeguard your
              information when you use our AI-powered hiring platform.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              2. Information We Collect
            </h2>
            <h3 className="mt-3 font-semibold text-slate-800 dark:text-slate-200">
              2.1 Account Information
            </h3>
            <p className="mt-2">
              When you create an account, we collect your name, email address,
              organization name, and role. Authentication is handled securely via
              Auth0.
            </p>

            <h3 className="mt-4 font-semibold text-slate-800 dark:text-slate-200">
              2.2 Hiring Data
            </h3>
            <p className="mt-2">
              We collect data you enter into the platform including hiring plans,
              job descriptions, candidate information, interview feedback,
              pipeline stages, and decisions. This data is essential to provide
              our core services.
            </p>

            <h3 className="mt-4 font-semibold text-slate-800 dark:text-slate-200">
              2.3 Usage Data
            </h3>
            <p className="mt-2">
              We automatically collect information about how you interact with
              the platform, including pages visited, features used, and
              timestamps. This helps us improve the product experience.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              3. How We Use Your Information
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>
                To provide and maintain the QuestEdge platform and its
                features
              </li>
              <li>
                To power AI features such as job description generation,
                feedback summarization, candidate scoring, and communication
                drafting
              </li>
              <li>
                To generate analytics and insights about your hiring process
              </li>
              <li>To send notifications and service-related communications</li>
              <li>To provide customer support and respond to inquiries</li>
              <li>
                To improve and optimize the platform based on usage patterns
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              4. AI Data Processing
            </h2>
            <p className="mt-3">
              QuestEdge uses proprietary and third-party AI models to power features such as mandate
              and JD drafting, candidate fit screening, resume ranking, and BGV
              summary generation. Your data is processed by AI solely to deliver
              the requested service output. Your data is never used to train AI
              models.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              5. Data Sharing
            </h2>
            <p className="mt-3">
              We do not sell your personal data. We may share information with:
            </p>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>
                <strong>Service providers</strong> who help us operate the
                platform (hosting, authentication, AI processing)
              </li>
              <li>
                <strong>Within your organization</strong> — team members with
                appropriate role-based access can view hiring data
              </li>
              <li>
                <strong>Legal authorities</strong> when required by law or to
                protect our rights
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              6. Data Security
            </h2>
            <p className="mt-3">
              We implement industry-standard security measures including
              encryption of data at rest and in transit, secure authentication
              via Auth0, role-based access control, and comprehensive audit
              logging. We regularly review our security practices to ensure your
              data remains protected.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              7. Data Retention
            </h2>
            <p className="mt-3">
              We retain your data for as long as your account is active or as
              needed to provide services. Candidates can trigger immediate
              self-service data export or cryptographic anonymization (Right to
              Erasure) directly from their profile settings, or contact us to
              request deletion. Upon account termination, we will delete or
              anonymize your data within 90 days, unless required by law to
              retain it.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              8. Your Rights
            </h2>
            <p className="mt-3">
              Depending on your jurisdiction, you may have the right to access,
              correct, delete, or export your personal data. You may also
              withdraw consent for data processing. To exercise these rights,
              contact us at{" "}
              <a
                href="mailto:privacy@questedge.com"
                className="text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                privacy@questedge.com
              </a>
              .
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              9. Changes to This Policy
            </h2>
            <p className="mt-3">
              We may update this Privacy Policy from time to time. We will
              notify you of material changes by posting the updated policy on
              this page and updating the &quot;Last updated&quot; date above.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              10. Contact Us
            </h2>
            <p className="mt-3">
              If you have questions about this Privacy Policy, please contact us
              at{" "}
              <a
                href="mailto:privacy@questedge.com"
                className="text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                privacy@questedge.com
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </section>
  );
}
