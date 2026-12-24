/**
 * Server-only policy for the same-origin proxy: visitor identity and headers.
 *
 * Render's edge APPENDS the connecting visitor address to `X-Forwarded-For`
 * (Decision 64), so the RIGHTMOST entry is the one the platform added. A browser
 * may send any prefix it likes, but it cannot control the entry Render appends.
 * The proxy reads only that entry, validates it as an IP, and sends it to the
 * API with the shared secret. Every browser-supplied identity header is dropped:
 * the upstream request is built from an allowlist, never copied.
 *
 * The secret is server-only. It is read from the environment at request time and
 * never logged or returned to the browser.
 */
import { isIP } from "node:net";

export const WEB_PROXY_SECRET_HEADER = "x-web-proxy-secret";
export const WEB_PROXY_CLIENT_IP_HEADER = "x-client-ip";

/** Response headers the browser needs: cache validators, limits and errors. */
export const FORWARDED_RESPONSE_HEADERS = [
  "cache-control",
  "content-type",
  "etag",
  "retry-after",
  "x-ratelimit-limit",
  "x-ratelimit-remaining",
  "x-ratelimit-reset",
  "x-request-id",
] as const;

export function webProxySecret(): string | null {
  const raw = process.env.WEB_PROXY_SECRET;
  if (typeof raw !== "string" || raw.trim().length === 0) return null;
  return raw.trim();
}

/**
 * The visitor IP is the LAST entry of `X-Forwarded-For`: the address the Render
 * edge appended. Invalid, missing or multi-value input yields null, and the API
 * then falls back to its own socket-address bucketing.
 */
export function visitorIpFromForwardedFor(value: string | null): string | null {
  if (typeof value !== "string") return null;
  const entries = value.split(",");
  const last = entries[entries.length - 1]?.trim() ?? "";
  return isIP(last) !== 0 ? last : null;
}

/**
 * Build the upstream request headers from scratch. `if-none-match` is the only
 * browser request header relayed; it lets the API answer 304. Identity headers
 * are set only when the proxy has BOTH a server secret and a valid visitor IP.
 */
export function proxyRequestHeaders(input: {
  ifNoneMatch: string | null;
  hasBody: boolean;
  forwardedFor: string | null;
  secret: string | null;
}): Headers {
  const headers = new Headers();
  headers.set("Accept", "application/json");
  if (input.hasBody) headers.set("Content-Type", "application/json");
  if (input.ifNoneMatch) headers.set("If-None-Match", input.ifNoneMatch);

  if (input.secret) {
    const visitorIp = visitorIpFromForwardedFor(input.forwardedFor);
    if (visitorIp) {
      headers.set(WEB_PROXY_CLIENT_IP_HEADER, visitorIp);
      headers.set(WEB_PROXY_SECRET_HEADER, input.secret);
    }
  }
  return headers;
}

/** Copy only the allowed upstream response headers; drop everything else. */
export function proxyResponseHeaders(upstream: Headers): Headers {
  const headers = new Headers();
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}
