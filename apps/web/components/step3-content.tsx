import Link from "next/link";

import { CompatibilityNote } from "./compatibility-note";
import { ComponentTable } from "./component-table";
import { ExcludedCard } from "./excluded-card";
import { SharePanel } from "./share-panel";
import { StepBody } from "./step-body";
import { RefreshGlyph } from "./glyphs";
import { SummaryCard } from "./summary-card";

/**
 * Step 3's content: the summary, the component table, the two notes, and the
 * share column.
 *
 * One DOM order serves both widths. The left stack (summary, table, the two
 * notes) comes first and the share column second, which is exactly how the
 * mobile design reads; at 1024 the same two stacks become the design's 712 /
 * 344 columns, with the notes side by side instead of stacked.
 *
 * There is no action bar on this step — the page is the end of the flow — so
 * `main` reserves no bar height.
 */
export function Step3Content() {
  return (
    <StepBody>
      {/* Step 3's card sits further down inside the shared pull than the
          earlier steps': the design overlaps the hero by ~44px here, so the
          grid gives 36px of the 80px pull back at 1024. */}
      <div className="lg:mt-9 lg:grid lg:grid-cols-[712fr_344fr] lg:items-start lg:gap-6">
        <div className="flex flex-col gap-4">
          <SummaryCard />
          <ComponentTable />

          <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[269fr_419fr] lg:gap-5">
            <CompatibilityNote />
            <ExcludedCard />
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-3 lg:mt-0">
          <SharePanel />

          <Link
            href="/etape/2"
            data-testid="retry-link"
            className="flex h-12 items-center justify-center gap-2 rounded-[12px] text-[12.5px] font-semibold text-ink lg:h-[46px] lg:border lg:border-surface-2 lg:bg-card"
          >
            <RefreshGlyph className="size-4 text-ink-muted" />
            Refaire avec un autre budget
          </Link>
        </div>
      </div>

      <p className="mt-6 border-t border-border/70 pt-4 text-[11px] leading-[1.5] text-ink-muted lg:mt-8 lg:text-end">
        Prix indicatifs en MAD, hors livraison, susceptibles d&apos;évoluer. Le
        budget couvre uniquement les composants du PC.
      </p>
    </StepBody>
  );
}
