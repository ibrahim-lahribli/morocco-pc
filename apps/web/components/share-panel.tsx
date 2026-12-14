"use client";

import { useState } from "react";

import { EyeGlyph, LinkGlyph, PrinterGlyph, ShareGlyph, WhatsAppGlyph } from "./glyphs";
import { SHARE_URL } from "@/lib/configuration";
import { formatMad } from "@/lib/format";
import { PROPOSAL_TOTAL } from "@/lib/proposal";

/**
 * The step-3 share panel.
 *
 * Three real actions rather than three buttons: WhatsApp opens a prefilled
 * share, "Copier le lien" writes the public URL to the clipboard and says so,
 * and "Imprimer / PDF" calls the browser's own print flow. The URL is shown
 * without its scheme exactly as the design prints it, but the clipboard and the
 * share text carry the full one.
 */

const WHATSAPP_HREF = `https://wa.me/?text=${encodeURIComponent(
  `Ma configuration Morocco-PC à ${formatMad(PROPOSAL_TOTAL)} MAD — ${SHARE_URL}`,
)}`;

export function SharePanel() {
  const [copied, setCopied] = useState(false);

  async function copyLink() {
    await navigator.clipboard.writeText(SHARE_URL);
    setCopied(true);
    // Back to the button's own wording, so it still reads as an action once the
    // confirmation has been seen — "Lien copié" forever would be a dead label.
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="on-dark rounded-[16px] bg-teal-deep p-4 lg:p-5">
      <h2 className="flex items-center gap-2 text-[14.5px] font-bold text-ink-inverse lg:text-[15.5px]">
        <ShareGlyph className="size-4 text-aqua" />
        Partager ma configuration
      </h2>
      <p className="mt-1.5 text-[11.5px] text-ink-inverse-muted">
        Envoyez-la à un proche pour avoir son avis.
      </p>

      <a
        href={WHATSAPP_HREF}
        target="_blank"
        rel="noreferrer"
        data-testid="share-whatsapp"
        className="mt-3.5 flex h-11 items-center justify-center gap-2 rounded-[10px] bg-aqua text-[13px] font-semibold text-navy"
      >
        <WhatsAppGlyph className="size-4" />
        Partager sur WhatsApp
      </a>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={copyLink}
          data-testid="share-copy"
          className="flex h-11 items-center justify-center gap-1.5 rounded-[10px] border border-ink-inverse/20 text-[12px] font-semibold text-ink-inverse"
        >
          <LinkGlyph className="size-3.5" />
          <span aria-live="polite">
            {copied ? "Lien copié" : "Copier le lien"}
          </span>
        </button>
        <button
          type="button"
          onClick={() => window.print()}
          className="flex h-11 items-center justify-center gap-1.5 rounded-[10px] border border-ink-inverse/20 text-[12px] font-semibold text-ink-inverse"
        >
          <PrinterGlyph className="size-3.5" />
          Imprimer / PDF
        </button>
      </div>

      <p className="mt-3 flex items-center gap-1.5 text-[10.5px] text-ink-inverse-muted">
        <EyeGlyph className="size-3" />
        Lien public - lecture seule
      </p>
      <p
        data-testid="share-url"
        className="mt-1.5 flex items-center justify-between gap-2 rounded-[8px] bg-navy px-2.5 py-2 text-[11.5px] text-ink-inverse-muted"
      >
        <span className="truncate">{SHARE_URL.replace(/^https:\/\//, "")}</span>
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-aqua" />
      </p>
    </div>
  );
}
