/**
 * Typed errors a route handler or server action can throw. handleError
 * (in handle-error.ts) maps each to the Problem Details response described
 * in docs/API.md section 1.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly type: string,
    message: string,
    public readonly detail?: string,
  ) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Sign-in required.") {
    super(401, "https://naego.app/problems/unauthorized", message);
  }
}

/** For a business-rule 400 that Zod's own shape validation can't express, e.g. "the debtor and creditor can't be the same contributor." */
export class ValidationError extends AppError {
  constructor(message: string, detail?: string) {
    super(400, "https://naego.app/problems/validation-error", message, detail);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You don't have access to this.") {
    super(403, "https://naego.app/problems/forbidden", message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Not found.") {
    super(404, "https://naego.app/problems/not-found", message);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, detail?: string) {
    super(409, "https://naego.app/problems/conflict", message, detail);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = "Too many attempts. Try again shortly.") {
    super(429, "https://naego.app/problems/too-many-requests", message);
  }
}
