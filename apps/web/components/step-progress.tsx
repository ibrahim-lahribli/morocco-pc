import { STEP_LIST, type StepId } from "@/lib/steps";

/**
 * Progress presentation. Two shapes, one state rule:
 *
 * - `StepProgress` — the labelled stepper (≥ 1024).
 * - `StepBars` — the three segments, part of the brand block on mobile.
 *
 * They are separate components rather than one component returning both,
 * because a caller that must place a single component twice to get one widget
 * is a trap: the header renders each exactly once, and the mobile "Étape n/3"
 * label next to the bars is real text, so nothing is announced twice.
 *
 * Neither owns wizard state or navigates: no link, no <nav>.
 */
type StepState = "done" | "current" | "upcoming";

export function stateOf(id: StepId, current: StepId): StepState {
  if (id === current) return "current";
  return id < current ? "done" : "upcoming";
}

export function StepProgress({ current }: { current: StepId }) {
  return (
    <ol className="hidden items-center lg:flex" aria-label="Progression">
      {STEP_LIST.map((step, index) => {
        const state = stateOf(step.id, current);

        return (
          <li
            key={step.id}
            className="flex items-center"
            aria-current={state === "current" ? "step" : undefined}
          >
            <span
              className={[
                "flex size-6 items-center justify-center rounded-full text-[12px] font-semibold",
                state === "current" && "bg-aqua text-navy",
                state === "done" && "border border-aqua/60 text-aqua",
                state === "upcoming" &&
                  "border border-ink-inverse/25 text-ink-inverse/60",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {step.id}
            </span>
            <span
              className={[
                "ms-2 text-[13px]",
                state === "current"
                  ? "font-semibold text-ink-inverse"
                  : "text-ink-inverse-muted",
              ].join(" ")}
            >
              {step.label}
            </span>
            {index < STEP_LIST.length - 1 ? (
              <span
                aria-hidden="true"
                className="mx-3 h-px w-10 bg-ink-inverse/20"
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export function StepBars({ current }: { current: StepId }) {
  return (
    <div className="flex gap-2 lg:hidden" aria-hidden="true">
      {STEP_LIST.map((step) => (
        <span
          key={step.id}
          className={[
            "h-1.5 flex-1 rounded-full",
            stateOf(step.id, current) === "upcoming"
              ? "bg-ink-inverse/15"
              : "bg-aqua",
          ].join(" ")}
        />
      ))}
    </div>
  );
}
