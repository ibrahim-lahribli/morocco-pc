"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";

import { StarGlyph } from "./glyphs";
import { formatMad } from "@/lib/format";
import { signedDelta, type BuildView } from "@/lib/api/views";

/**
 * The step-2 build picker: one tab per build the API returned, in the fixed
 * BALANCED, PERFORMANCE, VALUE order, with an unknown key last.
 *
 * The badge belongs to BALANCED, never to the selection. The delta is against
 * BALANCED and may be negative; a build with no key and no delta shows neither.
 */
const PANEL_ID = "build-panel";
const HEADING_ID = "build-choice-heading";

const tabId = (index: number) => `build-tab-${index}`;

export function BuildTabs({
  builds,
  selected,
  onSelect,
  className,
  children,
}: {
  builds: BuildView[];
  selected: number;
  onSelect: (index: number) => void;
  className?: string;
  children: ReactNode;
}) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = builds.length - 1;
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
    onSelect(next);
    tabs.current[next]?.focus();
  }

  if (builds.length < 2) {
    return (
      <div className={className}>
        <h2 id={HEADING_ID} className="sr-only">
          Votre configuration
        </h2>
        <div
          id={PANEL_ID}
          role="tabpanel"
          aria-labelledby={HEADING_ID}
          data-testid="build-panel"
        >
          {children}
        </div>
      </div>
    );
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
        className="build-tabs grid"
        style={{ gridTemplateColumns: `repeat(${builds.length}, minmax(0, 1fr))` }}
      >
        {builds.map((build, index) => {
          const active = index === selected;
          const delta = build.key === null ? null : signedDelta(build.delta);

          return (
            <button
              key={`${build.key ?? "neutral"}-${index}`}
              ref={(node) => {
                tabs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={tabId(index)}
              data-strategy={build.key ?? "neutral"}
              data-testid="build-tab"
              aria-selected={active}
              aria-controls={PANEL_ID}
              tabIndex={active ? 0 : -1}
              onClick={() => onSelect(index)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={[
                "build-tab flex min-w-0 flex-col items-center gap-0.5 px-2.5 py-2 text-center",
                active ? "font-bold" : "font-medium",
              ].join(" ")}
            >
              <span className="text-[11.5px] leading-tight">{build.label}</span>
              <span
                data-testid="build-tab-total"
                className="text-[13.5px] font-bold leading-tight tabular-nums"
              >
                {build.total === null ? "—" : formatMad(build.total)}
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

              {build.recommended ? (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold leading-tight text-teal">
                  <StarGlyph className="size-3 shrink-0" />
                  Recommandée
                </span>
              ) : delta ? (
                <span
                  data-testid="delta"
                  className="text-[10.5px] font-semibold leading-tight tabular-nums"
                >
                  {delta}
                </span>
              ) : (
                <span className="text-[10.5px] leading-tight">&nbsp;</span>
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
