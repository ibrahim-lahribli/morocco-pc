import { formatMad } from "@/lib/format";
import {
  BUDGET_REMAINING,
  BUDGET_SHARE,
  GRAPHICS_CARD,
  GRAPHICS_SHARE,
  PROPOSAL_BUDGET,
  PROPOSAL_TOTAL,
} from "@/lib/proposal";

/**
 * The step-3 "En bref" card: two bars, both measured against the numbers the
 * rest of the page prints.
 *
 * Each row is the same shape — the percentage, its wording, a bar and the
 * arithmetic behind it — so the card takes one row component rather than
 * repeating the markup with two different colours.
 *
 * The second row is separated by a rule rather than by spacing: the divider
 * only exists at 1024, where the rows sit side by side.
 */
/** Tailwind only keeps a class it can read in the source, so tones are a lookup. */
const BAR_CLASS = { aqua: "bg-aqua", coral: "bg-coral" } as const;

function SummaryRow({
  name,
  tone,
  percent,
  title,
  detail,
}: {
  /** Names the row's two test ids: `${name}-percent` and `${name}-bar`. */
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
        <div
          aria-hidden="true"
          className="mt-1.5 h-1.5 rounded-full bg-surface-2"
        >
          <div
            data-testid={`${name}-bar`}
            className={`h-1.5 rounded-full ${BAR_CLASS[tone]}`}
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="mt-1.5 text-[10.5px] leading-tight text-ink-muted">
          {detail}
        </p>
      </div>
    </div>
  );
}

export function SummaryCard() {
  return (
    <div className="rounded-[16px] border border-surface-2 bg-card p-4 lg:p-5">
      <h2 className="text-[13px] font-bold text-ink">En bref</h2>

      <div className="mt-3.5 flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-0">
        <div className="lg:flex-1 lg:pe-6">
          <SummaryRow
            name="summary-budget"
            tone="aqua"
            percent={BUDGET_SHARE}
            title="du budget utilisé"
            detail={`${formatMad(PROPOSAL_TOTAL)} / ${formatMad(PROPOSAL_BUDGET)} MAD · reste ${formatMad(BUDGET_REMAINING)} MAD`}
          />
        </div>
        <div className="lg:flex-1 lg:border-s lg:border-surface-2 lg:ps-6">
          <SummaryRow
            name="summary-graphics"
            tone="coral"
            percent={GRAPHICS_SHARE}
            title="part de la carte graphique"
            detail={`${formatMad(GRAPHICS_CARD.price)} MAD sur le total`}
          />
        </div>
      </div>
    </div>
  );
}
