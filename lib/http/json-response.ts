import { NextResponse } from "next/server";
import { toJsonSafe } from "@/lib/db/json-safe";

/** NextResponse.json, but converts BigInt (money columns) to a string first, since JSON.stringify can't handle BigInt. */
export function jsonResponse(data: unknown, init?: { status?: number }): NextResponse {
  return NextResponse.json(toJsonSafe(data), init);
}
