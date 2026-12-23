import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { SiteHeader } from "@/components/site-header";
import { Step3Content } from "@/components/step3-content";
import { getSharedRecommendation } from "@/lib/api/server-recommendation";

export const metadata: Metadata = {
  title: "Configuration partagée — Morocco-PC",
};

/**
 * The route answers with the upstream's own verdict, so it must not be rendered
 * from a build-time snapshot: `API_BASE_URL` is read per request and an unknown
 * id has to be a real 404.
 */
export const dynamic = "force-dynamic";

export default async function SharedConfigurationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const result = await getSharedRecommendation(id);

  // Only an upstream 404 means "no such configuration". Every other failure
  // throws, and the error boundary renders it as a failure, never as absent.
  if (result.status === "not-found") notFound();

  return (
    <>
      <SiteHeader current={3} />
      <main id="main" className="has-action-bar">
        <Suspense fallback={<p className="container-imp py-8">Chargement…</p>}>
          <Step3Content key={id} shareId={id} initialData={result.data} />
        </Suspense>
      </main>
    </>
  );
}
