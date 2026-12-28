import { z } from "zod";

/** Free text of a training, in the library and on a session. */
export const trainingText = z.string().trim().max(4000);
export const trainingInput = z.object({
  title: z.string().trim().min(1).max(100),
  content: trainingText.min(1),
});
export const trainingsSchema = z.object({
  trainings: z.array(
    trainingInput.extend({
      id: z.uuid(),
      authorId: z.uuid(),
      authorName: z.string(),
      updatedAt: z.string(),
    }),
  ),
});
export type Training = z.infer<typeof trainingsSchema>["trainings"][number];
/** Everyone reads the library; only the author and the office change an entry. */
export const canEditTraining = (user: { id: string; role: string }, t: { authorId: string }) =>
  user.role === "admin" || user.id === t.authorId;
