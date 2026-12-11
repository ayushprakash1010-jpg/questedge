import { Metadata } from "next";

export const metadata: Metadata = {
  title: "Cookie Policy | QuestEdge",
};

export default function CookiePolicyPage() {
  return (
    <section className="bg-white dark:bg-slate-900 py-20 sm:py-28">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-4xl">
          Cookie Policy
        </h1>
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
          Last updated: March 26, 2026
        </p>

        <div className="mt-10 space-y-8 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              1. What Are Cookies
            </h2>
            <p className="mt-3">
              Cookies are small text files stored on your device when you visit a
              website. They help the website remember your preferences and
              improve your browsing experience. QuestEdge uses cookies and
              similar technologies to operate and improve the platform.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              2. Types of Cookies We Use
            </h2>

            <h3 className="mt-4 font-semibold text-slate-800 dark:text-slate-200">
              Essential Cookies
            </h3>
            <p className="mt-2">
              These cookies are required for the platform to function. They
              handle authentication sessions (via Auth0), maintain your login
              state, and ensure security. You cannot opt out of essential
              cookies.
            </p>

            <div className="mt-4 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left">
                <thead className="bg-slate-50 dark:bg-slate-950">
                  <tr>
                    <th className="px-4 py-3 font-semibold text-slate-800 dark:text-slate-200">
                      Cookie
                    </th>
                    <th className="px-4 py-3 font-semibold text-slate-800 dark:text-slate-200">
                      Purpose
                    </th>
                    <th className="px-4 py-3 font-semibold text-slate-800 dark:text-slate-200">
                      Duration
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  <tr>
                    <td className="px-4 py-3">auth0.session</td>
                    <td className="px-4 py-3">
                      Maintains your authenticated session
                    </td>
                    <td className="px-4 py-3">Session</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3">csrf_token</td>
                    <td className="px-4 py-3">
                      Protects against cross-site request forgery
                    </td>
                    <td className="px-4 py-3">Session</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3">cookie_consent</td>
                    <td className="px-4 py-3">
                      Stores your cookie preference choice
                    </td>
                    <td className="px-4 py-3">1 year</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <h3 className="mt-6 font-semibold text-slate-800 dark:text-slate-200">
              Functional Cookies
            </h3>
            <p className="mt-2">
              These cookies remember your preferences such as sidebar state,
              theme settings, and recently viewed pages. They enhance your
              experience but are not strictly necessary.
            </p>

            <h3 className="mt-6 font-semibold text-slate-800 dark:text-slate-200">
              Analytics Cookies
            </h3>
            <p className="mt-2">
              We use analytics cookies to understand how users interact with the
              platform, which features are most used, and where users encounter
              issues. This data is aggregated and anonymized. It helps us
              prioritize improvements.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              3. Third-Party Cookies
            </h2>
            <p className="mt-3">
              Some cookies are placed by third-party services we use:
            </p>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>
                <strong>Auth0</strong> — authentication and session management
              </li>
            </ul>
            <p className="mt-3">
              We do not use advertising or tracking cookies. We do not sell
              cookie data to third parties.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              4. Managing Cookies
            </h2>
            <p className="mt-3">
              You can control cookies through your browser settings. Most
              browsers allow you to:
            </p>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>View which cookies are stored on your device</li>
              <li>Delete all or specific cookies</li>
              <li>Block cookies from specific or all websites</li>
              <li>Set preferences for first-party vs third-party cookies</li>
            </ul>
            <p className="mt-3">
              Please note that disabling essential cookies will prevent you from
              using the platform, as authentication requires cookies to
              function.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              5. Updates to This Policy
            </h2>
            <p className="mt-3">
              We may update this Cookie Policy to reflect changes in our
              practices or for legal reasons. The &quot;Last updated&quot; date
              at the top indicates when the policy was last revised.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              6. Contact Us
            </h2>
            <p className="mt-3">
              If you have questions about our use of cookies, contact us at{" "}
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
