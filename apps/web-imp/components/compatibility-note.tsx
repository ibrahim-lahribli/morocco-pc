import { CheckGlyph } from "./glyphs";
import { COMPONENT_COUNT } from "@/lib/proposal";

/**
 * The step-3 compatibility statement. It names the count it checked rather than
 * saying "tout est compatible": the claim is only worth the rows it covers.
 */
export function CompatibilityNote() {
  return (
    <div
      data-testid="compatibility-note"
      className="flex items-center gap-3.5 rounded-[16px] border border-surface-2 bg-card p-4 lg:p-5"
    >
      <span
        aria-hidden="true"
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-aqua text-navy"
      >
        <CheckGlyph className="size-5" />
      </span>
      <div>
        <p className="text-[13px] font-bold leading-tight text-ink lg:text-[13.5px]">
          Aucune incompatibilité détectée
        </p>
        <p className="mt-1 text-[11.5px] leading-tight text-ink-muted">
          Contrôle effectué sur les {COMPONENT_COUNT} composants.
        </p>
      </div>
    </div>
  );
}
