import type { ReactNode } from "react";

/**
 * The radio group. A real `<fieldset>` with a `<legend>`: that element is what
 * a screen reader announces before "1 sur 3", and sharing one `name` across the
 * radios is what makes the arrow keys work without a key handler.
 *
 * The legend is visually hidden because the step's `<h1>` already asks the
 * question; the legend names the group ("Votre usage"), it does not repeat it.
 */
export function OptionGroup({
  legend,
  children,
}: {
  legend: string;
  children: ReactNode;
}) {
  return (
    <fieldset>
      <legend className="sr-only">{legend}</legend>
      {children}
    </fieldset>
  );
}
