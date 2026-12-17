export type FieldErrors = Record<string, string[]>;

export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fieldErrors?: FieldErrors;

  constructor(
    message: string,
    options: { status?: number; code?: string; fieldErrors?: FieldErrors } = {},
  ) {
    super(message);
    this.name = "AppError";
    this.status = options.status ?? 400;
    this.code = options.code ?? "BAD_REQUEST";
    this.fieldErrors = options.fieldErrors;
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "You must sign in to continue.") {
    super(message, { status: 401, code: "UNAUTHORIZED" });
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to perform this action.") {
    super(message, { status: 403, code: "FORBIDDEN" });
    this.name = "ForbiddenError";
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Record not found.") {
    super(message, { status: 404, code: "NOT_FOUND" });
    this.name = "NotFoundError";
  }
}

export class ConflictError extends AppError {
  constructor(message = "That operation conflicts with the current state.") {
    super(message, { status: 409, code: "CONFLICT" });
    this.name = "ConflictError";
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = "This capability is not configured.") {
    super(message, { status: 503, code: "UNAVAILABLE" });
    this.name = "ServiceUnavailableError";
  }
}
