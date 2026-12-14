import { CheckGlyph, InfoGlyph } from "./glyphs";
import { compatibilityOf } from "@/lib/api/views";

/**
 * The step-3 compatibility statement. PASS gets the reassurance; any other
 * status gets its own warning panel that names the value the engine returned.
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
        "flex items-center gap-3.5 rounded-[16px] border p-4 lg:p-5",
        ok ? "border-surface-2 bg-card" : "border-coral bg-card",
      ].join(" ")}
    >
      <span
        aria-hidden="true"
        className={[
          "flex size-10 shrink-0 items-center justify-center rounded-full",
          ok ? "bg-aqua text-navy" : "bg-coral text-navy",
        ].join(" ")}
      >
        {ok ? <CheckGlyph className="size-5" /> : <InfoGlyph className="size-5" />}
      </span>
      <div>
        <p className="text-[13px] font-bold leading-tight text-ink lg:text-[13.5px]">
          {compatibility.title}
        </p>
        <p className="mt-1 text-[11.5px] leading-tight text-ink-muted">
          {compatibility.detail}
        </p>
      </div>
    </div>
  );
}
