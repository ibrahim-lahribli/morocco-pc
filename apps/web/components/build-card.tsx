"use client";

import { useState } from "react";

import { ComponentGlyph } from "./component-glyph";
import { CheckGlyph, InfoGlyph } from "./glyphs";
import { formatMad } from "@/lib/format";
import {
  budgetFigures,
  compatibilityOf,
  type BuildView,
} from "@/lib/api/views";

/**
 * The selected build. Everything shown is the `BuildView` it is passed: the
 * tab strip is the control, so there is no radio here.
 *
 * The four headline rows are the first four components the API returned; the
 * rest are a real disclosure whose count is `components.length`. A component
 * without a price reads "Prix indisponible" and is left out of the sum.
 */
export function BuildCard({
  build,
  budget,
  disclaimer,
}: {
  build: BuildView;
  budget: number | null;
  disclaimer: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const panelId = "build-remaining-components";

  const headline = build.components.slice(0, 4);
  const remaining = build.components.slice(4);
  const figures = budgetFigures(budget, build.total);
  const compatibility = compatibilityOf(build.compatibility, build.count);

  return (
    <div
      data-strategy={build.key ?? "neutral"}
      data-testid="build-card"
      className="on-dark rounded-[16px] border border-transparent bg-navy p-4 lg:p-5"
    >
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-[12.5px] font-semibold text-ink-inverse-muted">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-aqua" />
          {build.label}
        </span>

        {build.recommended ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-coral px-2.5 py-1 text-[11px] font-semibold text-navy">
            <CheckGlyph className="size-3" />
            Recommandée
          </span>
        ) : null}
      </div>

      <p className="mt-2 text-[12px] text-ink-inverse-muted">{build.description}</p>

      <div className="mt-3 flex items-end justify-between gap-4">
        <div>
          <p className="text-[12px] text-ink-inverse-muted">Total estimé</p>
          <p className="mt-1 flex items-baseline gap-1.5">
            <span
              data-testid="build-total"
              className="text-[38px] font-bold leading-none tracking-[-0.02em] tabular-nums text-ink-inverse lg:text-[44px]"
            >
              {build.total === null ? "Prix indisponible" : formatMad(build.total)}
            </span>
            {build.total !== null ? (
              <span className="text-[14px] font-semibold text-ink-inverse-muted">
                MAD
              </span>
            ) : null}
          </p>
        </div>

        {figures.share !== null && figures.remaining !== null ? (
          <div className="w-[9.5rem] shrink-0 text-end lg:w-56">
            <p className="text-[12.5px] text-ink-inverse-muted">
              <span data-testid="build-share" className="font-bold text-aqua">
                {figures.share} %
              </span>{" "}
              du budget
            </p>
            <div
              aria-hidden="true"
              className="mt-1.5 h-1.5 rounded-full bg-ink-inverse/15"
            >
              <div
                className="h-1.5 rounded-full bg-aqua"
                style={{ width: `${Math.min(figures.share, 100)}%` }}
              />
            </div>
            <p
              data-testid="build-remaining"
              className="mt-1.5 text-[11.5px] text-ink-inverse-muted"
            >
              Reste {formatMad(figures.remaining)} MAD
            </p>
          </div>
        ) : null}
      </div>

      <ul className="mt-4 grid grid-cols-2 gap-2">
        {headline.map((component) => (
          <li
            key={component.role}
            data-testid="build-component"
            className="flex items-center gap-2 rounded-[10px] bg-teal-deep px-2.5 py-2"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-teal text-aqua">
              <ComponentGlyph role={component.role} className="size-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[10px] leading-tight text-ink-inverse-muted">
                {component.label}
              </span>
              <span className="mt-0.5 block text-[12px] font-semibold leading-tight text-ink-inverse">
                {component.name}
              </span>
            </span>
          </li>
        ))}
      </ul>

      {remaining.length > 0 ? (
        <>
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
            aria-controls={panelId}
            className="mt-2 flex w-full items-center gap-2 rounded-[10px] border border-dashed border-ink-inverse/25 px-2.5 py-2.5 text-[12px] text-ink-inverse-muted"
          >
            <span aria-hidden="true" className="text-[15px] leading-none">
              {expanded ? "−" : "+"}
            </span>
            <span className="font-semibold text-ink-inverse">
              {remaining.length} autres composants
            </span>
          </button>

          {expanded ? (
            <ul id={panelId} className="mt-2 flex flex-col gap-1.5">
              {remaining.map((component) => (
                <li
                  key={component.role}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[8px] bg-teal-deep px-2.5 py-2"
                >
                  <ComponentGlyph
                    role={component.role}
                    className="size-3.5 shrink-0 text-aqua"
                  />
                  <span className="text-[11px] text-ink-inverse-muted">
                    {component.label}
                  </span>
                  <span className="ms-auto text-[12px] font-semibold text-ink-inverse">
                    {component.name}
                  </span>
                  <span className="text-[11.5px] tabular-nums text-ink-inverse-muted">
                    {component.price === null
                      ? "Prix indisponible"
                      : `${formatMad(component.price)} MAD`}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span
          data-testid="build-compatibility"
          className={[
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11.5px] font-semibold",
            compatibility.tone === "ok"
              ? "bg-teal-deep text-ink-inverse"
              : "bg-coral text-navy",
          ].join(" ")}
        >
          {compatibility.tone === "ok" ? (
            <span className="flex size-4 items-center justify-center rounded-full bg-aqua text-navy">
              <CheckGlyph className="size-2.5" />
            </span>
          ) : (
            <InfoGlyph className="size-3.5" />
          )}
          {compatibility.title}
        </span>
        <span
          data-testid="build-footer"
          className="text-[10.5px] text-ink-inverse-muted"
        >
          {disclaimer}
        </span>
      </div>
    </div>
  );
}
