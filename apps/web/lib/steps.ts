/**
 * The three configurator steps, as static fixtures.
 *
 * Presentation only: nothing here is computed, fetched or recommended. A record
 * keyed by StepId makes lookup total — no `find`, no unreachable throw — and
 * `STEP_LIST` gives the ordered form the progress needs.
 */
export type StepId = 1 | 2 | 3;

export interface StepMeta {
  readonly id: StepId;
  /** Short label, used by the desktop stepper. */
  readonly label: string;
  /** The step's single <h1>. */
  readonly question: string;
  readonly subtitle: string;
}

export const STEP_IDS: readonly StepId[] = [1, 2, 3];

export const STEPS: Record<StepId, StepMeta> = {
  1: {
    id: 1,
    label: "Besoin",
    question: "De quoi avez-vous besoin ?",
    subtitle: "Choisissez l'utilisation principale de votre futur PC.",
  },
  2: {
    id: 2,
    label: "Budget",
    question: "Quel est votre budget ?",
    subtitle: "Une configuration adaptée à votre utilisation.",
  },
  3: {
    id: 3,
    label: "Votre configuration",
    question: "Votre configuration",
    subtitle: "",
  },
};

export const STEP_LIST: readonly StepMeta[] = STEP_IDS.map((id) => STEPS[id]);

export function isStepId(value: unknown): value is StepId {
  return value === 1 || value === 2 || value === 3;
}
