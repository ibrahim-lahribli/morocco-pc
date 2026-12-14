"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

import { ActionBar } from "./action-bar";
import { ApiAlert } from "./api-alert";
import { BudgetCard } from "./budget-card";
import { BuildCard } from "./build-card";
import { BuildTabs } from "./build-tabs";
import { StepBody } from "./step-body";
import {
  createRecommendation,
  getPresets,
  getRecommendation,
  type Presets,
  type Recommendation,
} from "@/lib/api/client";
import { ApiError, type ApiFailure } from "@/lib/api/errors";
import {
  budgetStopsOf,
  defaultStopIndex,
  normalizeBuilds,
  presetFor,
  type BuildView,
  type PresetLike,
} from "@/lib/api/views";
import { COPY, FALLBACK_BUDGET_STOPS } from "@/lib/constants";

/**
 * Step 2: budget ladder from /v1/presets, then either the preset's stored
 * recommendation (GET) or a fresh one (POST, debounced). Cross-step state lives
 * in the URL: `?use_case=GAMING`.
 *
 * One POST is spent per unchanged budget: the effect waits 400 ms, so dragging
 * the slider does not fire a request per stop. A 429 disables the retry until
 * its countdown ends; nothing retries on its own.
 */
const CURRENCY = "MAD";
const DEBOUNCE_MS = 400;
const WAKE_MS = 10_000;

export function Step2Content() {
  const params = useSearchParams();
  const useCase = params.get("use_case") ?? "GAMING";

  const [stops, setStops] = useState<number[]>([...FALLBACK_BUDGET_STOPS]);
  const [stopsFallback, setStopsFallback] = useState(false);
  const [presets, setPresets] = useState<PresetLike[]>([]);
  const [stale, setStale] = useState(false);
  const [index, setIndex] = useState(0);

  const [recommendation, setRecommendation] = useState<Recommendation | null>(
    null,
  );
  const [builds, setBuilds] = useState<BuildView[]>([]);
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(true);
  const [waking, setWaking] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [retryKey, setRetryKey] = useState(0);
  const [presetsReady, setPresetsReady] = useState(false);

  const applyPresets = useCallback((data: Presets) => {
    const ladder = budgetStopsOf(data.budget_stops);
    setStops(ladder.stops);
    setStopsFallback(ladder.fallback);
    setPresets(data.presets);
    setStale(data.stale === true);
    setIndex((current) =>
      current < ladder.stops.length ? current : defaultStopIndex(ladder.stops),
    );
    setPresetsReady(true);
  }, []);

  useEffect(() => {
    let active = true;
    setPresetsReady(false);
    setFailure(null);
    getPresets(useCase, CURRENCY)
      .then((data) => {
        if (!active) return;
        applyPresets(data);
        setIndex(defaultStopIndex(budgetStopsOf(data.budget_stops).stops));
      })
      .catch((error) => {
        if (!active) return;
        const apiError =
          error instanceof ApiError
            ? error.failure
            : { kind: "network" as const, message: "Serveur injoignable.", details: [] };
        setFailure(apiError);
        setStopsFallback(true);
        setPresetsReady(true);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [useCase, retryKey, applyPresets]);

  const amount = stops[index] ?? stops[0];

  useEffect(() => {
    if (!presetsReady) return;

    let active = true;
    const controller = new AbortController();
    const wake = setTimeout(() => {
      if (active) setWaking(true);
    }, WAKE_MS);

    setLoading(true);
    setWaking(false);
    setFailure(null);

    const run = async () => {
      try {
        const preset = presetFor(presets, amount);
        const data = preset
          ? await getRecommendation(preset.recommendation_id)
          : await createRecommendation({
              budget_amount: amount,
              currency: CURRENCY,
              use_case: useCase,
            });
        if (!active) return;

        const next = normalizeBuilds(data.builds);
        setRecommendation(data);
        setBuilds(next);
        setSelected((current) => {
          const previous = builds[current]?.key ?? null;
          const found = next.findIndex((build) => build.key === previous);
          return found >= 0 ? found : 0;
        });
      } catch (error) {
        if (!active) return;
        const apiError =
          error instanceof ApiError
            ? error.failure
            : { kind: "network" as const, message: "Serveur injoignable.", details: [] };
        setFailure(apiError);
        if (apiError.kind === "rate-limited") {
          setCountdown(apiError.retryAfter ?? 60);
        }
      } finally {
        if (active) {
          setLoading(false);
          setWaking(false);
        }
      }
    };

    const timer = setTimeout(run, presetFor(presets, amount) ? 0 : DEBOUNCE_MS);

    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
      clearTimeout(wake);
    };
    // `builds` is read only to preserve the selected key, not as an input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetsReady, presets, amount, useCase, retryKey]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => setCountdown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  const build = builds[selected];
  const budget =
    typeof recommendation?.budget_amount === "number"
      ? recommendation.budget_amount
      : null;
  const nextHref =
    recommendation && build
      ? `/etape/3?rec=${encodeURIComponent(recommendation.id)}&strategy=${encodeURIComponent(build.key ?? "")}`
      : "/etape/3";
  const retry = () => setRetryKey((key) => key + 1);

  const tabs = useMemo(() => builds, [builds]);

  return (
    <>
      <StepBody>
        <BudgetCard
          amount={amount}
          stops={stops}
          index={index}
          onChange={setIndex}
          fallback={stopsFallback}
        />

        {stale ? (
          <p
            data-testid="stale-notice"
            className="mt-3 rounded-[10px] bg-surface-2 px-3 py-2 text-[11.5px] text-ink"
          >
            {COPY.staleNotice}
          </p>
        ) : null}

        <div className="mt-5">
          {failure ? (
            <ApiAlert failure={failure} countdown={countdown} onRetry={retry} />
          ) : loading && builds.length === 0 ? (
            <div
              data-testid="build-loading"
              className="rounded-[16px] border border-surface-2 bg-card p-6 text-[13px] text-ink-muted"
            >
              <p>{waking ? COPY.waking : COPY.loading}</p>
            </div>
          ) : builds.length === 0 ? (
            <div
              data-testid="build-empty"
              className="rounded-[16px] border border-surface-2 bg-card p-6"
            >
              <p className="text-[14px] font-bold text-ink">{COPY.noBuilds}</p>
              <p className="mt-1 text-[12.5px] text-ink-muted">
                {COPY.raiseBudget}
              </p>
            </div>
          ) : (
            <>
              {loading ? (
                <p
                  data-testid="build-refreshing"
                  className="mb-2 text-[11.5px] text-ink-muted"
                >
                  Mise à jour…
                </p>
              ) : null}
              <BuildTabs
                builds={tabs}
                selected={selected}
                onSelect={setSelected}
              >
                {build ? (
                  <BuildCard
                    build={build}
                    budget={budget}
                    disclaimer={recommendation?.disclaimer ?? "Prix indicatifs."}
                  />
                ) : null}
              </BuildTabs>
            </>
          )}
        </div>
      </StepBody>

      <ActionBar
        back={{ href: "/etape/1", label: "Besoin" }}
        label="Votre choix"
        value={build?.shortLabel ?? "—"}
        valueWide={build?.label}
        amount={build?.total ?? undefined}
        nextHref={nextHref}
        nextLabel="Voir ma configuration"
        nextDisabled={!recommendation || !build}
      />
    </>
  );
}
