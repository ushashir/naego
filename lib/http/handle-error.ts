import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError } from "@/lib/http/errors";
import { logger } from "@/lib/logger";

type ProblemDetails = {
  type: string;
  title: string;
  status: number;
  detail?: string;
  requestId: string;
  errors?: { path: string; message: string }[];
};

function problemResponse(body: ProblemDetails): NextResponse {
  return NextResponse.json(body, {
    status: body.status,
    headers: { "Content-Type": "application/problem+json" },
  });
}

/**
 * Turns a thrown error into an RFC 7807 Problem Details response, per
 * docs/API.md section 1. Every route handler should catch into this
 * instead of building its own error response, so the shape of an error
 * is the same everywhere in the API.
 */
export function handleError(err: unknown, requestId: string): NextResponse {
  if (err instanceof ZodError) {
    return problemResponse({
      type: "https://naego.app/problems/validation-error",
      title: "Validation failed",
      status: 400,
      detail: err.issues[0]?.message,
      requestId,
      errors: err.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  if (err instanceof AppError) {
    return problemResponse({
      type: err.type,
      title: err.message,
      status: err.status,
      detail: err.detail,
      requestId,
    });
  }

  logger.error({ err, requestId }, "unhandled error");

  return problemResponse({
    type: "https://naego.app/problems/internal-error",
    title: "Something went wrong.",
    status: 500,
    detail: process.env.NODE_ENV === "production" ? undefined : String(err),
    requestId,
  });
}
