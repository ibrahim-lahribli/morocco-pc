import { notFound } from "next/navigation";

import { ConfigurationHero } from "@/components/configuration-hero";
import { Hero } from "@/components/hero";
import { SiteHeader } from "@/components/site-header";
import { Step1Content } from "@/components/step1-content";
import { Step2Content } from "@/components/step2-content";
import { Step3Content } from "@/components/step3-content";
import { UsageChip } from "@/components/usage-chip";
import { STEP_IDS, STEPS, isStepId, type StepId } from "@/lib/steps";

export function generateStaticParams() {
  return STEP_IDS.map((step) => ({ step: String(step) }));
}

export const dynamicParams = false;

function parseStep(value: string): StepId {
  const parsed = Number(value);
  // `notFound()` returns never, so this also narrows the type.
  if (!isStepId(parsed)) notFound();
  return parsed;
}

export default async function StepPage({
  params,
}: {
  params: Promise<{ step: string }>;
}) {
  const { step } = await params;
  const meta = STEPS[parseStep(step)];

  return (
    <>
      <SiteHeader current={meta.id} />
      <main
        id="main"
        // Only the steps that render a fixed action bar reserve its height: step
        // 3 ends the flow and has no bar, so reserving it would leave a dead gap.
        className={meta.id === 1 || meta.id === 2 ? "has-action-bar" : undefined}
      >
        {meta.id === 3 ? (
          <ConfigurationHero meta={meta} />
        ) : (
          <Hero
            meta={meta}
            // Step 2 builds for a usage, so it states which one and offers the
            // way back to change it.
            context={meta.id === 2 ? <UsageChip /> : undefined}
          />
        )}
        {meta.id === 1 && <Step1Content />}
        {meta.id === 2 && <Step2Content />}
        {meta.id === 3 && <Step3Content />}
      </main>
    </>
  );
}
