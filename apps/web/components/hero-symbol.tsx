/**
 * The decorative symbol behind the hero: two nested squares, the same two
 * squares turned 45 degrees, and the coral circle at their centre.
 *
 * It takes no props on purpose. The approved design fixes the symbol to the
 * hero's top inline-end corner — 112px above it and 112px beyond it on mobile,
 * inside it on desktop — so the position must not be reachable from a caller:
 * it may never depend on a step's title, its hero's height or its active step.
 *
 * The hero's own `overflow-hidden` crops the part above its top edge, which is
 * the design, and `-z-10` keeps the strokes behind the hero's text. The circle
 * is the one element that is never cropped: it sits 32px in from the inline
 * end and 32px below the hero's top at every width, and
 * `e2e/frame.spec.ts` asserts that from the painted box.
 *
 * Decorative only: no text lives inside the SVG, and it is hidden from the
 * accessibility tree.
 */
export function HeroSymbol() {
  return (
    <svg
      viewBox="0 0 200 200"
      className="pointer-events-none absolute -top-28 -end-28 -z-10 size-72 opacity-60 lg:-top-4 lg:end-10"
      aria-hidden="true"
      focusable="false"
    >
      <g fill="none" stroke="var(--color-teal)" strokeWidth={1.2}>
        <rect x="40" y="40" width="120" height="120" />
        <rect x="40" y="40" width="120" height="120" transform="rotate(45 100 100)" />
        <rect x="62" y="62" width="76" height="76" />
        <rect x="62" y="62" width="76" height="76" transform="rotate(45 100 100)" />
      </g>
      <circle
        data-testid="hero-symbol-anchor"
        cx="100"
        cy="100"
        r="6"
        fill="var(--color-coral)"
        fillOpacity={0.7}
      />
    </svg>
  );
}
