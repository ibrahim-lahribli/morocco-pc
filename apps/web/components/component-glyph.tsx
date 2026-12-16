import type { ReactNode } from "react";

/** The nine engine roles, plus the unknown-role fallback. */
type ComponentKind =
  | "cpu"
  | "gpu"
  | "ram"
  | "ssd"
  | "motherboard"
  | "psu"
  | "case"
  | "cooler"
  | "other";

const ROLE_KIND: Record<string, ComponentKind> = {
  CPU: "cpu",
  GPU: "gpu",
  RAM: "ram",
  SSD_BOOT: "ssd",
  SSD_SECONDARY: "ssd",
  MOTHERBOARD: "motherboard",
  PSU: "psu",
  CASE: "case",
  CPU_COOLER: "cooler",
};

/**
 * One line icon per component role. Decorative: the component's label and name
 * always sit next to it, so every glyph is `aria-hidden`.
 */
export function ComponentGlyph({
  role,
  className,
}: {
  role: string;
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
      {SHAPES[ROLE_KIND[role] ?? "other"]}
    </svg>
  );
}

const SHAPES: Record<ComponentKind, ReactNode> = {
  cpu: (
    <>
      <rect x="4.6" y="4.6" width="6.8" height="6.8" rx="1.2" />
      <rect x="6.9" y="6.9" width="2.2" height="2.2" rx="0.4" />
      <path d="M6.4 2.4v1.8M9.6 2.4v1.8M6.4 11.8v1.8M9.6 11.8v1.8M2.4 6.4h1.8M2.4 9.6h1.8M11.8 6.4h1.8M11.8 9.6h1.8" />
    </>
  ),
  gpu: (
    <>
      <rect x="2.2" y="3.6" width="11.6" height="7.2" rx="1.2" />
      <path d="M6.4 13.2h3.2M8 10.8v2.4" />
      <circle cx="5.6" cy="7.2" r="0.9" />
    </>
  ),
  ram: (
    <>
      <rect x="2.2" y="4.8" width="11.6" height="6.4" rx="1" />
      <path d="M4.6 8h1.2M6.8 8h1.2M9 8h1.2M11.2 8h1.2M5.2 11.2v1.6M8 11.2v1.6M10.8 11.2v1.6" />
    </>
  ),
  ssd: (
    <>
      <rect x="2.4" y="3.8" width="11.2" height="8.4" rx="1.6" />
      <circle cx="5.6" cy="8" r="0.9" />
      <path d="M8.6 7h3.2M8.6 9.4h3.2" />
    </>
  ),
  motherboard: (
    <>
      <rect x="2.6" y="2.6" width="10.8" height="10.8" rx="1.2" />
      <rect x="5" y="5" width="3" height="3" rx="0.5" />
      <path d="M10.4 10.4h1.2M10.4 8.2h1.2M5 11h4" />
    </>
  ),
  psu: (
    <>
      <path d="M5.4 2.6v3M8 2.6v3M10.6 2.6v3" />
      <rect x="3.6" y="5.6" width="8.8" height="7.8" rx="1.4" />
      <path d="M6.4 9.4h3.2" />
    </>
  ),
  case: (
    <>
      <rect x="4" y="2.4" width="8" height="11.2" rx="1.2" />
      <path d="M6.2 5.2h3.6M6.2 7.6h1.6" />
      <circle cx="9.6" cy="11.2" r="0.9" />
    </>
  ),
  cooler: (
    <>
      <circle cx="8" cy="8" r="3.2" />
      <circle cx="8" cy="8" r="0.8" />
      <path d="M8 2.4v2.4M8 11.2v2.4M2.4 8h2.4M11.2 8h2.4" />
    </>
  ),
  other: (
    <>
      <rect x="2.6" y="2.6" width="10.8" height="10.8" rx="1.4" />
      <path d="M8 5.4v5.2M5.4 8h5.2" />
    </>
  ),
};
