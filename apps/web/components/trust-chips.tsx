import { CoinsGlyph, PersonGlyph, ShieldGlyph } from "./glyphs";

/**
 * The three reassurance chips under the options. They are the screen's honest
 * qualifiers — "Prix indicatifs en MAD" is the line that lets the placeholder
 * figures on the cards be read as indicative rather than as real prices.
 */
const CHIPS = [
  { id: "compat", label: "Contrôle de compatibilité inclus", Glyph: ShieldGlyph },
  { id: "prices", label: "Prix indicatifs en MAD", Glyph: CoinsGlyph },
  { id: "account", label: "Sans inscription", Glyph: PersonGlyph },
];

export function TrustChips({ className }: { className?: string }) {
  return (
    <ul
      data-testid="trust-chips"
      className={[
        "grid grid-cols-3 overflow-hidden rounded-[14px] border border-surface-2 bg-card",
        className ?? "",
      ].join(" ")}
    >
      {CHIPS.map(({ id, label, Glyph }, index) => (
        <li
          key={id}
          className={[
            "flex flex-col items-center gap-1 px-1.5 py-2.5 text-center",
            "lg:flex-row lg:justify-center lg:gap-2 lg:py-4",
            index > 0 ? "border-s border-surface-2" : "",
          ].join(" ")}
        >
          <Glyph className="size-3.5 shrink-0 text-teal lg:size-4" />
          <span className="text-[11.5px] font-semibold leading-[1.2] text-ink lg:text-[13px]">
            {label}
          </span>
        </li>
      ))}
    </ul>
  );
}
