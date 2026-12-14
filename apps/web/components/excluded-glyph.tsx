import type { ReactNode } from "react";

import type { ExcludedKind } from "@/lib/configuration";

/**
 * One line icon per excluded item. Decorative: the chip's label always sits
 * next to it, so each glyph is `aria-hidden`.
 */
export function ExcludedGlyph({
  kind,
  className,
}: {
  kind: ExcludedKind;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {SHAPES[kind]}
    </svg>
  );
}

const SHAPES: Record<ExcludedKind, ReactNode> = {
  windows: (
    <>
      <rect x="2.4" y="2.8" width="5.1" height="4.6" rx="0.6" />
      <rect x="8.5" y="2.8" width="5.1" height="4.6" rx="0.6" />
      <rect x="2.4" y="8.6" width="5.1" height="4.6" rx="0.6" />
      <rect x="8.5" y="8.6" width="5.1" height="4.6" rx="0.6" />
    </>
  ),
  assembly: (
    <>
      <path d="M9.4 2.6 13.4 6.6 11.6 8.4 7.6 4.4z" />
      <path d="M7.6 4.4 3 9a1.8 1.8 0 0 0 2.5 2.5l4.6-4.6" />
    </>
  ),
  delivery: (
    <>
      <path d="M1.8 4.4h7.4v6.2H1.8z" />
      <path d="M9.2 6.4h2.6l2.4 2.4v1.8H9.2z" />
      <circle cx="4.4" cy="12.2" r="1.2" />
      <circle cx="11.4" cy="12.2" r="1.2" />
    </>
  ),
  screen: (
    <>
      <rect x="1.8" y="3" width="12.4" height="8" rx="1.2" />
      <path d="M6 13.2h4M8 11v2.2" />
    </>
  ),
  peripherals: (
    <>
      <rect x="1.6" y="5.4" width="12.8" height="6.2" rx="1.2" />
      <path d="M4.2 7.6h.9M6.6 7.6h.9M9 7.6h.9M11.4 7.6h.9M5.4 9.8h5.2" />
    </>
  ),
};
