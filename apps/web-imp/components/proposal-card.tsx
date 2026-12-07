"use client";

import { useState } from "react";

import { ComponentGlyph } from "./component-glyph";
import { CheckGlyph } from "./glyphs";
import { formatMad } from "@/lib/format";
import {
  BUDGET_REMAINING,
  BUDGET_SHARE,
  HEADLINE_COMPONENTS,
  PROPOSAL_TOTAL,
  REMAINING_COMPONENTS,
} from "@/lib/proposal";

/**
 * The step-2 proposal card: what the budget buys, drawn on the dark surface the
 * design uses for the recommended build.
 *
 * The card is one option of the build-choice radio group. Its control is the
 * header strip — a label wrapping the "Sélectionnée" pill (or the empty circle
 * when another option is chosen) — rather than the whole card, because the card
 * contains the disclosure button and a label that wrapped a button would fire
 * both controls on one tap.
 *
 * The four remaining components are a real disclosure, not a decorative "+":
 * the button reports `aria-expanded` and the panel it opens is labelled by it.
 */
export function ProposalCard({
  checked,
  onSelect,
}: {
  checked: boolean;
  onSelect: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const panelId = "proposal-remaining-components";

  return (
    <div
      data-testid="proposal-card"
      className={[
        "on-dark rounded-[16px] border bg-navy p-4 lg:p-5",
        checked
          ? "border-coral ring-1 ring-inset ring-coral"
          : "border-transparent",
      ].join(" ")}
    >
      <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-[12.5px] font-semibold text-ink-inverse-muted">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-aqua" />
          Notre proposition
        </span>

        {/*
          The name is set explicitly so it does not grow the pill's word when
          the card is selected: the radio's own checked state carries that.
        */}
        <input
          type="radio"
          name="build-choice"
          value="proposal"
          checked={checked}
          onChange={onSelect}
          aria-label="Notre proposition"
          className="sr-only"
        />

        {checked ? (
          // Navy on coral: the design's white measures 2.29:1, which fails the
          // text floor. Tokens stay frozen; the ink changes.
          <span className="inline-flex items-center gap-1 rounded-full bg-coral px-2.5 py-1 text-[11px] font-semibold text-navy">
            <CheckGlyph className="size-3" />
            Sélectionnée
          </span>
        ) : (
          <span
            aria-hidden="true"
            className="size-5 rounded-full border border-ink-inverse/40"
          />
        )}
      </label>

      <div className="mt-3 flex items-end justify-between gap-4">
        <div>
          <p className="text-[12px] text-ink-inverse-muted">Total estimé</p>
          <p className="mt-1 flex items-baseline gap-1.5">
            <span
              data-testid="proposal-total"
              className="text-[38px] font-bold leading-none tracking-[-0.02em] tabular-nums text-ink-inverse lg:text-[44px]"
            >
              {formatMad(PROPOSAL_TOTAL)}
            </span>
            <span className="text-[14px] font-semibold text-ink-inverse-muted">
              MAD
            </span>
          </p>
        </div>

        <div className="w-[9.5rem] shrink-0 text-end lg:w-56">
          <p className="text-[12.5px] text-ink-inverse-muted">
            <span
              data-testid="proposal-share"
              className="font-bold text-aqua"
            >
              {BUDGET_SHARE} %
            </span>{" "}
            du budget
          </p>
          <div
            aria-hidden="true"
            className="mt-1.5 h-1.5 rounded-full bg-ink-inverse/15"
          >
            <div
              className="h-1.5 rounded-full bg-aqua"
              style={{ width: `${BUDGET_SHARE}%` }}
            />
          </div>
          <p
            data-testid="proposal-remaining"
            className="mt-1.5 text-[11.5px] text-ink-inverse-muted"
          >
            Reste {formatMad(BUDGET_REMAINING)} MAD
          </p>
        </div>
      </div>

      <ul className="mt-4 grid grid-cols-2 gap-2">
        {HEADLINE_COMPONENTS.map((component) => (
          <li
            key={component.kind}
            data-testid="proposal-component"
            className="flex items-center gap-2 rounded-[10px] bg-teal-deep px-2.5 py-2"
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
          {REMAINING_COMPONENTS.length} autres composants
        </span>
        <span className="hidden truncate lg:inline">
          {REMAINING_COMPONENTS.map((component) =>
            component.label.toLowerCase(),
          ).join(", ")}
        </span>
      </button>

      {expanded ? (
        <ul id={panelId} className="mt-2 flex flex-col gap-1.5">
          {REMAINING_COMPONENTS.map((component) => (
            <li
              key={component.kind}
              className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[8px] bg-teal-deep px-2.5 py-2"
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
        <span className="text-[10.5px] text-ink-inverse-muted">
          Prix indicatifs, hors livraison
        </span>
      </div>
    </div>
  );
}
