import { StepBars, StepProgress } from "./step-progress";
import type { StepId } from "@/lib/steps";

/**
 * The shared brand bar. Not a <nav>: nothing here navigates yet, and the brand
 * is a <span> rather than a link, so the page keeps exactly one <h1> and zero
 * <nav> elements until a real destination exists.
 *
 * The mobile "Étape n/3" label is the accessible progress statement; the bars
 * below it are decorative.
 */
export function SiteHeader({ current }: { current: StepId }) {
  return (
    <header className="on-dark bg-navy">
      <div className="container-imp flex h-14 items-center justify-between gap-4 lg:h-[72px]">
        <span className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex size-8 items-center justify-center rounded-[10px] bg-teal-deep lg:size-10 lg:rounded-[11px]"
          >
            <svg viewBox="0 0 24 24" className="size-[17px] lg:size-5">
              <circle
                cx="12"
                cy="12"
                r="6.5"
                fill="none"
                stroke="var(--color-coral)"
                strokeWidth="2.5"
              />
              <circle
                cx="12"
                cy="12"
                r="2"
                fill="none"
                stroke="var(--color-aqua)"
                strokeWidth="2"
              />
            </svg>
          </span>
          <span className="text-[17px] font-bold tracking-[-0.01em] text-ink-inverse lg:text-[19px]">
            Morocco-PC
          </span>
        </span>

        <span className="text-[13px] text-ink-inverse-muted lg:hidden">
          Étape {current}/3
        </span>

        <StepProgress current={current} />
      </div>

      <div className="container-imp pb-3 lg:hidden">
        <StepBars current={current} />
      </div>
    </header>
  );
}
