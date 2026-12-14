/**
 * Same-origin proxy. The browser calls its own origin; this handler forwards
 * to NEXT_PUBLIC_API_BASE_URL. Only the ten contract paths are forwarded.
 */
import { API_BASE_URL } from "@/lib/api/base-url";
import { isAllowedPath } from "@/lib/api/paths";

export const dynamic = "force-dynamic";

const FORWARDED_HEADERS = [
  "content-type",
  "retry-after",
  "x-request-id",
] as const;

async function proxy(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await context.params;

  if (!isAllowedPath(path)) {
    return Response.json(
      { error: "NOT_FOUND", message: "Chemin non autorisé." },
      { status: 404 },
    );
  }

  const query = new URL(request.url).search;
  const target = `${API_BASE_URL}/${path.join("/")}${query}`;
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
