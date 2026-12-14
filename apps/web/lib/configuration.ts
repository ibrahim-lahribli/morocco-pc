/**
 * Step 3's own fixtures: when the configuration was priced, the link the share
 * panel shows, and what the price leaves out.
 *
 * The date is the design's, not the clock: the page is statically generated, so
 * a value from `Date` would differ between the build and the visitor and make
 * two renders of the same step disagree.
 */

/** What the hero states under the total. */
export const CONFIGURED_ON = "1 décembre 2026";

/** The public, read-only link the share panel copies. */
export const SHARE_URL = "https://morocco-pc.ma/c/K7Q2-XM4R";

export type ExcludedKind =
  | "windows"
  | "assembly"
  | "delivery"
  | "screen"
  | "peripherals";

export interface ExcludedItem {
  readonly kind: ExcludedKind;
  readonly label: string;
}

/** The "Non inclus" chips, in the design's order. */
export const EXCLUDED_ITEMS: readonly ExcludedItem[] = [
  { kind: "windows", label: "Windows" },
  { kind: "assembly", label: "Montage" },
  { kind: "delivery", label: "Livraison" },
  { kind: "screen", label: "Écran" },
  { kind: "peripherals", label: "Clavier et souris" },
];
