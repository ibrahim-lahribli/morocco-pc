/**
 * The increment/decrement pair beside the amount.
 *
 * It takes its bounds rather than four pre-computed booleans and callbacks: one
 * declaration (`min`/`max`) drives both the disabled state and the clamp, so the
 * two can never disagree.
 *
 * The clamp stays even though the buttons are disabled at the ends: a fast
 * double-click can deliver a second event before the disabled attribute has
 * re-rendered, and an index outside the ladder would read past the end of it.
 */
export function NumberStepper({
  value,
  min,
  max,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const button =
    "step-button flex size-11 items-center justify-center rounded-[10px] bg-surface-2 text-[19px] font-semibold leading-none text-ink disabled:opacity-40";

  return (
    <div className="flex gap-2">
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        aria-label="Diminuer le budget"
        className={button}
      >
        −
      </button>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        aria-label="Augmenter le budget"
        className={button}
      >
        +
      </button>
    </div>
  );
}
