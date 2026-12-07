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
 * The summary truncates on the name only. Step 1's price — the "Dès … MAD" the
 * bar exists to show — lives in its own non-shrinking, non-breaking span, so a
 * long usage name can never eat it.
 *
 * The advance action is a real link to a page that exists — no dead control.
 * `nextLabel` is the longer desktop wording; below 1024 the button says
 * "Continuer", as the mobile designs do.
 */
export function ActionBar({
  back,
  label,
  value,
  priceFrom,
  nextHref,
  nextLabel,
}: {
  back?: { href: string; label: string };
  label: string;
  value: string;
  priceFrom?: number;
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

        <div className="min-w-0 flex-1 lg:flex-none lg:justify-self-center lg:text-center">
          <p className="text-[10.5px] text-ink-inverse-muted">{label}</p>
          <p
            data-testid="action-bar-summary"
            className="mt-0.5 flex items-baseline gap-1.5 text-[12.5px] lg:justify-center lg:text-[14px]"
          >
            <span className="min-w-0 truncate font-semibold text-ink-inverse">
              {value}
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
