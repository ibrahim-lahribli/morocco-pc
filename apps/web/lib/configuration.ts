/**
 * The step-3 label for the public, read-only route. The absolute URL is built
 * in the browser, where the origin is known; nothing here claims a host.
 */
export function sharePath(id: string): string {
  return `/c/${id}`;
}

export function shareUrl(id: string): string {
  const path = sharePath(id);
  if (typeof window === "undefined") return path;
  return `${window.location.origin}${path}`;
}

export function formatGeneratedAt(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}
