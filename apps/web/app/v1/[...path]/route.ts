/**
 * Same-origin proxy. The browser calls its own origin; this handler forwards
 * to API_BASE_URL. Only the ten contract paths are forwarded, and a
 * missing base URL is answered as a named server error instead of a guess at
 * localhost.
 *
 * Visitor identity is taken from `CF-Connecting-IP` ONLY and only when it is one
 * valid IP address, then sent with a server-side shared secret. This assumes the
 * web service is behind Cloudflare (as on Render) and must be verified on the
 * deployed service before `WEB_PROXY_SECRET` is set. A missing or invalid header
 * sends no `X-Client-IP`; the proxy never falls back to `X-Forwarded-For` or
 * `True-Client-IP`. Any identity header from the browser is dropped; the
 * upstream headers are built fresh. Cache validators and rate-limit headers are
 * relayed back so the browser can use 304 and read the API's own limits.
 */
import { apiBaseUrl } from "@/lib/api/base-url";
import { isAllowedPath } from "@/lib/api/paths";
import {
  CF_CONNECTING_IP_HEADER,
  proxyRequestHeaders,
  proxyResponseHeaders,
  webProxySecret,
} from "@/lib/api/proxy-policy";

export const dynamic = "force-dynamic";

/**
 * The catch-all sits under `app/v1/`, so its `path` param starts AFTER the
 * `/v1` prefix. The allowlist and the upstream URL are contract-shaped and carry
 * the prefix, so it is re-added here — without it every request is refused.
 */
async function proxy(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await context.params;
  const segments = ["v1", ...path];

  if (!isAllowedPath(segments)) {
    return Response.json(
      { error: "NOT_FOUND", message: "Chemin non autorisé." },
      { status: 404 },
    );
  }

  const base = apiBaseUrl();
  if (base === null) {
    return Response.json(
      {
        error: "API_BASE_URL_NOT_SET",
        message:
          "Configuration serveur incomplète : API_BASE_URL n'est pas défini.",
      },
      { status: 503 },
    );
  }

  const query = new URL(request.url).search;
  const target = `${base}/${segments.join("/")}${query}`;
  const body =
    request.method === "GET" || request.method === "HEAD"
      ? undefined
      : await request.text();

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers: proxyRequestHeaders({
        ifNoneMatch: request.headers.get("if-none-match"),
        hasBody: Boolean(body),
        cfConnectingIp: request.headers.get(CF_CONNECTING_IP_HEADER),
        secret: webProxySecret(),
      }),
      body,
      cache: "no-store",
    });
  } catch {
    return Response.json(
      { error: "UPSTREAM_UNAVAILABLE", message: "Service indisponible." },
      { status: 503 },
    );
  }

  const headers = proxyResponseHeaders(upstream.headers);
  const payload = await upstream.text();
  return new Response(payload.length > 0 ? payload : null, {
    status: upstream.status,
    headers,
  });
}

export function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  return proxy(request, context);
}

export function POST(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  return proxy(request, context);
}
