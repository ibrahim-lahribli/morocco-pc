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
 * An alternative is a set of component substitutions, not a second build: the
 * eight rows belong to the recommended build and each choice overrides some of
 * them by `kind`, so `buildFor` is the only place a build is assembled.
 *
 * The figures are the ones the step 2 and step 3 designs use, so a component
 * price here is the same price the step-3 table shows.
 */
/* The explicit extension is what lets `test/build-invariants.test.mjs` load this
   module through Node's own type stripping: `lib/` stays importable without a
   bundler, so the derivations below are testable rather than only readable. */
import { BUDGET_STOPS, DEFAULT_BUDGET_INDEX } from "./budget.ts";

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
  /** Set on a row an alternative replaced, so the card can mark it. */
  readonly changed?: boolean;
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
  /** The full product name, as the card and the step-3 table print it. */
  readonly name: string;
  /** The shorter form the card's tile fits; falls back to `name`. */
  readonly shortName?: string;
  readonly price: number;
}

export interface Alternative {
  readonly id: "graphics" | "memory";
  /** The full name the card header and the action bar use. */
  readonly title: string;
  /** The short name the tab strip has room for at 360 px. */
  readonly tab: string;
  readonly changes: readonly ChangedComponent[];
}

const GRAPHICS: Alternative = {
  id: "graphics",
  title: "Graphismes renforcés",
  tab: "Graphismes",
  changes: [
    {
      kind: "gpu",
      name: "MSI GeForce RTX 4060 Ti Ventus 2X 8G",
      shortName: "GeForce RTX 4060 Ti 8 Go",
      price: 4320,
    },
  ],
};

const MEMORY: Alternative = {
  id: "memory",
  title: "Mémoire & stockage",
  tab: "Mémoire",
  changes: [
    {
      kind: "ram",
      name: "Corsair Vengeance LPX 32 Go (2×16) DDR4-3200",
      shortName: "32 Go DDR4-3200",
      price: 940,
    },
    {
      kind: "ssd",
      name: "Kingston NV2 2 To NVMe",
      shortName: "Kingston NV2 2 To",
      price: 1040,
    },
  ],
};

/** Display order, as the design lists them. */
export const ALTERNATIVES: readonly Alternative[] = [GRAPHICS, MEMORY];

export type ChoiceId = "proposal" | Alternative["id"];

/** The eight rows of the recommended build, in the card's own order. */
const BASE_ROWS: readonly BuildComponent[] = [
  ...HEADLINE_COMPONENTS,
  ...REMAINING_COMPONENTS,
];

/**
 * The changes keyed by the choice that carries them, so `buildFor` looks a
 * choice up rather than searching a list it might not find it in.
 */
const CHANGES: Record<
  Exclude<ChoiceId, "proposal">,
  readonly ChangedComponent[]
> = {
  graphics: GRAPHICS.changes,
  memory: MEMORY.changes,
};

/**
 * The whole build for one choice: the eight base rows, with any row the choice
 * replaces swapped over by `kind`.
 *
 * The base rows stay authoritative for everything a change does not state — the
 * label and the group membership remain the recommended build's — so an
 * alternative can neither drop a component nor invent one.
 */
export function buildFor(id: ChoiceId): readonly BuildComponent[] {
  const changes = id === "proposal" ? [] : CHANGES[id];
  return BASE_ROWS.map((row) => {
    const change = changes.find(
      (candidate) => candidate.kind === row.kind,
    );
    if (!change) return row;
    return {
      ...row,
      name: change.name,
      shortName: change.shortName ?? change.name,
      price: change.price,
      changed: true,
    };
  });
}

export interface ChoiceBuild {
  readonly id: ChoiceId;
  readonly tab: string;
  readonly title: string;
  /** The build the design marks "Recommandée", whichever tab is active. */
  readonly recommended: boolean;
  readonly components: readonly BuildComponent[];
  readonly total: number;
  /** What it costs over the recommended build; 0 for that build itself. */
  readonly delta: number;
  readonly budgetShare: number;
  readonly budgetRemaining: number;
}

/**
 * Every figure is derived from `buildFor`: the total, the delta, the share of
 * the budget and the remainder are never written down beside the rows they come
 * from, so editing one price cannot leave a headline number disagreeing.
 */
function choiceBuild(
  id: ChoiceId,
  tab: string,
  title: string,
  recommended: boolean,
): ChoiceBuild {
  const components = buildFor(id);
  const total = sumPrices(components);
  return {
    id,
    tab,
    title,
    recommended,
    components,
    total,
    delta: total - PROPOSAL_TOTAL,
    budgetShare: Math.round((total / PROPOSAL_BUDGET) * 100),
    budgetRemaining: PROPOSAL_BUDGET - total,
  };
}

export const CHOICES: Record<ChoiceId, ChoiceBuild> = {
  proposal: choiceBuild("proposal", "Équilibrée", "Notre recommandation", true),
  graphics: choiceBuild("graphics", GRAPHICS.tab, GRAPHICS.title, false),
  memory: choiceBuild("memory", MEMORY.tab, MEMORY.title, false),
};

/** Tab order: the recommended build first, then the alternatives. */
export const CHOICE_ORDER: readonly ChoiceId[] = [
  "proposal",
  GRAPHICS.id,
  MEMORY.id,
];
