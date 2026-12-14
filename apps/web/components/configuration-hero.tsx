import { CalendarGlyph, CheckGlyph, ControllerGlyph, TagGlyph } from "./glyphs";
import { Motif } from "./motif";
import { formatMad } from "@/lib/format";
import type { BuildView } from "@/lib/api/views";
import type { StepMeta } from "@/lib/steps";

/**
 * Step 3's hero: what was decided (build, usage, budget) and the total. It is
 * not the shared `Hero` — the header already carries the step number and there
 * is nothing left to ask.
 */
export function ConfigurationHero({
  meta,
  build,
  budget,
  useCaseLabel,
  generatedAt,
  disclaimer,
}: {
  meta: StepMeta;
  build: BuildView | null;
  budget: number | null;
  useCaseLabel: string | null;
  generatedAt: string | null;
  disclaimer: string;
}) {
  return (
    <section
      data-testid="hero"
      className="on-dark relative isolate overflow-hidden bg-navy"
    >
      <Motif className="pointer-events-none absolute top-1/2 -z-10 size-[340px] -translate-y-1/2 end-[-95px] lg:size-[560px] lg:end-[-100px]" />

      <div className="container-imp relative pb-4 pt-5 lg:pb-16 lg:pt-6">
        <div className="flex items-center gap-1.5">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-coral px-2.5 py-1 text-[11px] font-semibold text-navy">
            <CheckGlyph className="size-3" />
            {build?.label ?? "Configuration"}
          </span>
          {useCaseLabel ? (
            <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-teal px-2 py-1 text-[11px] font-semibold text-ink-inverse">
              <ControllerGlyph className="size-3.5 shrink-0 text-aqua" />
              <span className="truncate">{useCaseLabel}</span>
              {budget !== null ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span data-testid="hero-budget" className="truncate">
                    Budget {formatMad(budget)} MAD
                  </span>
                </>
              ) : null}
            </span>
          ) : null}
        </div>

        <h1 className="mt-3 text-[clamp(27px,7.7vw,40px)] font-bold leading-[1.12] tracking-[-0.02em] text-ink-inverse lg:mt-4">
          {meta.question}
        </h1>

        <div className="mt-2 lg:mt-3 lg:flex lg:items-end lg:justify-between lg:gap-6">
          <p className="flex items-baseline gap-2">
            <span
              data-testid="configuration-total"
              className="text-[46px] font-bold leading-none tracking-[-0.02em] tabular-nums text-ink-inverse lg:text-[56px]"
            >
              {build?.total === null || build?.total === undefined
                ? "Prix indisponible"
                : formatMad(build.total)}
            </span>
            {build?.total !== null && build?.total !== undefined ? (
              <span className="text-[15px] font-semibold text-ink-inverse-muted lg:text-[17px]">
                MAD
              </span>
            ) : null}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-ink-inverse-muted lg:mt-0 lg:justify-end lg:text-[12px]">
            {generatedAt ? (
              <span className="inline-flex items-center gap-1.5">
                <CalendarGlyph className="size-3.5" />
                Calculée le {generatedAt}
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1.5">
              <TagGlyph className="size-3.5" />
              {disclaimer}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
