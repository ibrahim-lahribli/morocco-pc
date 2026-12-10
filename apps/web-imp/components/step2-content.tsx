"use client";

import { useState } from "react";

import { ActionBar } from "./action-bar";
import { BudgetCard } from "./budget-card";
import { BuildCard } from "./build-card";
import { BuildTabs } from "./build-tabs";
import { StepBody } from "./step-body";
import { BUDGET_STOPS, DEFAULT_BUDGET_INDEX } from "@/lib/budget";
import { CHOICES, type ChoiceId } from "@/lib/proposal";

/**
 * Step 2's content: the budget, and the one build the selected tab names.
 *
 * Two pieces of local presentation state: the budget stop, and which of the
 * three configurations is selected. The selection moves the tab strip, the card
 * and the action bar together — it is one choice with three views of it, not
 * three controls that have to be kept in step.
 *
 * The budget and the build choice are deliberately independent here: the
 * proposal's figures are the design's fixtures, so dragging the slider does not
 * re-price the build. Wiring the two is the recommendation flow's job, not this
 * screen's.
 */
export function Step2Content() {
  const [index, setIndex] = useState(DEFAULT_BUDGET_INDEX);
  const [choice, setChoice] = useState<ChoiceId>("proposal");
  const amount = BUDGET_STOPS[index];
  const build = CHOICES[choice];

  return (
    <>
      <StepBody>
        <BudgetCard amount={amount} index={index} onChange={setIndex} />

        <BuildTabs className="mt-5" selected={choice} onSelect={setChoice}>
          <BuildCard build={build} />
        </BuildTabs>
      </StepBody>

      <ActionBar
        back={{ href: "/etape/1", label: "Besoin" }}
        label="Votre choix"
        value={build.tab}
        valueWide={build.title}
        amount={build.total}
        nextHref="/etape/3"
        nextLabel="Voir ma configuration"
      />
    </>
  );
}
