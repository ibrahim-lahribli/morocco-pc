"use client";

import { useState } from "react";

import { ActionBar } from "./action-bar";
import { OptionCard } from "./option-card";
import { OptionGroup } from "./option-group";
import { StepBody } from "./step-body";
import { TrustChips } from "./trust-chips";
import { USAGE_LIST, USAGES, type UsageId } from "@/lib/usages";

/**
 * Step 1's content: the three usage options, the trust chips, and the sticky
 * action bar that echoes the choice.
 *
 * The selected usage is local presentation state — which card is highlighted —
 * not wizard state: nothing is submitted, stored or navigated with, and the
 * wizard's own state arrives with the flow in a later phase.
 *
 * The first option is selected on load, as in the design, so the bar always has
 * something to summarise instead of an empty slot.
 */
export function Step1Content() {
  const [selectedId, setSelectedId] = useState<UsageId>(USAGE_LIST[0].id);

  return (
    <>
      <StepBody>
        <OptionGroup legend="Votre usage">
          <div className="flex flex-col gap-3 lg:grid lg:grid-cols-3 lg:gap-5">
            {USAGE_LIST.map((usage) => (
              <OptionCard
                key={usage.id}
                usage={usage}
                name="usage"
                checked={usage.id === selectedId}
                onSelect={() => setSelectedId(usage.id)}
              />
            ))}
          </div>
        </OptionGroup>

        <TrustChips className="mt-4 lg:mt-6" />
      </StepBody>

      <ActionBar
        label="Votre usage"
        value={USAGES[selectedId].title}
        priceFrom={USAGES[selectedId].priceFrom}
        nextHref="/etape/2"
      />
    </>
  );
}
