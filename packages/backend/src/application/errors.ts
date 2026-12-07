export type ApplicationErrorKind = "validation" | "authorization" | "conflict" | "not-found" | "unavailable";

export class ApplicationError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: unknown,
    readonly kind?: ApplicationErrorKind
  ) {
    super(message);
    this.name = "ApplicationError";
  }
}
