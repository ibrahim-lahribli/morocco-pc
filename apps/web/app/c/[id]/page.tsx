import type { Metadata } from "next";
import { Suspense } from "react";

import { SiteHeader } from "@/components/site-header";
import { Step3Content } from "@/components/step3-content";

export const metadata: Metadata = {
  title: "Configuration partagée — Morocco-PC",
};

export default async function SharedConfigurationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <>
      <SiteHeader current={3} />
      <main id="main" className="has-action-bar">
        <Suspense fallback={<p className="container-imp py-8">Chargement…</p>}>
          <Step3Content shareId={id} />
        </Suspense>
      </main>
    </>
  );
}
