import Link from "next/link";

import { ArrowGlyph } from "./glyphs";
import { formatMad } from "@/lib/format";

/**
 * The sticky action bar: the way back, what is currently chosen, and the
 * advance action.
 *
 * Fixed rather than sticky so it spans the viewport the way the design draws it;
 * `main` carries `.has-action-bar`, which reserves the bar's height plus the
 * iOS safe-area inset, so the bar can never cover the last control.
 *
 * The price is never the part that truncates: it lives in its own
 * non-shrinking, non-breaking span, separate from the shrinking name. Below
 * 1024 the name and the price split across the two text lines when the caller
 * also gives a `valueWide` — see the measurement on that line.
 *
 * `valueWide` is the same name at its full length. Step 2 has a short tab label
 * and a longer build title: below 1024 the bar prints `value` on the small line,
 * at 1024 and up `valueWide` on the price line.
 *
 * The advance action is a real link to a page that exists — no dead control.
 * `nextLabel` is the longer desktop wording; below 1024 the button says
 * "Continuer", as the mobile designs do.
 */
export function ActionBar({
  back,
  label,
  value,
  valueWide,
  priceFrom,
  amount,
  nextHref,
  nextLabel,
}: {
  back?: { href: string; label: string };
  label: string;
  value: string;
  valueWide?: string;
  priceFrom?: number;
  amount?: number;
  nextHref: string;
  nextLabel?: string;
}) {
  return (
    <div
      data-testid="action-bar"
      className="on-dark fixed inset-x-0 bottom-0 z-20 border-t border-ink-inverse/10 bg-navy pb-[env(safe-area-inset-bottom)]"
    >
      <div className="container-imp flex items-center gap-3 py-3 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center">
        {back ? (
          <Link
            href={back.href}
            aria-label={`Retour : ${back.label}`}
            className="flex size-11 shrink-0 items-center justify-center gap-2 rounded-[10px] border border-ink-inverse/20 text-ink-inverse lg:size-auto lg:justify-self-start lg:px-4 lg:py-2.5 lg:text-[14px] lg:font-semibold"
          >
            <ArrowGlyph className="size-4 rotate-180" />
            <span className="hidden lg:inline">{back.label}</span>
          </Link>
        ) : null}

        <div
          data-testid="action-bar-summary"
          className="min-w-0 flex-1 lg:flex-none lg:justify-self-center lg:text-center"
        >
          <p className="text-[10.5px] text-ink-inverse-muted">
            {label}
            {valueWide ? (
              // Below 1024 the name joins this line. Measured at 360: the widest
              // pair, "Graphismes · 9 640 MAD", needs 147px in a 129px column, so
              // one line cannot hold both without truncating the name; the small
              // line holds "Votre choix · Graphismes" in 123px and the price keeps
              // the 12.5px line to itself. The bar stays 73px either way, because
              // its height is the 48px button plus padding, not the text.
              <span className="lg:hidden"> · {value}</span>
            ) : null}
          </p>
          <p className="mt-0.5 flex items-baseline gap-1.5 text-[12.5px] lg:justify-center lg:text-[14px]">
            <span
              className={[
                "min-w-0 truncate font-semibold text-ink-inverse",
                // Step 2 names the build twice, short below 1024 and in full at
                // 1024; step 1 has one name and shows it on this line at any width.
                valueWide ? "hidden lg:inline" : undefined,
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {valueWide ?? value}
            </span>
            {priceFrom !== undefined ? (
              <>
                <span aria-hidden="true" className="text-ink-inverse-muted">
                  ·
                </span>
                <span
                  data-testid="action-bar-price"
                  className="shrink-0 whitespace-nowrap text-ink-inverse-muted"
                >
                  Dès{" "}
                  <span className="font-semibold text-ink-inverse">
                    {formatMad(priceFrom)} MAD
                  </span>
                </span>
              </>
            ) : null}
            {amount !== undefined ? (
              <>
                <span
                  aria-hidden="true"
                  className={[
                    "text-ink-inverse-muted",
                    valueWide ? "hidden lg:inline" : undefined,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  ·
                </span>
                <span
                  data-testid="action-bar-amount"
                  className="shrink-0 whitespace-nowrap text-ink-inverse-muted"
                >
                  <span className="font-semibold tabular-nums text-ink-inverse">
                    {formatMad(amount)} MAD
                  </span>
                </span>
              </>
            ) : null}
          </p>
        </div>

        <Link
          href={nextHref}
          className="inline-flex h-12 shrink-0 items-center gap-2 rounded-[12px] bg-aqua px-4 text-[14px] font-semibold text-navy lg:justify-self-end lg:px-6 lg:text-[15px]"
        >
          <span className={nextLabel ? "lg:hidden" : undefined}>Continuer</span>
          {nextLabel ? <span className="hidden lg:inline">{nextLabel}</span> : null}
          <ArrowGlyph className="size-4" />
        </Link>
      </div>
    </div>
  );
}
