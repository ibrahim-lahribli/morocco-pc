"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

import { ApiAlert } from "./api-alert";
import { CompatibilityNote } from "./compatibility-note";
import { ComponentTable } from "./component-table";
import { ConfigurationHero } from "./configuration-hero";
import { ExcludedCard } from "./excluded-card";
import { SharePanel } from "./share-panel";
import { StepBody } from "./step-body";
import { RefreshGlyph } from "./glyphs";
import { SummaryCard } from "./summary-card";
import { getRecommendation, type Recommendation } from "@/lib/api/client";
import { ApiError, type ApiFailure } from "@/lib/api/errors";
import { buildForKey, normalizeBuilds } from "@/lib/api/views";
import { COPY } from "@/lib/constants";
import { formatGeneratedAt } from "@/lib/configuration";
import { STEPS } from "@/lib/steps";
import { USAGE_LIST } from "@/lib/usages";

/**
 * Step 3: fetch by recommendation id (URL `rec`, or the `/c/<id>` route), pick
 * the build named by `strategy`, and render it. No build is re-requested: a
 * share link is read-only and public.
 */
export function Step3Content({ shareId }: { shareId?: string }) {
  const params = useSearchParams();
  const id = shareId ?? params.get("rec");
  const strategy = params.get("strategy");

  const [data, setData] = useState<Recommendation | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (!id) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setFailure(null);
    getRecommendation(id)
      .then((response) => {
        if (active) setData(response);
      })
      .catch((error) => {
        if (!active) return;
        setFailure(
          error instanceof ApiError
            ? error.failure
            : { kind: "network", message: "Serveur injoignable.", details: [] },
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, retryKey]);

  const builds = useMemo(
    () => (data ? normalizeBuilds(data.builds) : []),
    [data],
  );
  const build = buildForKey(builds, strategy ?? null) ?? null;
  const budget =
    typeof data?.budget_amount === "number" ? data.budget_amount : null;
  const usage =
    USAGE_LIST.find((item) => item.useCase === data?.use_case) ?? null;

  return (
    <>
      <ConfigurationHero
        meta={STEPS[3]}
        build={build}
        budget={budget}
        useCaseLabel={usage?.title ?? data?.use_case ?? null}
        generatedAt={formatGeneratedAt(data?.generated_at ?? null)}
        disclaimer={data?.disclaimer ?? "Prix indicatifs."}
      />

      <StepBody>
        {!id ? (
          <div
            data-testid="missing-recommendation"
            className="rounded-[16px] border border-surface-2 bg-card p-6"
          >
            <p className="text-[14px] font-bold text-ink">
              Aucune configuration sélectionnée.
            </p>
            <Link
              href="/etape/2"
              className="mt-2 inline-block text-[12.5px] font-semibold text-teal underline"
            >
              Choisir un budget
            </Link>
          </div>
        ) : failure ? (
          <ApiAlert
            failure={failure}
            onRetry={() => setRetryKey((key) => key + 1)}
          />
        ) : loading ? (
          <p
            data-testid="configuration-loading"
            className="rounded-[16px] border border-surface-2 bg-card p-6 text-[13px] text-ink-muted"
          >
            {COPY.loading}
          </p>
        ) : !build ? (
          <div
            data-testid="no-build"
            className="rounded-[16px] border border-surface-2 bg-card p-6"
          >
            <p className="text-[14px] font-bold text-ink">{COPY.noBuilds}</p>
            <p className="mt-1 text-[12.5px] text-ink-muted">
              {COPY.raiseBudget}
            </p>
          </div>
        ) : (
          <div className="lg:mt-9 lg:grid lg:grid-cols-[712fr_344fr] lg:items-start lg:gap-6">
            <div className="flex flex-col gap-4">
              <SummaryCard build={build} budget={budget} />
              <ComponentTable build={build} />

              <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[269fr_419fr] lg:gap-5">
                <CompatibilityNote
                  status={build.compatibility}
                  count={build.count}
                />
                <ExcludedCard items={data?.not_included ?? []} />
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-3 lg:mt-0">
              <SharePanel id={data?.id ?? id} total={build.total} />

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
        )}

        <p className="mt-6 border-t border-border/70 pt-4 text-[11px] leading-[1.5] text-ink-muted lg:mt-8 lg:text-end">
          Prix indicatifs en MAD, hors livraison, susceptibles d&apos;évoluer. Le
          budget couvre uniquement les composants du PC.
        </p>
      </StepBody>
    </>
  );
}
