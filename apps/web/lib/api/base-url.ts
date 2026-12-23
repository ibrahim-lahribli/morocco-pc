/**
 * The one place the API origin is read.
 *
 * Only server modules import this file — the proxy route in
 * `app/v1/[...path]/route.ts` and the share read in
 * `lib/api/server-recommendation.ts` — so the value is never in a client bundle:
 * the browser always calls its own origin and only the server calls the API host.
 *
 * There is no default on purpose. An unset `API_BASE_URL` is a deployment
 * error, and the proxy answers it as one on every request rather than guessing a
 * host and letting the caller see an unexplained 503. The name carries no
 * `NEXT_PUBLIC_` prefix on purpose: that prefix makes Next inline the value at
 * build time, while a plain variable is read from `process.env` when the request
 * arrives, so setting it in the server environment and restarting takes effect
 * without a rebuild.
 */
export function apiBaseUrl(): string | null {
  const raw = process.env.API_BASE_URL;
  if (typeof raw !== "string" || raw.trim().length === 0) return null;
  return raw.trim().replace(/\/+$/, "");
}
