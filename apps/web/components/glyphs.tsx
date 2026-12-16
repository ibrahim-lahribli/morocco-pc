/**
 * Inline glyphs. All decorative: the text next to them carries the meaning, so
 * every one is `aria-hidden` and none is the accessible name of a control.
 */
type GlyphProps = { className?: string };

export function CheckGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 12 12"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M2.5 6.3 4.9 8.7 9.6 3.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ArrowGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M2.5 8h10.2M9.2 4.4 12.9 8l-3.7 3.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function InfoGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <circle
        cx="8"
        cy="8"
        r="6.3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M8 7.3v3.3"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle cx="8" cy="5.1" r="0.85" fill="currentColor" />
    </svg>
  );
}

export function ControllerGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5 5.4h6a3 3 0 0 1 3 3.2c0 1.5-.7 2.4-1.7 2.4-.7 0-1.1-.4-1.6-.9H5.3c-.5.5-.9.9-1.6.9-1 0-1.7-.9-1.7-2.4a3 3 0 0 1 3-3.2Z" />
      <path d="M5.2 7.6v1.8M4.3 8.5h1.8" />
      <circle cx="10.3" cy="8.5" r="0.85" />
      <circle cx="11.6" cy="7.2" r="0.85" />
    </svg>
  );
}

export function StarGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M8 2 9.47 5.98 13.71 6.15 10.38 8.77 11.53 12.85 8 10.5 4.47 12.85 5.62 8.77 2.29 6.15 6.53 5.98Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function ShieldGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M8 1.6 13 3.4v4.1c0 3-2 5.2-5 6.4-3-1.2-5-3.4-5-6.4V3.4z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M5.8 8.1 7.4 9.7l3-3.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CoinsGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <ellipse
        cx="8"
        cy="4.4"
        rx="4.6"
        ry="2.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M3.4 4.4v3.2c0 1.2 2.1 2.2 4.6 2.2s4.6-1 4.6-2.2V4.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M3.4 7.6v3.2c0 1.2 2.1 2.2 4.6 2.2s4.6-1 4.6-2.2V7.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function PersonGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <circle
        cx="8"
        cy="5"
        r="2.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M2.9 13.4c.7-2.6 2.7-4 5.1-4s4.4 1.4 5.1 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function CalendarGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2.5" y="3.5" width="11" height="10" rx="1.4" />
      <path d="M2.5 6.6h11M5.6 2.2v2.4M10.4 2.2v2.4" />
    </svg>
  );
}

export function TagGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M8.4 2.5h5.1v5.1l-5.9 5.9a1.2 1.2 0 0 1-1.7 0L2.5 10.1a1.2 1.2 0 0 1 0-1.7z" />
      <circle cx="11" cy="5" r="0.9" />
    </svg>
  );
}

export function ShareGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="3.6" r="1.8" />
      <circle cx="12" cy="12.4" r="1.8" />
      <circle cx="3.8" cy="8" r="1.8" />
      <path d="M5.4 7.1 10.3 4.4M5.4 8.9l4.9 2.7" />
    </svg>
  );
}

export function WhatsAppGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M8 2.4a5.6 5.6 0 0 0-4.8 8.5L2.4 13.6l2.8-.8A5.6 5.6 0 1 0 8 2.4Z" />
      <path d="M6.3 5.6c.2 1.6 1.3 2.6 2.9 2.9l.7-.8 1.2.7c-.2.9-1 1.4-1.9 1.2-2-.4-3.4-1.8-3.8-3.8-.2-.9.3-1.7 1.2-1.9z" />
    </svg>
  );
}

export function LinkGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M6.7 9.3a2.6 2.6 0 0 0 3.7 0l2.1-2.1a2.6 2.6 0 0 0-3.7-3.7l-1 1" />
      <path d="M9.3 6.7a2.6 2.6 0 0 0-3.7 0L3.5 8.8a2.6 2.6 0 0 0 3.7 3.7l1-1" />
    </svg>
  );
}

export function PrinterGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5.2 6V3.4h5.6V6" />
      <rect x="2.4" y="6" width="11.2" height="5" rx="1.2" />
      <rect x="4.8" y="9.6" width="6.4" height="3.6" rx="0.6" />
    </svg>
  );
}

export function RefreshGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M13 8a5 5 0 1 1-1.5-3.6" />
      <path d="M13.2 2.6v2.6h-2.6" />
    </svg>
  );
}

export function EyeGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M1.8 8S4.2 4 8 4s6.2 4 6.2 4-2.4 4-6.2 4S1.8 8 1.8 8z" />
      <circle cx="8" cy="8" r="1.8" />
    </svg>
  );
}

export function CloseGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
    </svg>
  );
}

export function ChevronGlyph({ className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M4 6l4 4 4-4" />
    </svg>
  );
}
