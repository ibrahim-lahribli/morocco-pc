/**
 * Money formatting for the MAD amounts the design shows.
 *
 * ICU's French grouping separator is a narrow no-break space (U+202F). At the
 * label sizes this screen uses it renders almost invisibly — "10 000" reads as
 * "10000" — so either separator ICU may return is normalised to U+00A0: the
 * same non-breaking space with a real width, which is what the design paints.
 *
 * One formatter instance, because constructing it per render is measurable in a
 * list.
 */
const formatter = new Intl.NumberFormat("fr-FR", {
  maximumFractionDigits: 0,
});

export function formatMad(amount: number): string {
  return formatter.format(amount).replace(/[\u00a0\u202f]/g, "\u00a0");
}
