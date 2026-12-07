/**
 * The hero's decorative motif: nested diamonds with a hexagon and the clay
 * circle at their centre.
 *
 * The outer diamonds are meant to be cropped by the hero's edge — that is the
 * design. The clay circle never is: the caller positions this element so the
 * circle stays inside the hero at every width, and `e2e/frame.spec.ts` asserts
 * it from the painted box rather than trusting the layout.
 *
 * Decorative only: no text lives inside the SVG, and it is hidden from the
 * accessibility tree.
 */
export function Motif({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 320 320"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <g fill="none" stroke="var(--color-aqua)" strokeWidth={1}>
        <rect
          x="62"
          y="62"
          width="196"
          height="196"
          transform="rotate(45 160 160)"
          strokeOpacity={0.14}
        />
        <rect
          x="96"
          y="96"
          width="128"
          height="128"
          transform="rotate(45 160 160)"
          strokeOpacity={0.2}
        />
      </g>
      <path
        d="M160 108 L205 134 L205 186 L160 212 L115 186 L115 134 Z"
        fill="none"
        stroke="var(--color-aqua)"
        strokeOpacity={0.26}
        strokeWidth={1}
      />
      <circle
        data-testid="motif-anchor"
        cx="160"
        cy="160"
        r="10"
        fill="var(--color-clay)"
      />
    </svg>
  );
}
