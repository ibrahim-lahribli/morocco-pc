import {
  CalendarGlyph,
  CheckGlyph,
  ControllerGlyph,
  TagGlyph,
} from "./glyphs";
import { Motif } from "./motif";
import { CONFIGURED_ON } from "@/lib/configuration";
import { formatMad } from "@/lib/format";
import {
  CHOICES,
  PROPOSAL_BUDGET,
  PROPOSAL_TOTAL,
} from "@/lib/proposal";
import type { StepMeta } from "@/lib/steps";
import { USAGES } from "@/lib/usages";

/**
 * Step 3's hero. It is not the shared `Hero`: the design opens this step with
 * what was decided (the proposal, the usage, the budget) and the total, and it
 * has no "Étape n sur 3" line or subtitle — the header already carries the
 * step, and there is nothing left to ask.
 *
 * The title still comes from the step's own metadata, so step 3 keeps exactly
 * one <h1> and it is the step's declared question.
 */
export function ConfigurationHero({ meta }: { meta: StepMeta }) {
  return (
    <section
      data-testid="hero"
      className="on-dark relative isolate overflow-hidden bg-navy"
    >
      <Motif className="pointer-events-none absolute top-1/2 -z-10 size-[340px] -translate-y-1/2 end-[-95px] lg:size-[560px] lg:end-[-100px]" />

      <div className="container-imp relative pb-4 pt-5 lg:pb-16 lg:pt-6">
        {/* Both pills sit on one line at 390, as the design draws them: the
            gaps and the chip's padding are what make the row fit. */}
        <div className="flex items-center gap-1.5">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-coral px-2.5 py-1 text-[11px] font-semibold text-navy">
            <CheckGlyph className="size-3" />
            {CHOICES.proposal.title}
          </span>
          <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-teal px-2 py-1 text-[11px] font-semibold text-ink-inverse">
            <ControllerGlyph className="size-3.5 shrink-0 text-aqua" />
            <span className="truncate">{USAGES.gaming.title}</span>
            <span aria-hidden="true">·</span>
            <span data-testid="hero-budget" className="truncate">
              Budget {formatMad(PROPOSAL_BUDGET)} MAD
            </span>
          </span>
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
              {formatMad(PROPOSAL_TOTAL)}
            </span>
            <span className="text-[15px] font-semibold text-ink-inverse-muted lg:text-[17px]">
              MAD
            </span>
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-ink-inverse-muted lg:mt-0 lg:justify-end lg:text-[12px]">
            <span className="inline-flex items-center gap-1.5">
              <CalendarGlyph className="size-3.5" />
              Calculée le {CONFIGURED_ON}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <TagGlyph className="size-3.5" />
              Prix indicatifs, hors livraison
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
