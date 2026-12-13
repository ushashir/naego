import { z } from "zod";
import { koboFromJson } from "@/lib/money";

/** A kobo amount as it travels over JSON: a non-negative integer string. */
export const koboSchema = z
  .string()
  .regex(/^\d+$/, "Must be a non-negative integer string of kobo.")
  .transform((value) => koboFromJson(value));
