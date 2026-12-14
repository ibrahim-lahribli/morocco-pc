import { formatMad } from "@/lib/format";

/**
 * The budget slider. A native `<input type="range">` carries the behaviour —
 * drag, ←/→, Home/End, and the semantics — and the value is an index into the
 * stops the API serves. `aria-valuetext` reports the MAD amount.
 */
export function BudgetSlider({
  stops,
  index,
  onChange,
}: {
  stops: number[];
  index: number;
  onChange: (index: number) => void;
}) {
  const last = Math.max(stops.length - 1, 1);
  const percent = (index / last) * 100;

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
          {stops.map((stop) => (
            <span key={stop} className="size-1.5 rounded-full bg-navy/20" />
          ))}
        </span>

        <input
          type="range"
          min={0}
          max={last}
          step={1}
          value={index}
          onChange={(event) => onChange(Number(event.target.value))}
          aria-label="Budget des composants"
          aria-valuetext={`${formatMad(stops[index] ?? stops[0])} MAD`}
          className="budget-slider absolute inset-0 h-full w-full cursor-pointer"
        />
      </div>

      <div className="relative mt-2.5 h-4">
        {stops.map((stop, position) => (
          <span
            key={stop}
            className={[
              "absolute top-0 text-[11.5px] tabular-nums text-ink-muted",
              position === 0
                ? ""
                : position === last
                  ? "-translate-x-full"
                  : "-translate-x-1/2",
            ].join(" ")}
            style={{ insetInlineStart: `${(position / last) * 100}%` }}
          >
            {formatMad(stop)}
          </span>
        ))}
      </div>
    </div>
  );
}
