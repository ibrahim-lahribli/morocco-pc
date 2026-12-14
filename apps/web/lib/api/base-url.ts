/**
 * The one place the API origin is read.
 *
 * Only the proxy route imports this module, so the value is never inlined into
 * a client bundle: the browser always calls its own origin.
 */
export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:3000"
).replace(/\/+$/, "");
