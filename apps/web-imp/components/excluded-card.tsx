import { ExcludedGlyph } from "./excluded-glyph";
import { EXCLUDED_ITEMS } from "@/lib/configuration";

/**
 * The step-3 "Non inclus" card: what the price does not cover.
 *
 * The chips are a list rather than a sentence, because the point is that each
 * one is a separate thing a visitor has to budget for themselves.
 */
export function ExcludedCard() {
  return (
    <div
      data-testid="excluded-card"
      className="rounded-[16px] border border-surface-2 bg-card p-4 lg:p-5"
    >
      <h2 className="text-[13px] font-bold text-ink">Non inclus</h2>

      <ul className="mt-3 flex flex-wrap gap-2">
        {EXCLUDED_ITEMS.map((item) => (
          <li
            key={item.kind}
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-surface-2 px-2.5 py-1.5 text-[11.5px] font-medium text-ink"
          >
            <ExcludedGlyph kind={item.kind} className="size-3.5 text-ink-muted" />
            {item.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
