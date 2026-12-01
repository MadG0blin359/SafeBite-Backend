import { z } from "zod";

export const chatBodySchema = z.object({
  message: z
    .string()
    .trim()
    .min(2, "Message must be at least 2 characters")
    .max(1000, "Message must not exceed 1000 characters"),
  productId: z.string().trim().min(1).max(128).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(1500),
      })
    )
    .max(6, "History may include at most 6 recent messages")
    .optional(),
});

export type ChatBodyInput = z.infer<typeof chatBodySchema>;
