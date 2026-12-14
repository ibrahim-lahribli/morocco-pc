/**
 * One discriminated failure model shared by the client, the hooks and the
 * alert primitive. Every branch below is a state the UI renders.
 */
export type ApiFailureKind =
  | "network"
  | "validation"
  | "rate-limited"
  | "unavailable"
  | "not-found"
  | "server";

export interface ApiFieldError {
  field: string;
  message: string;
}

export interface ApiFailure {
  kind: ApiFailureKind;
  status?: number;
  message: string;
  details: ApiFieldError[];
  requestId?: string;
  /** Seconds to wait, for a 429. Defaults to 60 when the header is absent. */
  retryAfter?: number;
}

interface ErrorBody {
  error?: unknown;
  message?: unknown;
  details?: unknown;
  request_id?: unknown;
}

function readDetails(value: unknown): ApiFieldError[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const field = (entry as { field?: unknown }).field;
    const message = (entry as { message?: unknown }).message;
    if (typeof field !== "string" || typeof message !== "string") return [];
    return [{ field, message }];
  });
}

function readBody(text: string): ErrorBody {
  try {
    const parsed = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

export function failureFromResponse(
  status: number,
  text: string,
  headers: Headers,
): ApiFailure {
  const body = readBody(text);
  const message =
    typeof body.message === "string" && body.message.length > 0
      ? body.message
      : `La requête a échoué (${status}).`;
  const requestId =
    typeof body.request_id === "string"
      ? body.request_id
      : (headers.get("x-request-id") ?? undefined);

  if (status === 422) {
    return {
      kind: "validation",
      status,
      message,
      details: readDetails(body.details),
      requestId,
    };
  }
  if (status === 429) {
    const header = Number(headers.get("retry-after"));
    return {
      kind: "rate-limited",
      status,
      message,
      details: [],
      requestId,
      retryAfter:
        Number.isFinite(header) && header > 0 ? Math.ceil(header) : 60,
    };
  }
  if (status === 503) {
    return { kind: "unavailable", status, message, details: [], requestId };
  }
  if (status === 404) {
    return { kind: "not-found", status, message, details: [], requestId };
  }
  return {
    kind: status >= 500 ? "server" : "network",
    status,
    message,
    details: [],
    requestId,
  };
}

export function networkFailure(): ApiFailure {
  return {
    kind: "network",
    message: "Impossible de joindre le serveur.",
    details: [],
  };
}

export class ApiError extends Error {
  readonly failure: ApiFailure;

  constructor(failure: ApiFailure) {
    super(failure.message);
    this.name = "ApiError";
    this.failure = failure;
  }
}
