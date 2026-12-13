import { z } from "zod";

export const FundSettingsSchema = z.object({
  allowEarmarks: z.boolean(),
  allowObligations: z.boolean(),
  attributeInterest: z.boolean(),
  allowOverdraft: z.boolean(),
  categories: z.array(z.string().min(1)),
});
export type FundSettings = z.infer<typeof FundSettingsSchema>;

export const DEFAULT_FUND_SETTINGS: FundSettings = {
  allowEarmarks: false,
  allowObligations: false,
  attributeInterest: false,
  allowOverdraft: false,
  categories: [],
};

const FundStyleSchema = z.enum(["PooledSavings", "SharedWallet"]);
const ISO_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD.");

export const CreateFundSchema = z.object({
  name: z.string().min(1).max(200),
  institution: z.string().max(200).optional(),
  description: z.string().max(2000).optional(),
  currency: z
    .string()
    .length(3)
    .transform((v) => v.toUpperCase()),
  style: FundStyleSchema,
  startDate: ISO_DATE,
  settings: FundSettingsSchema.partial().optional(),
});
export type CreateFundInput = z.infer<typeof CreateFundSchema>;

/** PUT replaces the fund's core fields and settings wholesale, so it's the same shape as create. */
export const UpdateFundSchema = CreateFundSchema;
export type UpdateFundInput = z.infer<typeof UpdateFundSchema>;

export const GrantFundMemberSchema = z.object({
  userId: z.string().uuid(),
});
