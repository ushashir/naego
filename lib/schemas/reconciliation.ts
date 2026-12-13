import { z } from "zod";
import { koboSchema } from "./money";

const ISO_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD.");

export const CreateReconciliationSchema = z.object({
  asOfDate: ISO_DATE,
  statementBalance: koboSchema,
  note: z.string().max(2000).optional(),
});
export type CreateReconciliationInput = z.infer<typeof CreateReconciliationSchema>;
export type CreateReconciliationFormInput = z.input<typeof CreateReconciliationSchema>;
