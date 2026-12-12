export type ApiErrorKind = "network" | "timeout" | "http" | "parse" | "aborted";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;

  constructor(kind: ApiErrorKind, message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
  }
}

export const isAbort = (error: unknown) => error instanceof ApiError && error.kind === "aborted";

/** A plain-English message for any failure, suitable for an alert. */
export function describeError(error: unknown, timeoutMs: number): string {
  if (!(error instanceof ApiError)) return "Something went wrong while loading data from GBIF.";
  switch (error.kind) {
    case "network":
      return "Could not reach GBIF. Check your internet connection and try again.";
    case "timeout":
      return `GBIF did not respond within ${Math.round(timeoutMs / 1000)} seconds. The service may be busy.`;
    case "parse":
      return "GBIF sent a response that could not be read.";
    case "aborted":
      return "The request was cancelled.";
    case "http":
      if (error.status === 429) return "GBIF is receiving too many requests right now (HTTP 429). Wait a moment and try again.";
      if (error.status !== undefined && error.status >= 500) return `GBIF is having a problem (HTTP ${error.status}). Try again in a moment.`;
      return `GBIF could not answer this request (HTTP ${error.status ?? "error"}).`;
  }
}
