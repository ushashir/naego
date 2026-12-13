import { z } from "zod";
import { koboSchema } from "./money";

const ISO_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD.");

export const CreateEarmarkSchema = z.object({
  ownerContributorId: z.string().uuid(),
  name: z.string().min(1).max(200),
  targetAmount: koboSchema.optional(),
  dueDate: ISO_DATE.optional(),
});
export type CreateEarmarkInput = z.infer<typeof CreateEarmarkSchema>;
export type CreateEarmarkFormInput = z.input<typeof CreateEarmarkSchema>;

export const UpdateEarmarkSchema = CreateEarmarkSchema;
export type UpdateEarmarkInput = z.infer<typeof UpdateEarmarkSchema>;
export type UpdateEarmarkFormInput = z.input<typeof UpdateEarmarkSchema>;
