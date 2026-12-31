import { z } from "zod";

/** Free text of a training, in the library and on a session. */
export const trainingText = z.string().trim().max(4000);
export const trainingInput = z.object({
  title: z.string().trim().min(1).max(100),
  content: trainingText, // may be empty: the documents then say it all
});
/** Documents of the library: what they are called, and the type each is served as. */
export const TRAINING_FILE_TYPES = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
};
export function fileType(name: string): string | undefined {
  const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return Object.entries(TRAINING_FILE_TYPES).find(([e]) => e === extension)?.[1];
}
export const trainingFileName = z
  .string()
  .trim()
  .max(150)
  .refine((n) => !/[\\/\p{Cc}]/u.test(n) && /[^.]\.[^.]+$/.test(n) && !!fileType(n));
const MIB = 1024 * 1024;
export const MAX_TRAINING_FILE = 5 * MIB;
export const MAX_TRAINING_FILES = 5; // on one training
/** All documents together. They travel in base64 in the PC copy, which stops at 64 MiB. */
export const MAX_LIBRARY = 24 * MIB;

/** A document as a list shows it; its content is read apart. */
export const trainingFile = z.object({
  id: z.uuid(),
  name: z.string().max(150),
  size: z.number().int(),
});
export type TrainingFile = z.infer<typeof trainingFile>;
export const MAX_SESSION_FILES = 10; // on one session, from one or more trainings

export const trainingsSchema = z.object({
  trainings: z.array(
    trainingInput.extend({
      id: z.uuid(),
      authorId: z.uuid(),
      authorName: z.string(),
      updatedAt: z.string(),
      files: z.array(trainingFile),
    }),
  ),
});
export type Training = z.infer<typeof trainingsSchema>["trainings"][number];
/** Everyone reads the library; only the author and the office change an entry. */
export const canEditTraining = (user: { id: string; role: string }, t: { authorId: string }) =>
  user.role === "admin" || user.id === t.authorId;
