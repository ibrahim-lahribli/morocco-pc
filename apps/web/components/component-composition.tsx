"use client";

import { useState } from "react";

import { ChevronGlyph } from "./glyphs";
import { ComponentGlyph } from "./component-glyph";
import { formatMad } from "@/lib/format";
import { COPY } from "@/lib/constants";
import { sumPrices, type BuildView } from "@/lib/api/views";

function componentCount(count: number): string {
  return `${count} composant${count === 1 ? "" : "s"}`;
}

/**
 * Step 3's compact composition summary: the engine's existing groups become
 * independent expandable categories. Collapsed on first render so the mobile
 * page stays short; the count is `components.length`, and a null price reads
 * "Prix indisponible" and is left out of every sum.
 */
export function ComponentComposition({ build }: { build: BuildView }) {
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  function toggle(title: string) {
    setOpenGroups((current) => {
      const next = new Set(current);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  }

  return (
    <div
      data-testid="component-composition"
      className="overflow-hidden rounded-[16px] border border-surface-2 bg-card"
    >
      <div className="flex items-baseline justify-between gap-3 px-4 py-3.5 lg:px-5">
        <h2 className="text-[14.5px] font-bold text-ink lg:text-[15px]">
          Composition du PC
        </h2>
        <p
          data-testid="composition-count"
          className="shrink-0 text-[11.5px] text-ink-muted"
        >
          {componentCount(build.count)}
        </p>
      </div>

      {build.groups.map((group, index) => {
        const headingId = `component-group-${index}`;
        const panelId = `component-group-panel-${index}`;
        const subtotal = sumPrices(group.components);
        const open = openGroups.has(group.title);

        return (
          <section
            key={group.title}
            aria-labelledby={headingId}
            className="border-t border-surface-2"
          >
            <h3 id={headingId}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                data-testid="group-toggle"
                data-group={group.title}
                onClick={() => toggle(group.title)}
                className="flex min-h-11 w-full items-center gap-2.5 px-4 py-2.5 text-start lg:px-5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[12.5px] font-bold leading-tight text-ink lg:text-[13px]">
                    {group.title}
                  </span>
                  <span
                    data-testid="group-count"
                    className="mt-0.5 block text-[10.5px] leading-tight text-ink-muted"
                  >
                    {componentCount(group.components.length)}
                  </span>
                </span>
                <span
                  data-testid="group-total"
                  className="shrink-0 whitespace-nowrap text-[11.5px] font-semibold tabular-nums text-ink"
                >
                  {subtotal === null ? (
                    COPY.priceUnavailable
                  ) : (
                    `${formatMad(subtotal)} MAD`
                  )}
                </span>
                <ChevronGlyph
                  className={[
                    "size-4 shrink-0 text-ink-muted transition-transform",
                    open ? "rotate-180" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                />
              </button>
            </h3>

            {open ? (
              <div
                id={panelId}
                data-testid="group-panel"
                className="border-t border-surface-2"
              >
                <ul>
                  {group.components.map((component) => (
                    <li
                      key={component.role}
                      data-testid="component-row"
                      className="flex items-start gap-2.5 border-t border-surface-2/70 px-4 py-2.5 first:border-t-0 lg:px-5"
                    >
                      <ComponentGlyph
                        role={component.role}
                        className="mt-0.5 size-4 shrink-0 text-ink-muted"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[10.5px] leading-tight text-ink-muted">
                          {component.label}
                        </span>
                        <span className="mt-0.5 block break-words text-[12px] font-bold leading-snug text-ink lg:text-[12.5px]">
                          {component.name}
                        </span>
                      </span>
                      <span
                        data-testid="component-price"
                        className="shrink-0 whitespace-nowrap text-[11.5px] font-bold tabular-nums text-ink lg:text-[12.5px]"
                      >
                        {component.price === null ? (
                          "Prix indisponible"
                        ) : (
                          <>
                            {formatMad(component.price)}{" "}
                            <span className="text-[10px] font-normal text-ink-muted">
                              MAD
                            </span>
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        );
      })}

      <div className="on-dark flex items-center justify-between gap-3 bg-navy px-4 py-3 lg:px-5">
        <p className="text-[12.5px] font-bold text-ink-inverse">
          Total des composants
        </p>
        <p
          data-testid="table-total"
          className="shrink-0 whitespace-nowrap text-[12.5px] font-bold tabular-nums text-ink-inverse"
        >
          {build.total === null ? (
            "Prix indisponible"
          ) : (
            <>
              {formatMad(build.total)}{" "}
              <span className="text-[10px] font-normal text-ink-inverse-muted">
                MAD
              </span>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
