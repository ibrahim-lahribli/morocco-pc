import { BudgetSlider } from "./budget-slider";
import { InfoGlyph } from "./glyphs";
import { NumberStepper } from "./number-stepper";
import { formatMad } from "@/lib/format";

/**
 * The step-2 budget card. The ladder is the API's `budget_stops`; the stepper
 * and the slider both index it, so the two controls cannot disagree.
 */
export function BudgetCard({
  amount,
  stops,
  index,
  onChange,
  fallback,
}: {
  amount: number;
  stops: number[];
  index: number;
  onChange: (index: number) => void;
  fallback?: boolean;
}) {
  return (
    <div
      data-testid="budget-card"
      className="rounded-[16px] border border-surface-2 bg-card p-4 lg:p-6"
    >
      <div className="lg:flex lg:items-start lg:gap-12">
        <div className="flex items-start justify-between gap-4 lg:block lg:shrink-0">
          <div>
            <p className="text-[12.5px] font-semibold text-ink-muted lg:text-[13px]">
              Budget composants
            </p>
            <p
              data-testid="budget-amount"
              className="mt-1 flex items-baseline gap-1.5"
            >
              <span className="text-[38px] font-bold leading-none tracking-[-0.02em] text-ink tabular-nums lg:text-[44px]">
                {formatMad(amount)}
              </span>
              <span className="text-[14px] font-semibold text-ink-muted lg:text-[16px]">
                MAD
              </span>
            </p>
          </div>

          <div className="lg:mt-4">
            <NumberStepper
              value={index}
              min={0}
              max={Math.max(stops.length - 1, 0)}
              onChange={onChange}
            />
          </div>
        </div>

        <div className="mt-5 lg:mt-1.5 lg:flex-1">
          <BudgetSlider stops={stops} index={index} onChange={onChange} />

          <p className="mt-4 flex items-start gap-1.5 text-[11px] leading-[1.45] text-ink-muted lg:text-[11.5px]">
            <InfoGlyph className="mt-px size-3 shrink-0" />
            <span>
              {fallback
                ? "Les paliers du serveur sont indisponibles : la liste locale est utilisée."
                : "Les paliers affichés sont ceux prévus pour cet usage. Le budget couvre les composants du PC."}
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
