"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Accessible modal sheet built on the native <dialog>. Native `showModal`
 * supplies the top layer, inert background, focus containment and Escape
 * handling; this wrapper adds scroll locking, scroll-position restore and
 * focus return to the control that opened it.
 */
export function BottomSheet({
  open,
  onClose,
  labelledBy,
  describedBy,
  testId,
  children,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  describedBy: string;
  testId?: string;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;

    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const scrollY = window.scrollY;
    const htmlOverflow = document.documentElement.style.overflow;
    const bodyOverflow = document.body.style.overflow;

    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    if (!dialog.open) dialog.showModal();

    return () => {
      document.documentElement.style.overflow = htmlOverflow;
      document.body.style.overflow = bodyOverflow;
      if (dialog.open) dialog.close();
      window.scrollTo(0, scrollY);
      opener?.focus();
    };
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      data-testid={testId}
      className="share-sheet"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open ? children : null}
    </dialog>
  );
}
