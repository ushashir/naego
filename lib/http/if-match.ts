import { AppError } from "./errors";

/** Parses the quoted version number from an If-Match header, per docs/API.md section 1. */
export function parseIfMatchVersion(header: string | null): number {
  if (!header) {
    throw new AppError(400, "https://naego.app/problems/validation-error", "If-Match header is required.");
  }
  const match = /^"?(\d+)"?$/.exec(header.trim());
  if (!match) {
    throw new AppError(
      400,
      "https://naego.app/problems/validation-error",
      'If-Match must be a version number, e.g. "3".',
    );
  }
  return Number(match[1]);
}
