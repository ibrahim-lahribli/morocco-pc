"use client";

import { useState } from "react";

import { ComponentGlyph } from "./component-glyph";
import { CheckGlyph } from "./glyphs";
import { formatMad } from "@/lib/format";
import { HEADLINE_COMPONENTS } from "@/lib/proposal";
import type { BuildComponent, ChoiceBuild } from "@/lib/proposal";

/**
 * The build the selected tab names: what the budget buys, drawn on the dark
 * surface the design uses for the recommended configuration.
 *
 * The card states no choice of its own — the tab strip above is the control, so
 * there is no radio here. Everything it displays is the `build` it is passed,
 * which is why the test ids say `build-*`: a card holding 9 640 MAD is the
 * Graphismes build, not the proposal, and a name that promised the proposal
 * would invite someone to correct the number rather than the selection.
 *
 * A row an alternative replaced carries an inset aqua ring. That is what the
 * alternatives' "seuls les composants qui changent sont affichés" note said by
 * only showing those rows, and it is the one piece of information the tabbed
 * layout would otherwise drop. The four headline components stay unpriced, as
 * the design draws them; the totals are derived from the rows in
 * `lib/proposal.ts` and pinned by `test/build-invariants.test.mjs`.
 *
 * The four remaining components are a real disclosure, not a decorative "+":
 * the button reports `aria-expanded` and the panel it opens is labelled by it.
 * It is shared across tabs rather than reset by them, so opening it once lets
 * you read the same four rows down the three builds.
 */
const HEADLINE_KINDS = new Set(
  HEADLINE_COMPONENTS.map((component) => component.kind),
);

const inHeadline = (component: BuildComponent) =>
  HEADLINE_KINDS.has(component.kind);

export function BuildCard({ build }: { build: ChoiceBuild }) {
  const [expanded, setExpanded] = useState(false);
  const panelId = "build-remaining-components";

  const headline = build.components.filter(inHeadline);
  const remaining = build.components.filter((component) => !inHeadline(component));

  return (
    <div
      data-choice={build.id}
      data-testid="build-card"
      className="on-dark rounded-[16px] border border-transparent bg-navy p-4 lg:p-5"
    >
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-[12.5px] font-semibold text-ink-inverse-muted">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-aqua" />
          {build.title}
        </span>

        <span className="inline-flex items-center gap-1 rounded-full bg-coral px-2.5 py-1 text-[11px] font-semibold text-navy">
          <CheckGlyph className="size-3" />
          Sélectionnée
        </span>
      </div>

      <div className="mt-3 flex items-end justify-between gap-4">
        <div>
          <p className="text-[12px] text-ink-inverse-muted">Total estimé</p>
          <p className="mt-1 flex items-baseline gap-1.5">
            <span
              data-testid="build-total"
              className="text-[38px] font-bold leading-none tracking-[-0.02em] tabular-nums text-ink-inverse lg:text-[44px]"
            >
              {formatMad(build.total)}
            </span>
            <span className="text-[14px] font-semibold text-ink-inverse-muted">
              MAD
            </span>
          </p>
        </div>

        <div className="w-[9.5rem] shrink-0 text-end lg:w-56">
          <p className="text-[12.5px] text-ink-inverse-muted">
            <span data-testid="build-share" className="font-bold text-aqua">
              {build.budgetShare} %
            </span>{" "}
            du budget
          </p>
          <div
            aria-hidden="true"
            className="mt-1.5 h-1.5 rounded-full bg-ink-inverse/15"
          >
            <div
              className="h-1.5 rounded-full bg-aqua"
              style={{ width: `${build.budgetShare}%` }}
            />
          </div>
          <p
            data-testid="build-remaining"
            className="mt-1.5 text-[11.5px] text-ink-inverse-muted"
          >
            Reste {formatMad(build.budgetRemaining)} MAD
          </p>
        </div>
      </div>

      <ul className="mt-4 grid grid-cols-2 gap-2">
        {headline.map((component) => (
          <li
            key={component.kind}
            data-testid="build-component"
            className={[
              "flex items-center gap-2 rounded-[10px] bg-teal-deep px-2.5 py-2",
              component.changed ? "ring-1 ring-inset ring-aqua" : undefined,
            ]
              .filter(Boolean)
              .join(" ")}
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-teal text-aqua">
              <ComponentGlyph kind={component.kind} className="size-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[10px] leading-tight text-ink-inverse-muted">
                {component.label}
              </span>
              <span className="mt-0.5 block text-[12px] font-semibold leading-tight text-ink-inverse">
                {component.shortName ?? component.name}
              </span>
            </span>
          </li>
        ))}
      </ul>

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
        <span className="hidden truncate lg:inline">
          {remaining.map((component) =>
            component.label.toLowerCase(),
          ).join(", ")}
        </span>
      </button>

      {expanded ? (
        <ul id={panelId} className="mt-2 flex flex-col gap-1.5">
          {remaining.map((component) => (
            <li
              key={component.kind}
              className={[
                "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[8px] bg-teal-deep px-2.5 py-2",
                component.changed ? "ring-1 ring-inset ring-aqua" : undefined,
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <ComponentGlyph
                kind={component.kind}
                className="size-3.5 shrink-0 text-aqua"
              />
              <span className="text-[11px] text-ink-inverse-muted">
                {component.label}
              </span>
              <span className="ms-auto text-[12px] font-semibold text-ink-inverse">
                {component.name}
              </span>
              <span className="text-[11.5px] tabular-nums text-ink-inverse-muted">
                {formatMad(component.price)} MAD
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-deep px-2.5 py-1.5 text-[11.5px] font-semibold text-ink-inverse">
          <span className="flex size-4 items-center justify-center rounded-full bg-aqua text-navy">
            <CheckGlyph className="size-2.5" />
          </span>
          Aucune incompatibilité détectée
        </span>
        <span
          data-testid="build-footer"
          className="text-[10.5px] text-ink-inverse-muted"
        >
          Prix indicatifs, hors livraison
        </span>
      </div>
    </div>
  );
}
