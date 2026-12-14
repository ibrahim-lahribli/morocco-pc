import Link from "next/link";

import { ArrowGlyph } from "./glyphs";
import { formatMad } from "@/lib/format";

/**
 * The sticky action bar: the way back, what is currently chosen, and the
 * advance action. The price is never the part that truncates: it lives in its
 * own non-shrinking, non-breaking span, separate from the name.
 *
 * `nextDisabled` is the state where no build exists yet: the button renders as
 * a disabled control instead of a link to a step that has nothing to show.
 */
export function ActionBar({
  back,
  label,
  value,
  valueWide,
  amount,
  nextHref,
  nextLabel,
  nextDisabled,
}: {
  back?: { href: string; label: string };
  label: string;
  value: string;
  valueWide?: string;
  amount?: number;
  nextHref: string;
  nextLabel?: string;
  nextDisabled?: boolean;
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
              <span className="lg:hidden"> · {value}</span>
            ) : null}
          </p>
          <p className="mt-0.5 flex items-baseline gap-1.5 text-[12.5px] lg:justify-center lg:text-[14px]">
            <span
              className={[
                "min-w-0 truncate font-semibold text-ink-inverse",
                valueWide ? "hidden lg:inline" : undefined,
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {valueWide ?? value}
            </span>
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

        {nextDisabled ? (
          <span
            aria-disabled="true"
            className="inline-flex h-12 shrink-0 cursor-not-allowed items-center gap-2 rounded-[12px] bg-aqua/40 px-4 text-[14px] font-semibold text-navy/60 lg:justify-self-end lg:px-6 lg:text-[15px]"
          >
            Continuer
            <ArrowGlyph className="size-4" />
          </span>
        ) : (
          <Link
            href={nextHref}
            className="inline-flex h-12 shrink-0 items-center gap-2 rounded-[12px] bg-aqua px-4 text-[14px] font-semibold text-navy lg:justify-self-end lg:px-6 lg:text-[15px]"
          >
            <span className={nextLabel ? "lg:hidden" : undefined}>
              Continuer
            </span>
            {nextLabel ? <span className="hidden lg:inline">{nextLabel}</span> : null}
            <ArrowGlyph className="size-4" />
          </Link>
        )}
      </div>
    </div>
  );
}
