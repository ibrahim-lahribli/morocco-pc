/**
 * Same-origin proxy. The browser calls its own origin; this handler forwards
 * to NEXT_PUBLIC_API_BASE_URL. Only the ten contract paths are forwarded, and a
 * missing base URL is answered as a named server error instead of a guess at
 * localhost.
 */
import { apiBaseUrl } from "@/lib/api/base-url";
import { isAllowedPath } from "@/lib/api/paths";

export const dynamic = "force-dynamic";

const FORWARDED_HEADERS = [
  "content-type",
  "retry-after",
  "x-request-id",
] as const;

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
          "Configuration serveur incomplète : NEXT_PUBLIC_API_BASE_URL n'est pas défini.",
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
      headers: {
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body,
      cache: "no-store",
    });
  } catch {
    return Response.json(
      { error: "UPSTREAM_UNAVAILABLE", message: "Service indisponible." },
      { status: 503 },
    );
  }

  const headers = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }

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
