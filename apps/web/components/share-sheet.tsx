"use client";

import { useEffect, useId, useRef, useState } from "react";

import { BottomSheet } from "./bottom-sheet";
import {
  CloseGlyph,
  EyeGlyph,
  LinkGlyph,
  PrinterGlyph,
  WhatsAppGlyph,
} from "./glyphs";
import { shareUrl, whatsappShareUrl } from "@/lib/configuration";
import { formatMad } from "@/lib/format";

type CopyState = "idle" | "copying" | "copied" | "error";

/**
 * The Step 3 share sheet. The link is the public `/c/<id>` route this app
 * serves; the absolute form is built in the browser, where the origin exists.
 */
export function ShareSheet({
  open,
  onClose,
  id,
  total,
  usageLabel,
  budget,
}: {
  open: boolean;
  onClose: () => void;
  id: string;
  total: number | null;
  usageLabel: string | null;
  budget: number | null;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const [url, setUrl] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) return;
    setUrl(id ? shareUrl(id) : null);
    setCopyState("idle");
  }, [open, id]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const hasBudget =
    typeof budget === "number" && Number.isFinite(budget) && budget > 0;
  const amount = total === null ? "" : ` à ${formatMad(total)} MAD`;
  const details = [
    usageLabel,
    hasBudget ? `Budget ${formatMad(budget ?? 0)} MAD` : null,
  ]
    .filter((part): part is string => Boolean(part))
    .join(" · ");
  const message = url
    ? `Ma configuration Morocco-PC${amount}${details ? ` — ${details}` : ""} — ${url}`
    : "";
  const whatsapp = whatsappShareUrl(url, message);

  async function copyLink() {
    if (!url || copyState === "copying") return;
    setCopyState("copying");
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("clipboard unavailable");
      }
      await navigator.clipboard.writeText(url);
      setCopyState("copied");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopyState("idle"), 2000);
    } catch {
      setCopyState("error");
    }
  }

  const copyLabel =
    copyState === "copied"
      ? "Lien copié"
      : copyState === "error"
        ? "Copie impossible"
        : "Copier le lien";

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      labelledBy={titleId}
      describedBy={descriptionId}
      testId="share-sheet"
    >
      <div className="max-h-[88dvh] overflow-y-auto overscroll-contain px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4 lg:max-h-[85dvh] lg:px-5 lg:pb-5 lg:pt-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-[16px] font-bold leading-tight text-ink"
            >
              Partager ma configuration
            </h2>
            <p
              id={descriptionId}
              className="mt-1 text-[11.5px] leading-snug text-ink-muted"
            >
              Envoyez votre configuration pour avoir un avis.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            autoFocus
            aria-label="Fermer"
            data-testid="share-close"
            className="step-button flex size-11 shrink-0 items-center justify-center rounded-[10px] text-ink-muted"
          >
            <CloseGlyph className="size-4" />
          </button>
        </div>

        <div
          data-testid="share-preview"
          className="on-dark mt-3 flex items-start justify-between gap-3 rounded-[14px] bg-teal-deep p-3.5"
        >
          <div className="min-w-0">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.04em] text-aqua">
              Votre configuration PC
            </p>
            <p
              data-testid="share-preview-total"
              className="mt-1 text-[22px] font-bold leading-none tabular-nums text-ink-inverse"
            >
              {total === null ? (
                "Prix indisponible"
              ) : (
                <>
                  {formatMad(total)}{" "}
                  <span className="text-[11px] font-semibold">MAD</span>
                </>
              )}
            </p>
            <p className="mt-2 text-[11px] leading-tight text-ink-inverse-muted">
              {usageLabel ?? "Usage non communiqué"}
            </p>
            <p className="mt-0.5 text-[11px] leading-tight text-ink-inverse-muted">
              {hasBudget
                ? `Budget ${formatMad(budget ?? 0)} MAD`
                : "Budget non communiqué"}
            </p>
          </div>
          <span
            aria-hidden="true"
            className="flex size-10 shrink-0 items-center justify-center rounded-[11px] bg-navy"
          >
            <svg viewBox="0 0 24 24" className="size-5">
              <circle
                cx="12"
                cy="12"
                r="6.5"
                fill="none"
                stroke="var(--color-coral)"
                strokeWidth="2.5"
              />
              <circle
                cx="12"
                cy="12"
                r="2"
                fill="none"
                stroke="var(--color-aqua)"
                strokeWidth="2"
              />
            </svg>
          </span>
        </div>

        {whatsapp ? (
          <a
            href={whatsapp}
            target="_blank"
            rel="noreferrer"
            data-testid="share-whatsapp"
            className="mt-3.5 flex h-11 items-center justify-center gap-2 rounded-[12px] bg-aqua text-[13px] font-semibold text-navy"
          >
            <WhatsAppGlyph className="size-4" />
            Partager sur WhatsApp
          </a>
        ) : (
          <button
            type="button"
            disabled
            data-testid="share-whatsapp"
            className="mt-3.5 flex h-11 w-full cursor-not-allowed items-center justify-center gap-2 rounded-[12px] bg-aqua/40 text-[13px] font-semibold text-navy/60"
          >
            <WhatsAppGlyph className="size-4" />
            Partager sur WhatsApp
          </button>
        )}

        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={copyLink}
            disabled={!url || copyState === "copying"}
            data-testid="share-copy"
            className="step-button flex h-11 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border border-border bg-card px-2 text-[11.5px] font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LinkGlyph className="size-3.5 shrink-0" />
            <span aria-live="polite" className="truncate">
              {copyLabel}
            </span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            data-testid="share-print"
            className="step-button flex h-11 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border border-border bg-card px-2 text-[11.5px] font-semibold text-ink"
          >
            <PrinterGlyph className="size-3.5 shrink-0" />
            <span className="truncate">Imprimer / PDF</span>
          </button>
        </div>

        {url ? (
          <p
            data-testid="share-public-note"
            className="mt-3 flex items-center justify-center gap-1.5 text-center text-[10.5px] text-ink-muted"
          >
            <EyeGlyph className="size-3 shrink-0" />
            Lien public · Lecture seule
          </p>
        ) : null}
      </div>
    </BottomSheet>
  );
}
