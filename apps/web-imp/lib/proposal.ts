/**
 * The step-2 proposal and the step-3 configuration: one build, its two
 * alternatives, and the arithmetic that ties them together.
 *
 * Presentation fixtures, not recommendation output — nothing here is computed
 * from an engine. Every total is *derived* from the component rows rather than
 * written down beside them, so they can never disagree; the same is true of the
 * budget share, the remainder, the graphics card's share and each alternative's
 * delta.
 *
 * The figures are the ones the step 2 and step 3 designs use, so a component
 * price here is the same price the step-3 table shows.
 */
import { BUDGET_STOPS, DEFAULT_BUDGET_INDEX } from "./budget";

export type ComponentKind =
  | "cpu"
  | "gpu"
  | "ram"
  | "ssd"
  | "motherboard"
  | "psu"
  | "case"
  | "cooler";

export interface BuildComponent {
  readonly kind: ComponentKind;
  readonly label: string;
  /** The full product name, as the step-3 table prints it. */
  readonly name: string;
  /**
   * The shorter form the step-2 card's tile fits. Only the three rows the
   * design shortens carry one; the rest print `name`.
   */
  readonly shortName?: string;
  readonly price: number;
}

/* The eight rows, named so the derivations below can read a single component. */
const CPU: BuildComponent = {
  kind: "cpu",
  label: "Processeur",
  name: "AMD Ryzen 5 5600",
  price: 1290,
};

/** The row the "part de la carte graphique" bar measures. */
export const GRAPHICS_CARD: BuildComponent = {
  kind: "gpu",
  label: "Carte graphique",
  name: "MSI GeForce RTX 4060 Ventus 2X 8G",
  shortName: "GeForce RTX 4060 8 Go",
  price: 3590,
};

const RAM: BuildComponent = {
  kind: "ram",
  label: "Mémoire vive",
  name: "Corsair Vengeance LPX 16 Go (2×8) DDR4-3200",
  shortName: "16 Go DDR4-3200",
  price: 520,
};

const SSD: BuildComponent = {
  kind: "ssd",
  label: "Stockage SSD",
  name: "Kingston NV2 1 To NVMe",
  shortName: "Kingston NV2 1 To",
  price: 690,
};

const MOTHERBOARD: BuildComponent = {
  kind: "motherboard",
  label: "Carte mère",
  name: "MSI B550M PRO-VDH WiFi",
  price: 1150,
};

const PSU: BuildComponent = {
  kind: "psu",
  label: "Alimentation",
  name: "Corsair CX650",
  price: 690,
};

const CASE_BODY: BuildComponent = {
  kind: "case",
  label: "Boîtier",
  name: "Deepcool CC560",
  price: 590,
};

const COOLER: BuildComponent = {
  kind: "cooler",
  label: "Ventirad",
  name: "Deepcool AK400",
  price: 390,
};

export interface ComponentGroup {
  readonly title: string;
  readonly components: readonly BuildComponent[];
}

/** The four components the proposal card shows by default. */
export const HEADLINE_COMPONENTS: readonly BuildComponent[] = [
  CPU,
  GRAPHICS_CARD,
  RAM,
  SSD,
];

/** The four the card keeps behind "+ 4 autres composants". */
export const REMAINING_COMPONENTS: readonly BuildComponent[] = [
  MOTHERBOARD,
  PSU,
  CASE_BODY,
  COOLER,
];

/**
 * The step-3 table: the same eight rows, titled and subtotalled by group. The
 * split is the proposal card's own — the four it shows, the four it hides.
 */
export const COMPONENT_GROUPS: readonly ComponentGroup[] = [
  { title: "Performances", components: HEADLINE_COMPONENTS },
  { title: "Plateforme & boîtier", components: REMAINING_COMPONENTS },
];

export const COMPONENT_COUNT = COMPONENT_GROUPS.reduce(
  (count, group) => count + group.components.length,
  0,
);

/** A group's or the build's subtotal, never a number written down twice. */
export function sumPrices(components: readonly BuildComponent[]): number {
  return components.reduce((sum, component) => sum + component.price, 0);
}

/** 8 910 MAD — the sum of the eight rows. */
export const PROPOSAL_TOTAL = sumPrices([
  ...HEADLINE_COMPONENTS,
  ...REMAINING_COMPONENTS,
]);

/**
 * The budget step 2 opens on — the ladder's own stop, not a copy of its number,
 * so the share below is a share of the amount the screen actually displays.
 */
export const PROPOSAL_BUDGET = BUDGET_STOPS[DEFAULT_BUDGET_INDEX];

/** 89 — the share of the budget the build uses. */
export const BUDGET_SHARE = Math.round((PROPOSAL_TOTAL / PROPOSAL_BUDGET) * 100);

/** 1 090 — what is left of the budget. */
export const BUDGET_REMAINING = PROPOSAL_BUDGET - PROPOSAL_TOTAL;

/** 40 — the graphics card's share of the total. */
export const GRAPHICS_SHARE = Math.round(
  (GRAPHICS_CARD.price / PROPOSAL_TOTAL) * 100,
);

export interface ChangedComponent {
  readonly kind: ComponentKind;
  readonly label: string;
  readonly name: string;
}

export interface Alternative {
  readonly id: "graphics" | "memory";
  readonly title: string;
  /** The build's total if this alternative is taken. */
  readonly total: number;
  readonly changes: readonly ChangedComponent[];
}

const GRAPHICS: Alternative = {
  id: "graphics",
  title: "Graphismes renforcés",
  total: 9640,
  changes: [
    {
      kind: "gpu",
      label: "Carte graphique",
      name: "GeForce RTX 4060 Ti 8 Go",
    },
  ],
};

const MEMORY: Alternative = {
  id: "memory",
  title: "Mémoire & stockage",
  total: 9680,
  changes: [
    { kind: "ram", label: "Mémoire vive", name: "32 Go DDR4-3200" },
    { kind: "ssd", label: "Stockage SSD", name: "Kingston NV2 2 To" },
  ],
};

/** Display order, as the design lists them. */
export const ALTERNATIVES: readonly Alternative[] = [GRAPHICS, MEMORY];

export type ChoiceId = "proposal" | Alternative["id"];

/**
 * Records rather than lookups: the action bar needs the total and the title of
 * whatever is selected, and a record makes both total — no `find` that could
 * return undefined and no fallback branch to keep alive.
 */
export const CHOICE_TOTAL: Record<ChoiceId, number> = {
  proposal: PROPOSAL_TOTAL,
  graphics: GRAPHICS.total,
  memory: MEMORY.total,
};

export const CHOICE_LABEL: Record<ChoiceId, string> = {
  proposal: "Notre proposition",
  graphics: GRAPHICS.title,
  memory: MEMORY.title,
};
