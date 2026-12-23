import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page introuvable — Morocco-PC",
};

/**
 * The single not-found surface. It answers an unknown route and a shared
 * configuration id the API does not know, and only those: an outage, a rate limit
 * or a server error renders the error boundary instead, never this page.
 *
 * Mobile first — one card that fills the narrow viewport, with a 44 px action
 * that is the only thing a visitor needs: a way back into the configurator.
 */
export default function NotFound() {
  return (
    <main
      id="main"
      className="container-imp flex min-h-[60svh] items-center py-10 lg:py-16"
    >
      <div
        data-testid="not-found"
        className="mx-auto w-full max-w-[480px] rounded-[16px] border border-surface-2 bg-card p-6 lg:p-8"
      >
        <h1 className="text-[20px] font-bold tracking-[-0.01em] text-ink lg:text-[24px]">
          Page introuvable
        </h1>
        <p className="mt-2 text-[13px] leading-[1.6] text-ink-muted">
          Ce lien ne correspond à aucune configuration enregistrée. Il a peut-être
          expiré, ou l&apos;adresse est incorrecte.
        </p>
        <Link
          href="/etape/1"
          data-testid="not-found-home"
          className="mt-6 flex h-11 w-full items-center justify-center rounded-[12px] bg-aqua px-4 text-[13px] font-semibold text-navy lg:w-auto lg:px-6"
        >
          Créer une configuration
        </Link>
      </div>
    </main>
  );
}
