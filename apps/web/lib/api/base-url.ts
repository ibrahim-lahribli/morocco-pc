/**
 * The one place the API origin is read.
 *
 * Only the proxy route imports this module, so the value is never inlined into
 * a client bundle: the browser always calls its own origin.
 *
 * There is no default on purpose. An unset `NEXT_PUBLIC_API_BASE_URL` is a
 * deployment error, and the proxy answers it as one on every request rather than
 * guessing a host and letting the caller see an unexplained 503. Next inlines
 * `NEXT_PUBLIC_*` at compile time, so the variable must be present when the
 * server is built or started, not only when it is deployed.
 */
export function apiBaseUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (typeof raw !== "string" || raw.trim().length === 0) return null;
  return raw.trim().replace(/\/+$/, "");
}
