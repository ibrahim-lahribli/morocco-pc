import type { ReactNode } from "react";

import { Motif } from "./motif";
import type { StepMeta } from "@/lib/steps";

/**
 * The shared dark hero. It takes the step's own metadata object rather than
 * three loose strings, so a caller cannot pass a question from one step and a
 * subtitle from another.
 *
 * `context` is whatever the step needs to show beside its question — step 2
 * puts the chosen usage there. It sits under the subtitle on mobile and is
 * pinned to the inline end of the hero at 1024, as the design draws both.
 *
 * The motif is anchored to the inline end and cropped by this section's own
 * overflow — intentional for the outer diamonds, never for the clay circle.
 * `e2e/frame.spec.ts` asserts the circle's painted box from 360 px up.
 */
export function Hero({
  meta,
  context,
}: {
  meta: StepMeta;
  context?: ReactNode;
}) {
  return (
    <section
      data-testid="hero"
      className="on-dark relative isolate overflow-hidden bg-navy"
    >
      <Motif className="pointer-events-none absolute top-1/2 -z-10 size-[340px] -translate-y-1/2 end-[-95px] lg:size-[560px] lg:end-[-100px]" />

      <div className="container-imp relative pb-2.5 pt-5 lg:pb-28 lg:pt-14">
        <p className="text-[12px] font-semibold tracking-[0.01em] text-aqua">
          Étape {meta.id} sur 3
        </p>
        <h1 className="mt-1 max-w-[19ch] text-[clamp(27px,7.7vw,40px)] font-bold leading-[1.12] tracking-[-0.02em] text-ink-inverse lg:mt-1.5 lg:leading-[1.18]">
          {meta.question}
        </h1>
        {meta.subtitle ? (
          <p className="mt-1.5 max-w-[52ch] text-[13px] leading-[1.45] text-ink-inverse-muted lg:mt-3 lg:text-[14px]">
            {meta.subtitle}
          </p>
        ) : null}
        {context ? (
          <div className="mt-3 lg:absolute lg:end-6 lg:top-14">{context}</div>
        ) : null}
      </div>
    </section>
  );
}
