"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { COPY } from "@/lib/constants";

/**
 * The failure surface for anything the app cannot render: an unreachable API, a
 * 429, a 503 or a thrown upstream body on a server-rendered route. The document
 * answers 500 because App Router decides the status from the segment, and a
 * failure state is never a not-found page.
 *
 * `error.message` is deliberately not shown: production replaces it with a digest
 * and the server text is French-free engineering prose. The digest is printed
 * because it is the only handle support has to the server log line.
 *
 * Recovery re-runs the server render as well as the reset: `reset()` alone
 * re-renders the client tree, which for a page that fetches on the server leaves
 * the same failed props in place.
 */
export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <main
      id="main"
      className="container-imp flex min-h-[60svh] items-center py-10 lg:py-16"
    >
      <div
        role="alert"
        data-testid="app-error"
        className="mx-auto w-full max-w-[480px] rounded-[16px] border border-surface-2 bg-card p-6 lg:p-8"
      >
        <h1 className="text-[20px] font-bold tracking-[-0.01em] text-ink lg:text-[24px]">
          {COPY.serviceUnavailable}
        </h1>
        <p className="mt-2 text-[13px] leading-[1.6] text-ink-muted">
          Le service n&apos;a pas pu répondre. Réessayez dans quelques instants, ou
          relancez une configuration depuis l&apos;étape 1.
        </p>

        {error.digest ? (
          <p
            data-testid="error-digest"
            className="mt-2 text-[11px] text-ink-muted"
          >
            Référence : {error.digest}
          </p>
        ) : null}

        <button
          type="button"
          data-testid="error-retry"
          disabled={pending}
          onClick={() =>
            startTransition(() => {
              router.refresh();
              reset();
            })
          }
          className="mt-6 flex h-11 w-full items-center justify-center rounded-[12px] bg-aqua px-4 text-[13px] font-semibold text-navy disabled:opacity-60 lg:w-auto lg:px-6"
        >
          {COPY.retry}
        </button>
        <Link
          href="/etape/1"
          data-testid="error-home"
          className="mt-2 flex h-11 w-full items-center justify-center rounded-[10px] border border-border bg-card px-4 text-[12.5px] font-semibold text-ink lg:w-auto lg:px-5"
        >
          Retour à l&apos;étape 1
        </Link>
      </div>
    </main>
  );
}
