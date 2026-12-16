import { CheckGlyph, InfoGlyph } from "./glyphs";
import { compatibilityOf } from "@/lib/api/views";

/**
 * The step-3 compatibility statement. PASS gets the reassurance; any other
 * status gets its own warning panel that names the value the engine returned.
 * The API carries only the status string, so no affected component is invented.
 */
export function CompatibilityNote({
  status,
  count,
}: {
  status: string | null;
  count: number;
}) {
  const compatibility = compatibilityOf(status, count);
  const ok = compatibility.tone === "ok";

  return (
    <div
      data-testid="compatibility-note"
      className={[
        "flex items-center gap-2.5 rounded-[12px] border px-3.5 py-3",
        ok ? "border-aqua/50 bg-card" : "border-coral bg-card",
      ].join(" ")}
    >
      <span
        aria-hidden="true"
        className={[
          "flex size-8 shrink-0 items-center justify-center rounded-full",
          ok ? "bg-aqua text-navy" : "bg-coral text-navy",
        ].join(" ")}
      >
        {ok ? <CheckGlyph className="size-4" /> : <InfoGlyph className="size-4" />}
      </span>
      <div className="min-w-0">
        <p className="text-[12.5px] font-bold leading-tight text-ink">
          {compatibility.title}
        </p>
        <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">
          {compatibility.detail}
        </p>
      </div>
    </div>
  );
}
