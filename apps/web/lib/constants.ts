/**
 * Every one-line string the new flow prints, in one place: strategy names and
 * descriptions, the usage-to-use_case map, and the component role labels.
 *
 * Strategy labels fall back to this map when the API sends no `strategy_label`.
 * The live labels currently match it exactly.
 */
export const STRATEGY_ORDER = ["BALANCED", "PERFORMANCE", "VALUE"] as const;

export type StrategyKey = (typeof STRATEGY_ORDER)[number];

export const STRATEGY_LABELS: Record<StrategyKey, string> = {
  BALANCED: "Équilibrée",
  PERFORMANCE: "Haut de gamme",
  VALUE: "Meilleur rapport qualité/prix",
};

/**
 * The bottom bar's compact names, keyed by strategy_key. The bar has ~140px at
 * 360px where the tabs do not, so VALUE is shortened here and nowhere else:
 * tabs, cards and step 3 keep STRATEGY_LABELS.
 */
export const STRATEGY_SHORT_LABELS: Record<StrategyKey, string> = {
  BALANCED: "Équilibrée",
  PERFORMANCE: "Haut de gamme",
  VALUE: "Qualité/prix",
};

export const STRATEGY_DESCRIPTIONS: Record<StrategyKey, string> = {
  BALANCED: "Le meilleur score global.",
  PERFORMANCE:
    "Le meilleur score parmi les configurations qui utilisent au moins 85 % du budget.",
  VALUE: "Le meilleur score par dirham dépensé.",
};

export const NEUTRAL_STRATEGY_LABEL = "Configuration proposée";
export const NEUTRAL_STRATEGY_DESCRIPTION =
  "Cette configuration ne porte pas de stratégie nommée.";

export const USAGE_TO_USE_CASE = {
  gaming: "GAMING",
  studies: "OFFICE",
  creation: "WORKSTATION",
} as const;

export type UsageId = keyof typeof USAGE_TO_USE_CASE;

export const ROLE_LABELS: Record<string, string> = {
  CPU: "Processeur",
  GPU: "Carte graphique",
  RAM: "Mémoire vive",
  SSD_BOOT: "Stockage système",
  SSD_SECONDARY: "Stockage secondaire",
  MOTHERBOARD: "Carte mère",
  PSU: "Alimentation",
  CASE: "Boîtier",
  CPU_COOLER: "Ventirad",
};

export const PERFORMANCE_ROLES = [
  "CPU",
  "GPU",
  "RAM",
  "SSD_BOOT",
  "SSD_SECONDARY",
] as const;

export const PLATFORM_ROLES = [
  "MOTHERBOARD",
  "PSU",
  "CASE",
  "CPU_COOLER",
] as const;

export const PERFORMANCE_GROUP_TITLE = "Performances";
export const PLATFORM_GROUP_TITLE = "Plateforme & boîtier";
export const OTHER_GROUP_TITLE = "Autres composants";

/** The fallback ladder when the API sends no usable `budget_stops`. */
export const FALLBACK_BUDGET_STOPS = [8000, 10000, 12000, 15000, 20000, 30000];

export const COPY = {
  loading: "Chargement des configurations…",
  waking: "Le serveur se réveille. La première réponse peut prendre une trentaine de secondes.",
  retry: "Réessayer",
  noBuilds: "Aucune configuration compatible à ce budget.",
  raiseBudget: "Essayez un budget plus élevé.",
  priceUnavailable: "Prix indisponible",
  noBudget: "Budget non communiqué",
  serviceUnavailable: "Service indisponible",
  staleNotice: "Ces configurations ont été calculées il y a un moment.",
  rateLimited: "Trop de demandes. Réessayez dans",
  seconds: " s",
  shareUnreadable: "Cette configuration est introuvable ou n'est plus disponible.",
} as const;
