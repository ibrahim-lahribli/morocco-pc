import { ShareGlyph } from "./glyphs";
import { formatMad } from "@/lib/format";

/**
 * Step 3's persistent bottom action bar. It mirrors the Step 1/2 ActionBar:
 * dark navy, compact height, safe-area padding, and the total in its own
 * non-shrinking span so a narrow viewport never clips it.
 */
export function ShareBar({
  total,
  open,
  onShare,
}: {
  total: number | null;
  open: boolean;
  onShare: () => void;
}) {
  return (
    <div
      data-testid="share-bar"
      className="on-dark fixed inset-x-0 bottom-0 z-20 border-t border-ink-inverse/10 bg-navy pb-[env(safe-area-inset-bottom)]"
    >
      <div className="container-imp flex items-center gap-3 py-2.5 lg:py-3">
        <div className="min-w-0 flex-1">
          <p className="text-[10.5px] leading-tight text-ink-inverse-muted">
            Votre configuration
          </p>
          <p
            data-testid="share-bar-total"
            className="mt-0.5 whitespace-nowrap text-[13px] font-bold leading-tight tabular-nums text-ink-inverse lg:text-[14px]"
          >
            {total === null ? (
              "Prix indisponible"
            ) : (
              <>
                {formatMad(total)}{" "}
                <span className="text-[10.5px] font-normal text-ink-inverse-muted">
                  MAD
                </span>
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={onShare}
          aria-haspopup="dialog"
          aria-expanded={open}
          data-testid="share-open"
          className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-[12px] bg-aqua px-4 text-[13px] font-semibold text-navy lg:h-12 lg:px-5 lg:text-[14px]"
        >
          <ShareGlyph className="size-4" />
          Partager
        </button>
      </div>
    </div>
  );
}
