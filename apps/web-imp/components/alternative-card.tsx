import { ComponentGlyph } from "./component-glyph";
import { CheckGlyph } from "./glyphs";
import { formatMad } from "@/lib/format";
import { PROPOSAL_TOTAL, type Alternative } from "@/lib/proposal";

/**
 * One alternative build: its total, how much more it costs than the proposal,
 * and only the components that change.
 *
 * The delta is derived from the two totals rather than stored, so a badge can
 * never claim a difference the prices do not support. Both alternatives cost
 * more than the proposal by a fixture, so the badge's sign is a literal "+"
 * rather than a signed-formatting branch for a case that cannot occur.
 *
 * The whole card is the label of its radio, like step 1's option cards.
 */
export function AlternativeCard({
  alternative,
  checked,
  onSelect,
}: {
  alternative: Alternative;
  checked: boolean;
  onSelect: () => void;
}) {
  return (
    <label
      data-testid="alternative-card"
      className={[
        "block cursor-pointer rounded-[14px] border bg-card p-3.5 transition-colors lg:p-4",
        checked
          ? "border-coral ring-1 ring-inset ring-coral"
          : "border-surface-2",
      ].join(" ")}
    >
      {/* Named by its title, so the radio's name is the option, not the whole
          price-and-components block wrapped around it. */}
      <input
        type="radio"
        name="build-choice"
        value={alternative.id}
        checked={checked}
        onChange={onSelect}
        aria-label={alternative.title}
        className="sr-only"
      />

      <span className="flex items-start justify-between gap-3">
        <span className="flex items-start gap-2.5">
          <span
            aria-hidden="true"
            className={[
              "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border",
              checked
                ? "border-coral bg-coral text-navy"
                : "border-ink-muted/40",
            ].join(" ")}
          >
            {checked ? <CheckGlyph className="size-3" /> : null}
          </span>
          <span className="text-[14.5px] font-bold leading-[1.2] text-ink lg:text-[15.5px]">
            {alternative.title}
          </span>
        </span>

        <span className="shrink-0 text-end">
          <span
            data-testid="alternative-total"
            className="block whitespace-nowrap text-[17px] font-bold leading-none tabular-nums text-ink lg:text-[19px]"
          >
            {formatMad(alternative.total)}{" "}
            <span className="text-[11.5px] font-normal text-ink-muted">MAD</span>
          </span>
          <span
            data-testid="delta"
            className="mt-1 block whitespace-nowrap text-[11.5px] text-ink-muted"
          >
            +{formatMad(alternative.total - PROPOSAL_TOTAL)} MAD
          </span>
        </span>
      </span>

      <span className="mt-3 flex flex-col gap-1.5 border-t border-surface-2 pt-2.5">
        {alternative.changes.map((change) => (
          <span key={change.kind} className="flex flex-wrap items-baseline gap-x-2">
            <ComponentGlyph
              kind={change.kind}
              className="size-3.5 shrink-0 translate-y-0.5 text-ink-muted"
            />
            <span className="text-[11.5px] text-ink-muted">{change.label}</span>
            <span className="text-[12.5px] font-semibold text-ink">
              {change.name}
            </span>
          </span>
        ))}
      </span>
    </label>
  );
}
