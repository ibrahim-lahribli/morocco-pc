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
  /** Seconds to wait, for a 429. See `parseRetryAfter`. */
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

/**
 * A `Retry-After` value as whole seconds to wait, per RFC 9110 section 10.2.3:
 * either a delay-seconds number or an HTTP-date measured against `now`. Absent,
 * blank, unparsable or negative input yields the 60-second default; a zero delay
 * or a date already in the past yields 0 so the retry is offered immediately.
 */
export function parseRetryAfter(
  raw: string | null | undefined,
  now = Date.now(),
): number {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value.length === 0) return 60;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) {
    // Checked before `Date.parse`, which reads "-5" as the year 5 BC.
    return seconds >= 0 ? Math.ceil(seconds) : 60;
  }
  const date = Date.parse(value);
  if (!Number.isFinite(date)) return 60;
  const remaining = Math.ceil((date - now) / 1000);
  return remaining > 0 ? remaining : 0;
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
    return {
      kind: "rate-limited",
      status,
      message,
      details: [],
      requestId,
      retryAfter: parseRetryAfter(headers.get("retry-after")),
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
