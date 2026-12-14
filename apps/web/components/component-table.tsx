import { ComponentGlyph } from "./component-glyph";
import { formatMad } from "@/lib/format";
import { COPY } from "@/lib/constants";
import { sumPrices, type BuildView } from "@/lib/api/views";

/**
 * The step-3 component table: every component the API returned, grouped by
 * engine role, subtotalled per group and totalled once at the foot. The count
 * is `components.length`, and a null price reads "Prix indisponible" and is
 * left out of every sum.
 */
export function ComponentTable({ build }: { build: BuildView }) {
  return (
    <div className="overflow-hidden rounded-[16px] border border-surface-2 bg-card">
      <div className="flex items-baseline justify-between gap-3 px-4 py-3.5 lg:px-5">
        <h2 className="text-[14.5px] font-bold text-ink lg:text-[15px]">
          Composants
        </h2>
        <p className="text-[11.5px] text-ink-muted">{build.count} éléments</p>
      </div>

      {build.groups.map((group, index) => {
        const headingId = `component-group-${index}`;
        const subtotal = sumPrices(group.components);

        return (
          <section key={group.title} aria-labelledby={headingId}>
            <div className="flex items-baseline justify-between gap-3 bg-surface-2 px-4 py-2 lg:px-5">
              <h3 id={headingId} className="text-[11.5px] font-semibold text-ink">
                {group.title}
              </h3>
              <p
                data-testid="group-total"
                className="text-[11.5px] font-semibold tabular-nums text-ink"
              >
                {subtotal === null ? (
                  COPY.priceUnavailable
                ) : (
                  `${formatMad(subtotal)} MAD`
                )}
              </p>
            </div>

            <ul>
              {group.components.map((component) => (
                <li
                  key={component.role}
                  data-testid="component-row"
                  className="flex items-center gap-3 border-t border-surface-2 px-4 py-2.5 lg:px-5 lg:py-3"
                >
                  <span
                    aria-hidden="true"
                    className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-surface-2 text-ink"
                  >
                    <ComponentGlyph role={component.role} className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[10.5px] text-ink-muted lg:inline-block lg:w-32 lg:align-middle">
                      {component.label}
                    </span>
                    <span className="mt-0.5 block text-[12.5px] font-bold leading-tight text-ink lg:mt-0 lg:inline-block lg:align-middle">
                      {component.name}
                    </span>
                  </span>
                  <span
                    data-testid="component-price"
                    className="shrink-0 text-[12.5px] font-bold tabular-nums text-ink"
                  >
                    {component.price === null ? (
                      "Prix indisponible"
                    ) : (
                      <>
                        {formatMad(component.price)}{" "}
                        <span className="text-[10.5px] font-normal text-ink-muted">
                          MAD
                        </span>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <div className="on-dark flex items-center justify-between gap-3 bg-navy px-4 py-3.5 lg:px-5">
        <p className="text-[13px] font-bold text-ink-inverse">Total indicatif</p>
        <p
          data-testid="table-total"
          className="text-[13px] font-bold tabular-nums text-ink-inverse"
        >
          {build.total === null ? (
            "Prix indisponible"
          ) : (
            <>
              {formatMad(build.total)}{" "}
              <span className="text-[10.5px] font-normal text-ink-inverse-muted">
                MAD
              </span>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
