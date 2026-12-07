import { BUDGET_LAST_INDEX, BUDGET_STOPS } from "@/lib/budget";
import { formatMad } from "@/lib/format";

/**
 * The budget slider.
 *
 * A native `<input type="range">` carries the behaviour — drag, ←/→, Home/End,
 * and the semantics — so nothing is re-implemented for the keyboard. The track,
 * the aqua fill and the tick marks are drawn behind it and are decorative; the
 * thumb is styled in `globals.css`.
 *
 * The value is an index into `BUDGET_STOPS`, which is what makes the six stops
 * equally spaced like the design; `aria-valuetext` reports the amount in MAD so
 * assistive technology hears "10 000 MAD" rather than "2".
 */
export function BudgetSlider({
  index,
  onChange,
}: {
  index: number;
  onChange: (index: number) => void;
}) {
  // One element paints track and fill: the split sits at the same fraction the
  // native thumb uses, so no width arithmetic duplicated the thumb's 20 px.
  const percent = (index / BUDGET_LAST_INDEX) * 100;

  return (
    <div>
      <div className="relative h-5">
        <span
          aria-hidden="true"
          className="absolute inset-x-2.5 top-1/2 h-1.5 -translate-y-1/2 rounded-full"
          style={{
            background: `linear-gradient(to right, var(--color-aqua) ${percent}%, var(--color-surface-2) ${percent}%)`,
          }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-2.5 top-1/2 flex -translate-y-1/2 justify-between"
        >
          {BUDGET_STOPS.map((stop) => (
            <span key={stop} className="size-1.5 rounded-full bg-navy/20" />
          ))}
        </span>

        <input
          type="range"
          min={0}
          max={BUDGET_LAST_INDEX}
          step={1}
          value={index}
          onChange={(event) => onChange(Number(event.target.value))}
          aria-label="Budget des composants"
          aria-valuetext={`${formatMad(BUDGET_STOPS[index])} MAD`}
          className="budget-slider absolute inset-0 h-full w-full cursor-pointer"
        />
      </div>

      <div className="relative mt-2.5 h-4">
        {BUDGET_STOPS.map((stop, position) => (
          <span
            key={stop}
            className={[
              "absolute top-0 text-[11.5px] tabular-nums text-ink-muted",
              position === 0
                ? ""
                : position === BUDGET_LAST_INDEX
                  ? "-translate-x-full"
                  : "-translate-x-1/2",
            ].join(" ")}
            style={{ insetInlineStart: `${(position / BUDGET_LAST_INDEX) * 100}%` }}
          >
            {formatMad(stop)}
          </span>
        ))}
      </div>
    </div>
  );
}
