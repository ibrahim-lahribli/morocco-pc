import type { ReactNode } from "react";

/**
 * The step's content column: the page container, plus the desktop pull that
 * makes the first card straddle the hero's bottom edge the way the design draws
 * it. Shared by every step rather than repeated per screen.
 */
export function StepBody({ children }: { children: ReactNode }) {
  return (
    <section className="container-imp relative z-10 pt-2 lg:-mt-20 lg:pt-0">
      {children}
    </section>
  );
}
