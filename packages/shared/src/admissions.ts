import { z } from "zod";
import { idSchema, dateSchema, createSwimmerInput } from "./schemas.js";
export const limitRule = z
  .object({ groupId: idSchema, minimum: z.int().min(0), maximum: z.int().min(1).max(2000) })
  .refine((r) => r.minimum <= r.maximum);
export const candidateSchema = z.object({
  id: idSchema,
  groupId: idSchema,
  firstName: z.string(),
  lastName: z.string(),
  birthYear: z.int().nullable(),
  rank: z.int(),
  revision: idSchema,
  createdAt: z.string(),
  trialSession: idSchema.nullable(),
  trialDate: dateSchema.nullable(),
  outcome: z.enum(["present", "absent", "declined"]).nullable(),
  converted: z.boolean(),
});
export const addCandidate = createSwimmerInput.pick({
  groupId: true,
  firstName: true,
  lastName: true,
  birthYear: true,
});
export type Candidate = z.infer<typeof candidateSchema>;
type Capacity = z.infer<typeof limitRule>;
export type Places = {
  today: string;
  groups: {
    id: string;
    name: string;
    count: number;
    peak: number;
    limit: Capacity | null;
    waiting: number;
    trials: number;
    converted: number;
  }[];
  queue: Candidate[];
  sessions: { id: string; groupId: string; date: string; start: string }[];
};
