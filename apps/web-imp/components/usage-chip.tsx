import Link from "next/link";

import { ControllerGlyph } from "./glyphs";
import { USAGES } from "@/lib/usages";

/**
 * The usage the configuration is being built for, shown at the top of step 2
 * with a way back to change it.
 *
 * The usage itself is a fixture until the flow carries state between steps:
 * step 1 opens on "Jeux vidéo" and nothing is persisted yet, so this is the
 * usage a visitor actually arrives with.
 *
 * The link is the whole chip, so the target is the pill rather than its small
 * "Modifier" word.
 */
export function UsageChip() {
  return (
    <Link
      href="/etape/1"
      data-testid="usage-chip"
      className="inline-flex items-center gap-2 rounded-full border border-ink-inverse/15 bg-teal px-3 py-1.5 text-[12.5px] font-semibold text-ink-inverse"
    >
      <ControllerGlyph className="size-4 text-aqua" />
      {USAGES.gaming.title}
      <span
        // Full-strength inverse, not the muted role: measured 4.35:1 on this
        // teal, just under the 4.5 small-text floor.
        className="text-[11.5px] font-normal text-ink-inverse underline underline-offset-2"
      >
        Modifier
      </span>
    </Link>
  );
}
