import { z } from "zod";
import { koboSchema } from "./money";

const ISO_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD.");

export const CreateObligationSchema = z.object({
  debtorContributorId: z.string().uuid(),
  creditorContributorId: z.string().uuid().optional(),
  amount: koboSchema,
  reason: z.string().min(1).max(500),
  incurredOn: ISO_DATE,
  dueDate: ISO_DATE.optional(),
});
export type CreateObligationInput = z.infer<typeof CreateObligationSchema>;
export type CreateObligationFormInput = z.input<typeof CreateObligationSchema>;

export const SettleObligationSchema = z.object({
  transactionId: z.string().uuid(),
  amount: koboSchema,
});
export type SettleObligationInput = z.infer<typeof SettleObligationSchema>;
export type SettleObligationFormInput = z.input<typeof SettleObligationSchema>;
