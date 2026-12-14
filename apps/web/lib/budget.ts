/**
 * The budget ladder for step 2.
 *
 * Six equal stops, exactly as the design draws them: the marks and labels are
 * evenly spaced, so the slider is index-based (`0…5`) rather than proportional
 * to the amounts. That is also why the stepper moves one stop at a time.
 *
 * These are presentation fixtures, not offer data.
 */
export const BUDGET_STOPS = [6000, 8000, 10000, 12000, 15000, 20000] as const;

export const BUDGET_LAST_INDEX = BUDGET_STOPS.length - 1;

/** The design's selected stop: 10 000 MAD. */
export const DEFAULT_BUDGET_INDEX = 2;
