/**
 * Step 1's three usage options. They are the interface's own vocabulary, not
 * catalogue data: `useCase` is the value the API expects, and the card is
 * disabled when /v1/meta/options does not serve that value.
 */
import { USAGE_TO_USE_CASE, type UsageId } from "./constants.ts";

export type { UsageId };

export interface Usage {
  readonly id: UsageId;
  readonly title: string;
  /** Three examples of what the usage runs, on one line at every width. */
  readonly lead: string;
  readonly description: string;
  readonly useCase: string;
}

export const USAGES: Record<UsageId, Usage> = {
  gaming: {
    id: "gaming",
    title: "Jeux vidéo",
    lead: "FIFA, GTA V, Valorant",
    description: "Pour profiter de vos jeux préférés.",
    useCase: USAGE_TO_USE_CASE.gaming,
  },
  studies: {
    id: "studies",
    title: "Études & bureautique",
    lead: "Cours, internet, Office",
    description: "Pour les études, le quotidien et les tâches de bureau.",
    useCase: USAGE_TO_USE_CASE.studies,
  },
  creation: {
    id: "creation",
    title: "Création & travail intensif",
    lead: "Photoshop, Blender, Premiere Pro",
    description: "Pour les activités professionnelles et les usages exigeants.",
    useCase: USAGE_TO_USE_CASE.creation,
  },
};

export const USAGE_LIST: readonly Usage[] = [
  USAGES.gaming,
  USAGES.studies,
  USAGES.creation,
];
