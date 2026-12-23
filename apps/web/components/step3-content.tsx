"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

import { ApiAlert } from "./api-alert";
import { CompatibilityNote } from "./compatibility-note";
import { ComponentComposition } from "./component-composition";
import { ConfigurationHero } from "./configuration-hero";
import { ExcludedCard } from "./excluded-card";
import { RefreshGlyph } from "./glyphs";
import { ShareBar } from "./share-bar";
import { ShareSheet } from "./share-sheet";
import { StepBody } from "./step-body";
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
 *
 * `/c/<id>` resolves the recommendation on the server and passes it as
 * `initialData`, so the shared page has content in its server HTML and the
 * browser does not fetch it twice. `seededFor` is what makes that skip survive a
 * StrictMode remount: a one-shot boolean would be reset with the state while the
 * ref persists, and the second effect run would fetch anyway.
 */
export function Step3Content({
  shareId,
  initialData,
}: {
  shareId?: string;
  initialData?: Recommendation;
}) {
  const params = useSearchParams();
  const id = shareId ?? params.get("rec");
  const strategy = params.get("strategy");

  const [data, setData] = useState<Recommendation | null>(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [shareOpen, setShareOpen] = useState(false);
  const seededFor = useRef<string | null>(initialData ? (id ?? null) : null);

  useEffect(() => {
    if (!id) {
      setLoading(false);
      return;
    }
    if (retryKey === 0 && seededFor.current === id) return;
    let active = true;
    setLoading(true);
    setFailure(null);
    getRecommendation(id)
      .then((response) => {
        if (active) setData(response);
      })
      .catch((error) => {
        if (!active) return;
        const apiError =
          error instanceof ApiError
            ? error.failure
            : { kind: "network" as const, message: "Serveur injoignable.", details: [] };
        setFailure(apiError);
        setRetryAt(
          apiError.kind === "rate-limited"
            ? Date.now() + (apiError.retryAfter ?? 60) * 1000
            : null,
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, retryKey]);

  /**
   * Countdown from a deadline rather than from repeated decrements: a background
   * tab throttles timers, and a wait counted down by ticks would still be
   * holding the retry when the server-side limit has long since lifted.
   */
  useEffect(() => {
    if (retryAt === null) {
      setCountdown(0);
      return;
    }
    const tick = () =>
      setCountdown(Math.max(0, Math.ceil((retryAt - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [retryAt]);

  const builds = useMemo(
    () => (data ? normalizeBuilds(data.builds) : []),
    [data],
  );
  const build = buildForKey(builds, strategy ?? null) ?? null;
  const budget =
    typeof data?.budget_amount === "number" ? data.budget_amount : null;
  const usage =
    USAGE_LIST.find((item) => item.useCase === data?.use_case) ?? null;
  const usageLabel = usage?.title ?? data?.use_case ?? null;

  return (
    <>
      <ConfigurationHero
        meta={STEPS[3]}
        build={build}
        budget={budget}
        useCaseLabel={usageLabel}
        generatedAt={formatGeneratedAt(data?.generated_at ?? null)}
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
            countdown={countdown}
            onRetry={() => {
              setRetryAt(null);
              setRetryKey((key) => key + 1);
            }}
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
          <div className="mx-auto flex max-w-[760px] flex-col gap-3 pt-1 lg:gap-4 lg:pt-2">
            <ComponentComposition build={build} />

            <CompatibilityNote
              status={build.compatibility}
              count={build.count}
            />

            <ExcludedCard items={data?.not_included ?? []} />

            <Link
              href="/etape/2"
              data-testid="retry-link"
              className="flex h-11 items-center justify-center gap-2 rounded-[12px] border border-surface-2 bg-card px-4 text-[12.5px] font-semibold text-ink"
            >
              <RefreshGlyph className="size-4 text-ink-muted" />
              Refaire avec un autre budget
            </Link>
          </div>
        )}

        <p
          data-testid="pricing-disclaimer"
          className="mt-5 border-t border-border/70 pt-3 text-[11px] leading-[1.5] text-ink-muted lg:mt-6 lg:text-end"
        >
          {data?.disclaimer ? `${data.disclaimer} ` : ""}
          Prix indicatifs en MAD, hors livraison, susceptibles d&apos;évoluer. Le
          budget couvre uniquement les composants du PC.
        </p>
      </StepBody>

      {build ? (
        <>
          <ShareBar
            total={build.total}
            open={shareOpen}
            onShare={() => setShareOpen(true)}
          />
          <ShareSheet
            open={shareOpen}
            onClose={() => setShareOpen(false)}
            id={data?.id ?? id ?? ""}
            total={build.total}
            usageLabel={usageLabel}
            budget={budget}
          />
        </>
      ) : null}
    </>
  );
}
