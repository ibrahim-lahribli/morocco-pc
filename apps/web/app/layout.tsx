import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";

import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
  variable: "--font-jakarta",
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
