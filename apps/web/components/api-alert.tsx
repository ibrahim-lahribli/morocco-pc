import type { ApiFailure } from "@/lib/api/errors";
import { COPY } from "@/lib/constants";

/**
 * One failure rendering for every API branch: validation details inline, a
 * rate-limit countdown, one service-unavailable state, and a retry action for
 * everything transient. A request id is printed when the server sent one.
 *
 * `countdown` is the caller's remaining wait. When it is absent the label still
 * states `failure.retryAfter` but the button stays enabled: an untracked wait is
 * worse than a too-early retry, so the retry is never locked by a number nobody
 * is counting down.
 */
export function ApiAlert({
  failure,
  countdown,
  onRetry,
}: {
  failure: ApiFailure;
  countdown?: number;
  onRetry: () => void;
}) {
  if (failure.kind === "rate-limited") {
    return (
      <div
        role="alert"
        data-testid="api-error"
        data-kind="rate-limited"
        className="rounded-[16px] border border-surface-2 bg-card p-4"
      >
        <p className="text-[13px] font-bold text-ink">
          {COPY.rateLimited} {countdown ?? failure.retryAfter ?? 60}
          {COPY.seconds}
        </p>
        <button
          type="button"
          onClick={onRetry}
          disabled={(countdown ?? 0) > 0}
          className="mt-2 text-[12px] font-semibold text-teal underline disabled:opacity-50"
        >
          {COPY.retry}
        </button>
      </div>
    );
  }

  if (failure.kind === "unavailable") {
    return (
      <div
        role="alert"
        data-testid="api-error"
        data-kind="unavailable"
        className="rounded-[16px] border border-surface-2 bg-card p-4"
      >
        <p className="text-[13px] font-bold text-ink">{COPY.serviceUnavailable}</p>
        <p className="mt-1 text-[12px] text-ink-muted">
          Le moteur de recommandation ne peut pas répondre pour le moment.
          Réessayez dans quelques minutes.
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-2 text-[12px] font-semibold text-teal underline"
        >
          {COPY.retry}
        </button>
      </div>
    );
  }

  return (
    <div
      role="alert"
      data-testid="api-error"
      data-kind={failure.kind}
      className="rounded-[16px] border border-surface-2 bg-card p-4"
    >
      <p className="text-[13px] font-bold text-ink">{failure.message}</p>

      {failure.details.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-1 text-[12px] text-ink-muted">
          {failure.details.map((detail) => (
            <li key={`${detail.field}-${detail.message}`}>
              <span className="font-semibold text-ink">{detail.field}</span> :{" "}
              {detail.message}
            </li>
          ))}
        </ul>
      ) : null}

      {failure.requestId ? (
        <p data-testid="request-id" className="mt-2 text-[11px] text-ink-muted">
          Référence : {failure.requestId}
        </p>
      ) : null}

      <button
        type="button"
        onClick={onRetry}
        className="mt-2 text-[12px] font-semibold text-teal underline"
      >
        {COPY.retry}
      </button>
    </div>
  );
}
