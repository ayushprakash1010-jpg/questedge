"use client";

import "./globals.css";
import ErrorPage from "./error";

/** Shown when the root layout itself fails. It replaces the whole page, so it brings its own. */
export default function GlobalError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body>
        <ErrorPage {...props} />
      </body>
    </html>
  );
}
