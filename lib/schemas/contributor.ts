import { z } from "zod";
import { koboSchema } from "./money";

export const CreateContributorSchema = z.object({
  displayName: z.string().min(1).max(100),
  userId: z.string().uuid().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Expected a hex color like #3b82f6."),
  monthlyTarget: koboSchema.optional(),
});
/** The parsed shape (monthlyTarget as bigint), what lib/funds/contributors.ts works with. */
export type CreateContributorInput = z.infer<typeof CreateContributorSchema>;
/** The raw shape callers send (monthlyTarget as a kobo string), what actions.ts's parameter types use. */
export type CreateContributorFormInput = z.input<typeof CreateContributorSchema>;

export const DeleteContributorSchema = z.object({
  reason: z.string().min(1).max(500),
});
export type DeleteContributorInput = z.infer<typeof DeleteContributorSchema>;

export const UpdateContributorSchema = z.object({
  displayName: z.string().min(1).max(100).optional(),
  userId: z.string().uuid().nullable().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Expected a hex color like #3b82f6.").optional(),
  monthlyTarget: koboSchema.nullable().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateContributorInput = z.infer<typeof UpdateContributorSchema>;
export type UpdateContributorFormInput = z.input<typeof UpdateContributorSchema>;
