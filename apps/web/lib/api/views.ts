/**
 * Pure view mapping: API response -> what the screens render. No fetch, no
 * React, so every rule here is testable from a committed fixture.
 */
import {
  FALLBACK_BUDGET_STOPS,
  STRATEGY_DESCRIPTIONS as STRATEGY_DESCRIPTIONS_FOR,
  NEUTRAL_STRATEGY_DESCRIPTION,
  NEUTRAL_STRATEGY_LABEL,
  OTHER_GROUP_TITLE,
  PERFORMANCE_GROUP_TITLE,
  PERFORMANCE_ROLES,
  PLATFORM_GROUP_TITLE,
  PLATFORM_ROLES,
  ROLE_LABELS,
  STRATEGY_LABELS,
  STRATEGY_ORDER,
  STRATEGY_SHORT_LABELS,
  type StrategyKey,
} from "../constants.ts";

export interface ApiComponent {
  role: string;
  name: string;
  price_used?: number | null;
}

export interface ApiBuild {
  rank: number;
  strategy_key?: string | null;
  strategy_label?: string | null;
  total_price?: number | null;
  compatibility_status?: string | null;
  components: ApiComponent[];
}

export interface BuildComponentView {
  role: string;
  label: string;
  name: string;
  price: number | null;
}

export interface ComponentGroupView {
  title: string;
  components: BuildComponentView[];
}

export interface BuildView {
  key: string | null;
  label: string;
  /** The bottom bar's name: STRATEGY_SHORT_LABELS by key, else `label`. */
  shortLabel: string;
  description: string;
  recommended: boolean;
  total: number | null;
  /** Difference against BALANCED. Negative when this build is cheaper. */
  delta: number | null;
  compatibility: string | null;
  components: BuildComponentView[];
  groups: ComponentGroupView[];
  count: number;
}

function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isComponent(value: unknown): value is ApiComponent {
  return (
    isRecord(value) &&
    typeof value.role === "string" &&
    typeof value.name === "string"
  );
}

function componentView(component: ApiComponent): BuildComponentView {
  return {
    role: component.role,
    label: roleLabel(component.role),
    name: component.name,
    price:
      typeof component.price_used === "number" ? component.price_used : null,
  };
}

function groupComponents(
  components: BuildComponentView[],
): ComponentGroupView[] {
  const performance = components.filter((item) =>
    (PERFORMANCE_ROLES as readonly string[]).includes(item.role),
  );
  const platform = components.filter((item) =>
    (PLATFORM_ROLES as readonly string[]).includes(item.role),
  );
  const known = new Set<string>([...PERFORMANCE_ROLES, ...PLATFORM_ROLES]);
  const other = components.filter((item) => !known.has(item.role));

  return [
    { title: PERFORMANCE_GROUP_TITLE, components: performance },
    { title: PLATFORM_GROUP_TITLE, components: platform },
    { title: OTHER_GROUP_TITLE, components: other },
  ].filter((group) => group.components.length > 0);
}

function isKnownKey(key: string | null | undefined): key is StrategyKey {
  return (
    typeof key === "string" &&
    (STRATEGY_ORDER as readonly string[]).includes(key)
  );
}

/**
 * Rule A: identify builds by `strategy_key` only. Known keys keep the fixed
 * BALANCED, PERFORMANCE, VALUE order; a null or unknown key sorts last with a
 * neutral label, no badge and no delta.
 *
 * Malformed payloads never throw (R-48 M-06): a non-array `builds` is an empty
 * list, a build whose `components` is absent or not an array renders with zero
 * components, and build or component entries that cannot be read are skipped.
 */
export function normalizeBuilds(builds: unknown): BuildView[] {
  if (!Array.isArray(builds)) return [];
  const views = builds.filter(isRecord).map((build) => {
    const key = typeof build.strategy_key === "string" ? build.strategy_key : null;
    const known = isKnownKey(key);
    const rawComponents = Array.isArray(build.components) ? build.components : [];
    const components = rawComponents.filter(isComponent).map(componentView);
    const strategyLabel =
      typeof build.strategy_label === "string" ? build.strategy_label : null;

    return {
      key,
      label: known
        ? (strategyLabel ?? STRATEGY_LABELS[key])
        : (strategyLabel ?? NEUTRAL_STRATEGY_LABEL),
      shortLabel: known
        ? STRATEGY_SHORT_LABELS[key]
        : (strategyLabel ?? NEUTRAL_STRATEGY_LABEL),
      description: known
        ? STRATEGY_DESCRIPTIONS_FOR[key]
        : NEUTRAL_STRATEGY_DESCRIPTION,
      recommended: key === "BALANCED",
      total: typeof build.total_price === "number" ? build.total_price : null,
      delta: null as number | null,
      compatibility:
        typeof build.compatibility_status === "string"
          ? build.compatibility_status
          : null,
      components,
      groups: groupComponents(components),
      count: components.length,
      rank: build.rank,
    };
  });

  const balanced = views.find((view) => view.key === "BALANCED");
  for (const view of views) {
    if (!balanced || view === balanced) continue;
    if (view.total === null || balanced.total === null) continue;
    view.delta = view.total - balanced.total;
  }

  const ordered = [
    ...STRATEGY_ORDER.flatMap((key) =>
      views.filter((view) => view.key === key),
    ),
    ...views.filter((view) => !isKnownKey(view.key)),
  ];

  return ordered.map(({ rank: _rank, ...view }) => view);
}

export type CompatibilityState = {
  tone: "ok" | "warning";
  title: string;
  detail: string;
};

/**
 * Rule D: PASS gets the reassurance; every other value, including a missing or
 * unknown string, gets a warning panel that names what the engine returned.
 */
export function compatibilityOf(
  status: string | null | undefined,
  count: number,
): CompatibilityState {
  if (status === "PASS") {
    return {
      tone: "ok",
      title: "Aucune incompatibilité détectée",
      detail: `Contrôle effectué sur les ${count} composants.`,
    };
  }

  return {
    tone: "warning",
    title: "Compatibilité à vérifier",
    detail: `État renvoyé par le moteur : ${status ?? "inconnu"}. Vérifiez les composants avant l'achat.`,
  };
}

/**
 * Rule D: a null price is "Prix indisponible" and leaves every sum alone. A
 * group where no component carries a price has no total at all, so it returns
 * null instead of a misleading 0.
 */
export function sumPrices(components: BuildComponentView[]): number | null {
  let sum = 0;
  let priced = false;
  for (const component of components) {
    if (typeof component.price !== "number") continue;
    sum += component.price;
    priced = true;
  }
  return priced ? sum : null;
}

export function budgetStopsOf(values: unknown): {
  stops: number[];
  fallback: boolean;
} {
  const stops = Array.isArray(values)
    ? values.filter(
        (value): value is number =>
          typeof value === "number" && Number.isFinite(value) && value > 0,
      )
    : [];
  const unique = [...new Set(stops)].sort((a, b) => a - b);
  return unique.length > 0
    ? { stops: unique, fallback: false }
    : { stops: [...FALLBACK_BUDGET_STOPS], fallback: true };
}

export interface PresetLike {
  budget_amount: number;
  recommendation_id: string;
}

export function presetFor(
  presets: PresetLike[],
  amount: number,
): PresetLike | undefined {
  return presets.find((preset) => preset.budget_amount === amount);
}

/** The default stop: 10 000 when the ladder carries it, else the first. */
export function defaultStopIndex(stops: number[]): number {
  const preferred = stops.indexOf(10000);
  return preferred >= 0 ? preferred : 0;
}

export interface BudgetFigures {
  share: number | null;
  remaining: number | null;
}

/**
 * Rule B: used/remaining exist only when both the budget and the total are
 * numbers. A null budget omits both figures instead of painting a 0.
 */
export function budgetFigures(
  budget: number | null | undefined,
  total: number | null,
): BudgetFigures {
  if (
    typeof budget !== "number" ||
    !Number.isFinite(budget) ||
    budget <= 0 ||
    typeof total !== "number" ||
    !Number.isFinite(total)
  ) {
    return { share: null, remaining: null };
  }
  return {
    share: Math.round((total / budget) * 100),
    remaining: budget - total,
  };
}

export function buildForKey(
  builds: BuildView[],
  key: string | null,
): BuildView | undefined {
  if (key === null) return builds.find((build) => build.key === null) ?? builds[0];
  return builds.find((build) => build.key === key) ?? builds[0];
}

export function signedDelta(delta: number | null): string | null {
  if (delta === null) return null;
  return `${delta > 0 ? "+" : "−"}${Math.abs(delta)} MAD`;
}
