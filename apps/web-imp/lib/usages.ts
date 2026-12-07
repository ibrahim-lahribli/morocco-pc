/**
 * Step 1's three usage options — static fixtures, not catalogue data.
 *
 * The `priceFrom` figures are the design's own placeholders. They are always
 * rendered next to "Dès" and inside a screen that also carries "Prix indicatifs
 * en MAD", so no figure is ever presented as a current market price.
 *
 * A record keyed by `UsageId` makes `USAGES[selectedId]` total: there is no
 * lookup that can fail, so the screen needs no fallback branch.
 */
export type UsageId = "gaming" | "studies" | "creation";

export interface Usage {
  readonly id: UsageId;
  readonly title: string;
  /**
   * Three examples of what the usage runs, on one line at every width — the
   * mobile card gives it 226 px, so the names stay short on purpose.
   */
  readonly lead: string;
  readonly description: string;
  /** Placeholder "from" budget, in MAD. */
  readonly priceFrom: number;
}

export const USAGES: Record<UsageId, Usage> = {
  gaming: {
    id: "gaming",
    title: "Jeux vidéo",
    lead: "FIFA, GTA V, Valorant",
    description: "Pour profiter de vos jeux préférés.",
    priceFrom: 5800,
  },
  studies: {
    id: "studies",
    title: "Études & bureautique",
    lead: "Cours, internet, Office",
    description: "Pour les études, le quotidien et les tâches de bureau.",
    priceFrom: 3810,
  },
  creation: {
    id: "creation",
    title: "Création & travail intensif",
    lead: "Photoshop, Blender, Premiere Pro",
    description: "Pour les activités professionnelles et les usages exigeants.",
    priceFrom: 9870,
  },
};

/** Display order; the first entry is the default selection. */
export const USAGE_LIST: readonly Usage[] = [
  USAGES.gaming,
  USAGES.studies,
  USAGES.creation,
];
