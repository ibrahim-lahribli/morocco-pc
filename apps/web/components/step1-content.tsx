"use client";

import { useEffect, useState } from "react";

import { ActionBar } from "./action-bar";
import { OptionCard } from "./option-card";
import { OptionGroup } from "./option-group";
import { StepBody } from "./step-body";
import { TrustChips } from "./trust-chips";
import { getMetaOptions } from "@/lib/api/client";
import { USAGE_LIST, USAGES, type UsageId } from "@/lib/usages";

/**
 * Step 1: the usage options, validated against /v1/meta/options. The chosen
 * value travels in the URL, which is where cross-step state now lives.
 */
export function Step1Content() {
  const [selectedId, setSelectedId] = useState<UsageId>(USAGE_LIST[0].id);
  const [served, setServed] = useState<Set<string> | null>(null);

  useEffect(() => {
    let active = true;
    getMetaOptions()
      .then((options) => {
        if (!active) return;
        setServed(new Set(options.use_cases.map((item) => String(item.value))));
      })
      .catch(() => {
        // The validated list is a refinement: a metadata failure must not
        // block the step, so every card stays selectable.
        if (active) setServed(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const selected = USAGES[selectedId];

  return (
    <>
      <StepBody>
        <OptionGroup legend="Votre usage">
          <div className="flex flex-col gap-3 lg:grid lg:grid-cols-3 lg:gap-5">
            {USAGE_LIST.map((usage) => {
              const disabled = served !== null && !served.has(usage.useCase);
              return (
                <OptionCard
                  key={usage.id}
                  usage={usage}
                  name="usage"
                  checked={usage.id === selectedId}
                  disabled={disabled}
                  onSelect={() => setSelectedId(usage.id)}
                />
              );
            })}
          </div>
        </OptionGroup>

        <TrustChips className="mt-4 lg:mt-6" />
      </StepBody>

      <ActionBar
        label="Votre usage"
        value={selected.title}
        nextHref={`/etape/2?use_case=${encodeURIComponent(selected.useCase)}`}
      />
    </>
  );
}
