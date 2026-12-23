/**
 * Server-side read of one stored recommendation, used by `/c/[id]` so the route
 * can answer with a real status and server-rendered content.
 *
 * This module is imported only from a Server Component. It reads the API origin
 * through `apiBaseUrl()` and calls the upstream directly rather than looping
 * back through the app's own `/v1` proxy, which exists for browser traffic and
 * would answer a loopback request with the same status without the route being
 * able to distinguish an unknown id from an outage.
 *
 * The three outcomes are deliberately separate: a readable body is `ok`, an
 * upstream 404 is `not-found` and everything else throws. A timeout, a refused
 * connection, an empty base URL or a non-JSON body are failures, never a
 * not-found, so a shared page never announces a valid configuration as gone.
 */
import { apiBaseUrl } from "./base-url.ts";
import {
  ApiError,
  failureFromResponse,
  networkFailure,
} from "./errors.ts";
import type { Recommendation } from "./client.ts";

export type SharedRecommendation =
  | { status: "ok"; data: Recommendation }
  | { status: "not-found" };

/** A cold upstream wake is documented as taking about thirty seconds. */
export const SHARED_FETCH_TIMEOUT_MS = 30_000;

export async function getSharedRecommendation(
  id: string,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<SharedRecommendation> {
  const base = apiBaseUrl();
  if (!base) {
    throw new ApiError({
      kind: "unavailable",
      status: 503,
      message: "Le service de recommandation n'est pas configuré.",
      details: [],
    });
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? SHARED_FETCH_TIMEOUT_MS;
  const url = `${base}/v1/recommendations/${encodeURIComponent(id)}`;

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new ApiError(networkFailure());
  }

  if (response.status === 404) return { status: "not-found" };

  const text = await response.text();
  if (!response.ok) {
    throw new ApiError(
      failureFromResponse(response.status, text, response.headers),
    );
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ApiError(networkFailure());
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new ApiError(networkFailure());
  }
  return { status: "ok", data: data as Recommendation };
}
