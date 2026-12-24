/**
 * Server-only policy for the same-origin proxy: visitor identity and headers.
 *
 * The proxy reads the visitor IP from `CF-Connecting-IP` ONLY and accepts one
 * valid IP address (IPv4 or IPv6). It assumes public requests reach the web
 * service through Render's Cloudflare edge, which sets that header; private-
 * network requests bypass Cloudflare and can supply it themselves, so verify
 * that boundary on the deployed service before setting `WEB_PROXY_SECRET`.
 * A missing, blank, multi-value or invalid header yields no `X-Client-IP`; the
 * API falls back to `request.ip`. The proxy NEVER falls back to
 * `X-Forwarded-For` or `True-Client-IP`, and every browser-supplied identity
 * header is dropped: the upstream request is built from an allowlist.
 *
 * The secret is server-only. It is read from the environment at request time and
 * never logged or returned to the browser.
 */
import { isIP } from "node:net";

export const WEB_PROXY_SECRET_HEADER = "x-web-proxy-secret";
export const WEB_PROXY_CLIENT_IP_HEADER = "x-client-ip";
export const CF_CONNECTING_IP_HEADER = "cf-connecting-ip";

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
 * The visitor IP is the single address in `CF-Connecting-IP`: the address the
 * Cloudflare edge sets. A list, blank, invalid or missing value yields null,
 * and the API then falls back to its own socket-address bucketing.
 */
export function visitorIpFromCfConnectingIp(value: string | null): string | null {
  if (typeof value !== "string") return null;
  const candidate = value.trim();
  if (candidate.length === 0) return null;
  return isIP(candidate) !== 0 ? candidate : null;
}

/**
 * Build the upstream request headers from scratch. `if-none-match` is the only
 * browser request header relayed; it lets the API answer 304. Identity headers
 * are set only when the proxy has BOTH a server secret and a valid
 * `CF-Connecting-IP`; `X-Forwarded-For` and `True-Client-IP` are never read.
 */
export function proxyRequestHeaders(input: {
  ifNoneMatch: string | null;
  hasBody: boolean;
  cfConnectingIp: string | null;
  secret: string | null;
}): Headers {
  const headers = new Headers();
  headers.set("Accept", "application/json");
  if (input.hasBody) headers.set("Content-Type", "application/json");
  if (input.ifNoneMatch) headers.set("If-None-Match", input.ifNoneMatch);

  if (input.secret) {
    const visitorIp = visitorIpFromCfConnectingIp(input.cfConnectingIp);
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
