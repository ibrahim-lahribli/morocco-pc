import { BudgetSlider } from "./budget-slider";
import { InfoGlyph } from "./glyphs";
import { NumberStepper } from "./number-stepper";
import { BUDGET_LAST_INDEX } from "@/lib/budget";
import { formatMad } from "@/lib/format";

/**
 * The step-2 budget card: amount and stepper on the inline start, slider and
 * note on the inline end.
 *
 * Mobile stacks them the way the reference does — amount and stepper share the
 * first row — and only the arrangement changes at 1024. The amount uses
 * tabular figures so the digits do not jitter as the value changes.
 */
export function BudgetCard({
  amount,
  index,
  onChange,
}: {
  amount: number;
  index: number;
  onChange: (index: number) => void;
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
              max={BUDGET_LAST_INDEX}
              onChange={onChange}
            />
          </div>
        </div>

        <div className="mt-5 lg:mt-1.5 lg:flex-1">
          <BudgetSlider index={index} onChange={onChange} />

          <p className="mt-4 flex items-start gap-1.5 text-[11px] leading-[1.45] text-ink-muted lg:text-[11.5px]">
            <InfoGlyph className="mt-px size-3 shrink-0" />
            <span>
              Uniquement les paliers prévus pour cet usage. Le budget couvre les
              composants du PC.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
