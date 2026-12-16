import { ExcludedGlyph } from "./excluded-glyph";

/**
 * Step 3's compact "À prévoir séparément" section: what the price does not
 * cover, taken from the response's `not_included`. Unknown items use the
 * neutral glyph.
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
      className="rounded-[16px] border border-surface-2 bg-card px-4 py-3.5 lg:px-5"
    >
      <h2 className="text-[12.5px] font-bold text-ink">
        À prévoir séparément
      </h2>

      <ul className="mt-2.5 flex flex-wrap gap-1.5">
        {items.map((item) => (
          <li
            key={item}
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-surface-2 px-2 py-1 text-[11px] font-medium text-ink"
          >
            <ExcludedGlyph
              kind={KIND_BY_LABEL[item] ?? "other"}
              className="size-3.5 text-ink-muted"
            />
            {item}
          </li>
        ))}
      </ul>

      <p className="mt-2.5 text-[11px] leading-snug text-ink-muted">
        Ces éléments ne sont pas compris dans le prix des composants.
      </p>
    </div>
  );
}
