import type { Metadata } from "next";
import localFont from "next/font/local";

import "./globals.css";

// The committed file is the exact `latin` subset Plus Jakarta Sans variable font
// Google Fonts served for all five weights (OFL 1.1, see ./fonts/OFL.txt).
const jakarta = localFont({
  src: [
    { path: "./fonts/plus-jakarta-sans-latin.woff2", weight: "400", style: "normal" },
    { path: "./fonts/plus-jakarta-sans-latin.woff2", weight: "500", style: "normal" },
    { path: "./fonts/plus-jakarta-sans-latin.woff2", weight: "600", style: "normal" },
    { path: "./fonts/plus-jakarta-sans-latin.woff2", weight: "700", style: "normal" },
    { path: "./fonts/plus-jakarta-sans-latin.woff2", weight: "800", style: "normal" },
  ],
  display: "swap",
  variable: "--font-jakarta",
  declarations: [
    { prop: "font-family", value: "'Plus Jakarta Sans'" },
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

export const metadata: Metadata = {
  title: "Morocco-PC",
  // TEMPORARY: noindex,nofollow until the owner decides the indexing policy
  // and domain questions in apps/web/docs/SEO_GEO.md section 6 (owner
  // decisions). Remove this `robots` block alone when those are decided.
  robots: {
    index: false,
    follow: false,
  },
};

/**
 * The document root owns language and direction. `fr` is the only locale in
 * this phase; `dir` is declared explicitly so a future `ar` locale does not
 * have to restructure the shell.
 */
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr" dir="ltr" className={jakarta.variable}>
      <body>{children}</body>
    </html>
  );
}
