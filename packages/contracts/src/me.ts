import { z } from "zod";

/** `GET /api/v1/me`: the signed-in user's identity and profile. */
export const meResponseSchema = z.object({
  id: z.uuid(),
  email: z.string().min(1),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
});

export type MeResponse = z.infer<typeof meResponseSchema>;
