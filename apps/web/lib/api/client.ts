/**
 * Typed wrappers for the five operations the frontend uses. No runtime schema
 * validation: an unknown response key is ignored, and every field the contract
 * marks optional or nullable is treated as possibly absent by the view layer.
 */
import type { paths } from "./schema";
import {
  ApiError,
  failureFromResponse,
  networkFailure,
  type ApiFailure,
} from "./errors";

type Recommendation =
  paths["/v1/recommendations"]["post"]["responses"][200]["content"]["application/json"];
type Presets =
  paths["/v1/presets"]["get"]["responses"][200]["content"]["application/json"];
type MetaOptions =
  paths["/v1/meta/options"]["get"]["responses"][200]["content"]["application/json"];
type Health =
  paths["/v1/health"]["get"]["responses"][200]["content"]["application/json"];
type RecommendationRequest =
  paths["/v1/recommendations"]["post"]["requestBody"]["content"]["application/json"];

export type {
  Recommendation,
  Presets,
  MetaOptions,
  Health,
  RecommendationRequest,
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiError(networkFailure());
  }

  const text = await response.text();
  if (!response.ok) {
    throw new ApiError(
      failureFromResponse(response.status, text, response.headers),
    );
  }
  if (text.length === 0) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(networkFailure());
  }
}

export function getMetaOptions(): Promise<MetaOptions> {
  return request<MetaOptions>("/v1/meta/options", { cache: "no-store" });
}

export function getPresets(
  useCase: string,
  currency: string,
): Promise<Presets> {
  const query = new URLSearchParams({ use_case: useCase, currency });
  return request<Presets>(`/v1/presets?${query.toString()}`, {
    cache: "no-store",
  });
}

export function createRecommendation(
  body: RecommendationRequest,
): Promise<Recommendation> {
  return request<Recommendation>("/v1/recommendations", {
    method: "POST",
    body: JSON.stringify(body),
    cache: "no-store",
  });
}

export function getRecommendation(id: string): Promise<Recommendation> {
  return request<Recommendation>(
    `/v1/recommendations/${encodeURIComponent(id)}`,
    { cache: "no-store" },
  );
}

export function getHealth(): Promise<Health> {
  return request<Health>("/v1/health", { cache: "no-store" });
}

export { ApiError };
export type { ApiFailure };
