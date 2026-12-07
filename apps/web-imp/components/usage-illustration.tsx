import type { UsageId } from "@/lib/usages";

/**
 * The line art inside each usage card's media plate.
 *
 * Approximation of the design's illustrations: same subject and same line
 * weight, fewer details. Vector, no text baked in, so it stays decorative and
 * crisp at every density.
 */
export function UsageIllustration({ kind }: { kind: UsageId }) {
  if (kind === "gaming") {
    return (
      <svg viewBox="0 0 160 80" className="h-full w-full" aria-hidden="true">
        <g
          fill="none"
          stroke="var(--color-aqua)"
          strokeOpacity="0.75"
          strokeWidth="1.3"
        >
          <rect x="26" y="14" width="104" height="46" rx="6" />
          <circle cx="56" cy="37" r="9" />
          <circle cx="56" cy="37" r="3" />
          <circle cx="84" cy="37" r="9" />
          <circle cx="84" cy="37" r="3" />
          <rect x="104" y="26" width="4" height="20" rx="2" />
          <path d="M60 60v8M96 60v8M52 68h52" />
        </g>
      </svg>
    );
  }

  if (kind === "studies") {
    return (
      <svg viewBox="0 0 160 80" className="h-full w-full" aria-hidden="true">
        <g
          fill="none"
          stroke="var(--color-aqua)"
          strokeOpacity="0.75"
          strokeWidth="1.3"
        >
          <rect x="26" y="12" width="86" height="46" rx="5" />
          <path d="M36 24h40M36 32h52M36 40h28" />
          <rect x="104" y="24" width="12" height="6" rx="2" />
          <rect x="120" y="18" width="16" height="34" rx="4" />
          <path d="M40 58h58" />
        </g>
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 160 80" className="h-full w-full" aria-hidden="true">
      <g
        fill="none"
        stroke="var(--color-aqua)"
        strokeOpacity="0.75"
        strokeWidth="1.3"
      >
        <rect x="58" y="20" width="44" height="40" rx="5" />
        <rect x="70" y="32" width="20" height="16" rx="2" />
        <path d="M68 20v-6M78 20v-6M88 20v-6M68 60v6M78 60v6M88 60v6M58 30h-6M58 42h-6M58 52h-6M102 30h6M102 42h6M102 52h6" />
        <path d="M108 40h24" />
        <circle cx="136" cy="40" r="3.5" />
      </g>
    </svg>
  );
}
