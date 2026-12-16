import { CalendarGlyph, CheckGlyph, ControllerGlyph, StarGlyph } from "./glyphs";
import { HeroSymbol } from "./hero-symbol";
import { formatMad } from "@/lib/format";
import { budgetFigures, type BuildView } from "@/lib/api/views";
import type { StepMeta } from "@/lib/steps";

/**
 * Step 3's hero: what was decided (build, usage, budget) and the total, with
 * the two compact budget indicators below it. It is not the shared `Hero` —
 * the header already carries the step number and there is nothing left to ask.
 */
export function ConfigurationHero({
  meta,
  build,
  budget,
  useCaseLabel,
  generatedAt,
}: {
  meta: StepMeta;
  build: BuildView | null;
  budget: number | null;
  useCaseLabel: string | null;
  generatedAt: string | null;
}) {
  const total = build?.total ?? null;
  const figures = budgetFigures(budget, total);
  const hasBudget = typeof budget === "number" && Number.isFinite(budget) && budget > 0;
  const clampedShare =
    figures.share === null ? 0 : Math.max(0, Math.min(figures.share, 100));

  return (
    <section
      data-testid="hero"
      className="on-dark relative isolate overflow-hidden bg-navy"
    >
      <HeroSymbol />

      <div className="container-imp relative pb-5 pt-5 lg:pb-24 lg:pt-7">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-coral px-2.5 py-1 text-[11px] font-semibold text-navy">
            <CheckGlyph className="size-3" />
            {build?.label ?? "Configuration"}
          </span>
          {build?.recommended ? (
            <span
              data-testid="recommended-badge"
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-teal px-2 py-1 text-[11px] font-semibold text-ink-inverse"
            >
              <StarGlyph className="size-3 text-aqua" />
              Recommandée
            </span>
          ) : null}
          {useCaseLabel ? (
            <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-teal px-2 py-1 text-[11px] font-semibold text-ink-inverse">
              <ControllerGlyph className="size-3.5 shrink-0 text-aqua" />
              <span className="truncate">{useCaseLabel}</span>
            </span>
          ) : null}
          {budget !== null ? (
            <span
              data-testid="hero-budget"
              className="inline-flex shrink-0 items-center rounded-full bg-teal px-2 py-1 text-[11px] font-semibold text-ink-inverse"
            >
              Budget {formatMad(budget)} MAD
            </span>
          ) : null}
        </div>

        <h1 className="mt-3 text-[clamp(27px,7.7vw,40px)] font-bold leading-[1.12] tracking-[-0.02em] text-ink-inverse lg:mt-4">
          {meta.question}
        </h1>

        <p className="mt-2 flex items-baseline gap-2 lg:mt-3">
          <span
            data-testid="configuration-total"
            className="text-[46px] font-bold leading-none tracking-[-0.02em] tabular-nums text-ink-inverse lg:text-[56px]"
          >
            {total === null ? "Prix indisponible" : formatMad(total)}
          </span>
          {total !== null ? (
            <span className="text-[15px] font-semibold text-ink-inverse-muted lg:text-[17px]">
              MAD
            </span>
          ) : null}
        </p>

        {hasBudget ? (
          <>
            <div className="mt-4 grid max-w-[520px] grid-cols-2 gap-2.5">
              <div className="rounded-[12px] bg-teal-deep/80 px-3 py-2.5">
                <p className="text-[10.5px] font-medium leading-tight text-ink-inverse-muted">
                  Budget utilisé
                </p>
                <p
                  data-testid="budget-share"
                  className="mt-1 text-[19px] font-bold leading-none tabular-nums text-ink-inverse"
                >
                  {figures.share === null ? "—" : `${figures.share} %`}
                </p>
                <p className="mt-1.5 text-[10px] leading-tight text-ink-inverse-muted">
                  Budget composants {formatMad(budget ?? 0)} MAD
                </p>
              </div>

              <div className="rounded-[12px] bg-teal-deep/80 px-3 py-2.5">
                <p className="text-[10.5px] font-medium leading-tight text-ink-inverse-muted">
                  Reste disponible
                </p>
                <p
                  data-testid="budget-remaining"
                  className={[
                    "mt-1 text-[19px] font-bold leading-none tabular-nums",
                    figures.remaining !== null && figures.remaining < 0
                      ? "text-coral"
                      : "text-ink-inverse",
                  ].join(" ")}
                >
                  {figures.remaining === null ? (
                    "—"
                  ) : (
                    <>
                      {formatMad(figures.remaining)}{" "}
                      <span className="text-[11px] font-semibold">MAD</span>
                    </>
                  )}
                </p>
                <p className="mt-1.5 text-[10px] leading-tight text-ink-inverse-muted">
                  {figures.remaining === null
                    ? "Total indisponible"
                    : figures.remaining < 0
                      ? "Budget dépassé"
                      : "Sur le budget composants"}
                </p>
              </div>
            </div>

            {figures.share !== null ? (
              <div
                role="progressbar"
                aria-label="Budget utilisé"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={clampedShare}
                aria-valuetext={`${figures.share} % du budget`}
                className="mt-2.5 h-1.5 max-w-[520px] overflow-hidden rounded-full bg-ink-inverse/15"
              >
                <div
                  data-testid="budget-bar"
                  className={[
                    "h-1.5 rounded-full",
                    figures.remaining !== null && figures.remaining < 0
                      ? "bg-coral"
                      : "bg-aqua",
                  ].join(" ")}
                  style={{ width: `${clampedShare}%` }}
                />
              </div>
            ) : null}
          </>
        ) : (
          <p
            data-testid="budget-missing"
            className="mt-4 inline-flex rounded-[10px] bg-teal-deep/80 px-3 py-2 text-[11px] text-ink-inverse-muted"
          >
            Budget non communiqué
          </p>
        )}

        {generatedAt ? (
          <p className="mt-3 inline-flex items-center gap-1.5 text-[10.5px] text-ink-inverse-muted">
            <CalendarGlyph className="size-3" />
            Calculée le {generatedAt}
          </p>
        ) : null}
      </div>
    </section>
  );
}
