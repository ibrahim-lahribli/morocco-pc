"use client";

import { useState } from "react";

import { ActionBar } from "./action-bar";
import { AlternativeCard } from "./alternative-card";
import { BudgetCard } from "./budget-card";
import { HeadphonesGlyph } from "./glyphs";
import { ProposalCard } from "./proposal-card";
import { StepBody } from "./step-body";
import { BUDGET_STOPS, DEFAULT_BUDGET_INDEX } from "@/lib/budget";
import { formatMad } from "@/lib/format";
import {
  ALTERNATIVES,
  CHOICE_LABEL,
  CHOICE_TOTAL,
  type ChoiceId,
} from "@/lib/proposal";

/**
 * Step 2's content: the budget, and what that budget buys.
 *
 * Two pieces of local presentation state: the budget stop, and which build is
 * chosen out of the proposal and its alternatives. Choosing one moves the
 * action bar's total and name; the proposal card keeps stating the proposal
 * either way, because that is what it is.
 *
 * The proposal and the alternatives form one radio group — the design draws
 * empty radio circles on the alternatives, so they have to be real controls
 * rather than decoration.
 */
export function Step2Content() {
  const [index, setIndex] = useState(DEFAULT_BUDGET_INDEX);
  const [choice, setChoice] = useState<ChoiceId>("proposal");
  const amount = BUDGET_STOPS[index];

  return (
    <>
      <StepBody>
        <BudgetCard amount={amount} index={index} onChange={setIndex} />

        <p
          data-testid="budget-result"
          className="mt-5 text-[13px] text-ink-muted lg:text-[14px]"
        >
          Résultat pour{" "}
          <span className="font-bold text-ink">{formatMad(amount)} MAD</span>
        </p>

        <fieldset className="mt-5">
          <legend className="sr-only">Votre configuration</legend>

          <div className="lg:grid lg:grid-cols-[1.42fr_1fr] lg:items-start lg:gap-4">
            <ProposalCard
              checked={choice === "proposal"}
              onSelect={() => setChoice("proposal")}
            />

            <div className="mt-5 lg:mt-0">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-[14.5px] font-bold text-ink lg:text-[16px]">
                  Alternatives
                </h2>
                <p className="text-[11.5px] text-ink-muted">
                  {ALTERNATIVES.length} options · dans votre budget
                </p>
              </div>

              <div className="mt-2.5 flex flex-col gap-2.5">
                {ALTERNATIVES.map((alternative) => (
                  <AlternativeCard
                    key={alternative.id}
                    alternative={alternative}
                    checked={choice === alternative.id}
                    onSelect={() => setChoice(alternative.id)}
                  />
                ))}
              </div>

              <p className="mt-2.5 flex items-start gap-1.5 text-[11px] text-ink-muted">
                <HeadphonesGlyph className="mt-px size-3.5 shrink-0" />
                Seuls les composants qui changent sont affichés.
              </p>
            </div>
          </div>
        </fieldset>
      </StepBody>

      <ActionBar
        back={{ href: "/etape/1", label: "Besoin" }}
        label="Votre choix"
        value={`${formatMad(CHOICE_TOTAL[choice])} MAD · ${CHOICE_LABEL[choice]}`}
        nextHref="/etape/3"
        nextLabel="Voir ma configuration"
      />
    </>
  );
}
