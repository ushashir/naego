import { z } from "zod";

export const CreateUserSchema = z.object({
  email: z.string().email(),
  temporaryPassword: z.string().min(8, "Temporary password must be at least 8 characters."),
  role: z.enum(["Admin", "Viewer"]),
});
export type CreateUserInput = z.infer<typeof CreateUserSchema>;

export const UpdateUserSchema = z.object({
  role: z.enum(["Admin", "Viewer"]).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateUserInput = z.infer<typeof UpdateUserSchema>;
