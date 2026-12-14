import { formatMad } from "@/lib/format";
import { budgetFigures, type BuildView } from "@/lib/api/views";

const BAR_CLASS = { aqua: "bg-aqua", coral: "bg-coral" } as const;

function SummaryRow({
  name,
  tone,
  percent,
  title,
  detail,
}: {
  name: string;
  tone: keyof typeof BAR_CLASS;
  percent: number;
  title: string;
  detail: string;
}) {
  return (
    <div className="flex items-center gap-4">
      <p
        data-testid={`${name}-percent`}
        className="shrink-0 text-[38px] font-bold leading-none tracking-[-0.02em] tabular-nums text-ink lg:text-[42px]"
      >
        {percent} %
      </p>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] text-ink-muted lg:text-[12.5px]">{title}</p>
        <div aria-hidden="true" className="mt-1.5 h-1.5 rounded-full bg-surface-2">
          <div
            data-testid={`${name}-bar`}
            className={`h-1.5 rounded-full ${BAR_CLASS[tone]}`}
            style={{ width: `${Math.min(percent, 100)}%` }}
          />
        </div>
        <p className="mt-1.5 text-[10.5px] leading-tight text-ink-muted">
          {detail}
        </p>
      </div>
    </div>
  );
}

/**
 * Step 3's "En bref": two shares, each derived from the numbers the rest of the
 * page prints. A null budget omits the budget row rather than painting 0 %.
 */
export function SummaryCard({
  build,
  budget,
}: {
  build: BuildView;
  budget: number | null;
}) {
  const figures = budgetFigures(budget, build.total);
  const gpu = build.components.find((component) => component.role === "GPU");
  const gpuShare =
    gpu && gpu.price !== null && build.total !== null && build.total > 0
      ? Math.round((gpu.price / build.total) * 100)
      : null;

  return (
    <div className="rounded-[16px] border border-surface-2 bg-card p-4 lg:p-5">
      <h2 className="text-[13px] font-bold text-ink">En bref</h2>

      <div className="mt-3.5 flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-0">
        {figures.share !== null && figures.remaining !== null ? (
          <div className="lg:flex-1 lg:pe-6">
            <SummaryRow
              name="summary-budget"
              tone="aqua"
              percent={figures.share}
              title="du budget utilisé"
              detail={`${formatMad(build.total ?? 0)} / ${formatMad(budget ?? 0)} MAD · reste ${formatMad(figures.remaining)} MAD`}
            />
          </div>
        ) : null}

        {gpu && gpuShare !== null ? (
          <div className="lg:flex-1 lg:border-s lg:border-surface-2 lg:ps-6">
            <SummaryRow
              name="summary-graphics"
              tone="coral"
              percent={gpuShare}
              title="part de la carte graphique"
              detail={`${formatMad(gpu.price ?? 0)} MAD sur le total`}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
