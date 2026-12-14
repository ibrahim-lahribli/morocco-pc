import { ExcludedGlyph } from "./excluded-glyph";

/**
 * The step-3 "Non inclus" card: what the price does not cover, taken from the
 * response's `not_included`. Unknown items use the neutral glyph.
 */
const KIND_BY_LABEL: Record<string, string> = {
  Windows: "windows",
  Montage: "assembly",
  Livraison: "delivery",
  Écran: "screen",
  "Clavier et souris": "peripherals",
};

export function ExcludedCard({ items }: { items: string[] }) {
  return (
    <div
      data-testid="excluded-card"
      className="rounded-[16px] border border-surface-2 bg-card p-4 lg:p-5"
    >
      <h2 className="text-[13px] font-bold text-ink">Non inclus</h2>

      <ul className="mt-3 flex flex-wrap gap-2">
        {items.map((item) => (
          <li
            key={item}
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-surface-2 px-2.5 py-1.5 text-[11.5px] font-medium text-ink"
          >
            <ExcludedGlyph
              kind={KIND_BY_LABEL[item] ?? "other"}
              className="size-3.5 text-ink-muted"
            />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
