import { CheckGlyph } from "./glyphs";
import { UsageIllustration } from "./usage-illustration";
import { formatMad } from "@/lib/format";
import type { Usage } from "@/lib/usages";

/**
 * One usage card. The whole card is the label of a native radio, so the touch
 * target is the full surface and arrow keys work without custom handling.
 *
 * Layout follows the mobile reference — a square media tile beside the text —
 * and only the geometry changes at 1024, where the tile becomes a band across
 * the top and the "Sélectionnée" pill appears over it. Selection is drawn as a
 * border plus an inset ring of the same total width, so selecting a card never
 * nudges the ones below it.
 */
export function OptionCard({
  usage,
  name,
  checked,
  onSelect,
}: {
  usage: Usage;
  name: string;
  checked: boolean;
  onSelect: () => void;
}) {
  return (
    <label className="group relative block h-full cursor-pointer">
      <input
        type="radio"
        name={name}
        value={usage.id}
        checked={checked}
        onChange={onSelect}
        className="peer sr-only"
      />
      <span
        className={[
          "flex h-full gap-3 rounded-[16px] border bg-card p-2.5 transition-colors",
          "lg:flex-col lg:gap-0",
          checked
            ? "border-coral ring-1 ring-inset ring-coral"
            : "border-surface-2",
          "group-has-[:focus-visible]:outline-2",
          "group-has-[:focus-visible]:outline-offset-2",
          "group-has-[:focus-visible]:outline-ring",
        ].join(" ")}
      >
        <span className="relative block shrink-0">
          <span className="flex size-[92px] items-center justify-center overflow-hidden rounded-[12px] bg-teal-deep lg:h-[104px] lg:w-full">
            <UsageIllustration kind={usage.id} />
          </span>
          {checked ? (
            <span className="absolute end-2.5 top-2.5 hidden items-center gap-1 rounded-full bg-coral px-2.5 py-1 text-[11px] font-semibold text-navy lg:inline-flex">
              <CheckGlyph className="size-3" />
              Sélectionnée
            </span>
          ) : null}
        </span>

        <span className="flex min-w-0 flex-1 flex-col lg:h-full lg:w-full lg:pt-3">
          <span className="flex items-start justify-between gap-2">
            <span className="text-[16.5px] font-bold leading-[1.2] tracking-[-0.01em] text-ink lg:text-[20px]">
              {usage.title}
            </span>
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
          </span>

          <span
            data-testid="usage-lead"
            className="mt-1 block text-[13px] font-semibold leading-[1.35] text-ink lg:mt-1.5 lg:text-[14px]"
          >
            {usage.lead}
          </span>
          <span className="mt-0.5 block text-[12.5px] leading-[1.45] text-ink-muted lg:text-[13px]">
            {usage.description}
          </span>

          <span className="mt-2.5 block text-[12.5px] text-ink-muted lg:mt-auto lg:pt-4 lg:text-[14px]">
            Dès{" "}
            <span className="text-[16px] font-bold text-ink lg:text-[18px]">
              {formatMad(usage.priceFrom)}
            </span>{" "}
            MAD
          </span>
        </span>
      </span>
    </label>
  );
}
