"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";

import { StarGlyph } from "./glyphs";
import { formatMad } from "@/lib/format";
import { CHOICE_ORDER, CHOICES, type ChoiceId } from "@/lib/proposal";

/**
 * The step-2 build picker: one tab per configuration, and the selected build in
 * the panel below.
 *
 * A real `tablist`/`tab`/`tabpanel` rather than the radio group it replaces. The
 * deliverable is one strip whose selection swaps one panel's content, which is
 * what tabs mean; a hidden radio inside a `role="tab"` button would give the
 * accessibility tree two disagreeing semantics. Step 1 keeps its radio group —
 * there the options are a form choice, not a view switch.
 *
 * The third line keys off `recommended`, never off the selected state: tab 1
 * always says "Recommandée" and tabs 2-3 always say what they cost more. Keying
 * it off the selection would label Graphismes "Recommandée" the moment it is
 * picked — false, and a change to the accessible name of the element the
 * keyboard is sitting on.
 *
 * Activation is automatic: an arrow both moves focus and selects, because the
 * panels are cheap and nothing is lazy.
 */
const PANEL_ID = "build-panel";
const HEADING_ID = "build-choice-heading";

const tabId = (id: ChoiceId) => `build-tab-${id}`;

export function BuildTabs({
  selected,
  onSelect,
  className,
  children,
}: {
  selected: ChoiceId;
  onSelect: (id: ChoiceId) => void;
  className?: string;
  children: ReactNode;
}) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = CHOICE_ORDER.length - 1;
    let next: number;

    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      next = index === last ? 0 : index + 1;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      next = index === 0 ? last : index - 1;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = last;
    } else {
      return;
    }

    event.preventDefault();
    onSelect(CHOICE_ORDER[next]);
    tabs.current[next]?.focus();
  }

  return (
    <div className={className}>
      <h2 id={HEADING_ID} className="sr-only">
        Votre configuration
      </h2>

      <div
        data-testid="build-tabs"
        role="tablist"
        aria-labelledby={HEADING_ID}
        className="build-tabs grid grid-cols-3 rounded-tile border border-surface-2 bg-page"
      >
        {CHOICE_ORDER.map((id, index) => {
          const choice = CHOICES[id];
          const active = id === selected;

          return (
            <button
              key={id}
              ref={(node) => {
                tabs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={tabId(id)}
              data-choice={id}
              data-testid="build-tab"
              aria-selected={active}
              aria-controls={PANEL_ID}
              tabIndex={active ? 0 : -1}
              onClick={() => onSelect(id)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={[
                "build-tab flex min-w-0 flex-col items-center gap-0.5 px-2.5 py-2 text-center",
                // Weight as well as colour: the strip has to say which tab is
                // selected with the colour taken out, and a fill alone is not
                // enough once the two variants are compared. Colour and the
                // transition belong to `.build-tab` in `app/globals.css` —
                // Tailwind's utilities layer would outrank it either way.
                active ? "font-bold" : "font-medium",
              ].join(" ")}
            >
              <span className="text-[11.5px] leading-tight">
                {choice.tab}
              </span>
              <span
                data-testid="build-tab-total"
                className="text-[13.5px] font-bold leading-tight tabular-nums"
              >
                {formatMad(choice.total)}
                <span
                  className={[
                    "text-[10.5px] font-medium",
                    active ? "text-ink-muted" : undefined,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {"\u00a0"}MAD
                </span>
              </span>

              {choice.recommended ? (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold leading-tight text-teal">
                  <StarGlyph className="size-3 shrink-0" />
                  Recommandée
                </span>
              ) : (
                <span
                  data-testid="delta"
                  className="text-[10.5px] font-semibold leading-tight tabular-nums"
                >
                  +{formatMad(choice.delta)} MAD
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div
        id={PANEL_ID}
        role="tabpanel"
        aria-labelledby={tabId(selected)}
        className="mt-3"
      >
        {children}
      </div>
    </div>
  );
}
