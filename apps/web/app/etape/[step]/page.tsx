import { Suspense } from "react";
import { notFound } from "next/navigation";

import { Hero } from "@/components/hero";
import { SiteHeader } from "@/components/site-header";
import { Step1Content } from "@/components/step1-content";
import { Step2Content } from "@/components/step2-content";
import { Step3Content } from "@/components/step3-content";
import { STEP_IDS, STEPS, isStepId, type StepId } from "@/lib/steps";

export function generateStaticParams() {
  return STEP_IDS.map((step) => ({ step: String(step) }));
}

export const dynamicParams = false;

function parseStep(value: string): StepId {
  const parsed = Number(value);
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
        className={meta.id === 1 || meta.id === 2 ? "has-action-bar" : undefined}
      >
        {meta.id !== 3 && <Hero meta={meta} />}
        {meta.id === 1 && <Step1Content />}
        {meta.id === 2 && (
          <Suspense fallback={<p className="container-imp py-8">Chargement…</p>}>
            <Step2Content />
          </Suspense>
        )}
        {meta.id === 3 && (
          <Suspense fallback={<p className="container-imp py-8">Chargement…</p>}>
            <Step3Content />
          </Suspense>
        )}
      </main>
    </>
  );
}
