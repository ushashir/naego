import { z } from "zod";
import { koboSchema } from "./money";

const ISO_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD.");
const TransactionTypeSchema = z.enum([
  "OpeningBalance",
  "Contribution",
  "Interest",
  "Withdrawal",
  "EarmarkDeposit",
  "EarmarkRelease",
  "Adjustment",
]);
const AdjustmentDirectionSchema = z.enum(["Credit", "Debit"]);

const BaseTransactionSchema = z.object({
  type: TransactionTypeSchema,
  amount: koboSchema,
  direction: AdjustmentDirectionSchema.optional(),
  valueDate: ISO_DATE,
  dateApproximate: z.boolean().optional().default(false),
  contributorId: z.string().uuid().optional(),
  earmarkId: z.string().uuid().optional(),
  category: z.string().min(1).max(100).optional(),
  note: z.string().max(2000).optional(),
  reference: z.string().max(200).optional(),
  attachmentKey: z.string().max(500).optional(),
});

/**
 * Mirrors the `transaction_type_shape` database CHECK constraint
 * (prisma/migrations/20261211175051_transaction_check_constraints) so
 * a bad shape is a clean 400 here rather than a raw constraint
 * violation surfacing as a 500 from the database.
 */
function checkShape(data: z.infer<typeof BaseTransactionSchema>, ctx: z.RefinementCtx): void {
  const fail = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });

  switch (data.type) {
    case "OpeningBalance":
    case "Interest":
      if (data.contributorId) fail("contributorId", `${data.type} cannot have a contributor.`);
      if (data.earmarkId) fail("earmarkId", `${data.type} cannot have an earmark.`);
      if (data.category) fail("category", `${data.type} cannot have a category.`);
      if (data.direction) fail("direction", `${data.type} cannot have a direction.`);
      break;
    case "Contribution":
      if (!data.contributorId) fail("contributorId", "Contribution requires a contributor.");
      if (data.earmarkId) fail("earmarkId", "Contribution cannot have an earmark.");
      if (data.category) fail("category", "Contribution cannot have a category.");
      if (data.direction) fail("direction", "Contribution cannot have a direction.");
      break;
    case "Withdrawal":
      if (data.earmarkId) fail("earmarkId", "Withdrawal cannot have an earmark.");
      if (!data.category) fail("category", "Withdrawal requires a category.");
      if (data.direction) fail("direction", "Withdrawal cannot have a direction.");
      break;
    case "EarmarkDeposit":
      if (!data.contributorId) fail("contributorId", "EarmarkDeposit requires a contributor.");
      if (!data.earmarkId) fail("earmarkId", "EarmarkDeposit requires an earmark.");
      if (data.category) fail("category", "EarmarkDeposit cannot have a category.");
      if (data.direction) fail("direction", "EarmarkDeposit cannot have a direction.");
      break;
    case "EarmarkRelease":
      if (!data.earmarkId) fail("earmarkId", "EarmarkRelease requires an earmark.");
      if (data.direction) fail("direction", "EarmarkRelease cannot have a direction.");
      break;
    case "Adjustment":
      if (!data.direction) fail("direction", "Adjustment requires a direction (Credit or Debit).");
      break;
  }
}

function notInTheFuture(data: { valueDate: string }, ctx: z.RefinementCtx): void {
  const today = new Date().toISOString().slice(0, 10);
  if (data.valueDate > today) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["valueDate"], message: "Value date cannot be in the future." });
  }
}

export const CreateTransactionSchema = BaseTransactionSchema.superRefine((data, ctx) => {
  checkShape(data, ctx);
  notInTheFuture(data, ctx);
});
export type CreateTransactionInput = z.infer<typeof CreateTransactionSchema>;
export type CreateTransactionFormInput = z.input<typeof CreateTransactionSchema>;

/** PUT replaces the transaction wholesale, so it's the same shape as create. */
export const UpdateTransactionSchema = CreateTransactionSchema;
export type UpdateTransactionInput = z.infer<typeof UpdateTransactionSchema>;
export type UpdateTransactionFormInput = z.input<typeof UpdateTransactionSchema>;

export const DeleteTransactionSchema = z.object({
  reason: z.string().min(1).max(500),
});

export const TransactionFilterSchema = z.object({
  from: ISO_DATE.optional(),
  to: ISO_DATE.optional(),
  contributorId: z.string().uuid().optional(),
  type: TransactionTypeSchema.optional(),
  earmarkId: z.string().uuid().optional(),
  minAmount: koboSchema.optional(),
  maxAmount: koboSchema.optional(),
});
export type TransactionFilter = z.infer<typeof TransactionFilterSchema>;
