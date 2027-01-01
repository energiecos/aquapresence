import { z } from "zod";
import { idSchema, isoSchema, dateSchema, timeSchema } from "./schemas.js";

export const MESSAGE_KINDS = ["club", "app", "group", "private", "report"] as const;
export const MESSAGE_STATES = ["new", "review", "done"] as const;
export const messageView = z.enum(["idees", "groupes", "prive", "signalements"]);
const text = z.string().trim().min(1).max(1600);
export const createMessage = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.enum(["club", "app"]), body: text }),
  z.strictObject({ kind: z.literal("report"), sessionId: idSchema, body: text }),
  z.strictObject({ kind: z.literal("private"), sessionId: idSchema.optional(), body: text }),
  z.strictObject({
    kind: z.literal("group"),
    groupId: idSchema,
    sessionId: idSchema.optional(),
    body: text,
  }),
]);
export const messageUpdate = z.strictObject({
  status: z.enum(MESSAGE_STATES),
  reply: z.string().trim().max(1600),
  updatedAt: isoSchema,
});
export const messagesQuery = z.strictObject({
  view: z.enum([...messageView.options, "tout"]), // « tout »: one list, whatever the kind
  groupId: idSchema.optional(),
  openOnly: z.literal("1").optional(),
  archived: z.literal("1").optional(),
  page: z.coerce.number().int().positive().max(100000).default(1),
});
export const messagesResponse = z.object({
  groups: z.array(z.object({ id: idSchema, name: z.string() })),
  total: z.number().int().nonnegative(),
  items: z.array(
    z.object({
      id: idSchema,
      authorId: idSchema,
      unread: z.boolean().default(false),
      author: z.string(),
      body: z.string(),
      status: z.enum(MESSAGE_STATES),
      kind: z.enum(MESSAGE_KINDS),
      reply: z.string().nullable(),
      createdAt: isoSchema,
      updatedAt: isoSchema,
      groupName: z.string().nullable(),
      date: dateSchema.nullable(),
      startTime: timeSchema.nullable(),
    }),
  ),
});
export const MESSAGES_PER_PAGE = 20;
export type MessageView = z.infer<typeof messageView>;
export type MessageResponse = z.infer<typeof messagesResponse>;
export type ClubMessage = MessageResponse["items"][number];
