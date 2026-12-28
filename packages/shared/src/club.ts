import { z } from "zod";

const png = z
  .string()
  .max(430_000)
  .regex(/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/);
export const clubSchema = z
  .object({
    revision: z.string().max(40),
    name: z.string().trim().min(1).max(56),
    welcome: z.string().trim().max(160),
    logo: z.object({ large: png, small: png, apple: png }).nullable(),
    favicon: png.nullable(),
    cover: z
      .string()
      .max(365_000)
      .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/)
      .nullable(),
  })
  .strict();

export type Club = z.infer<typeof clubSchema>;
export const defaultClub: Club = {
  revision: "default",
  name: "AquaPresence",
  welcome: "Accède aux séances et aux présences de ton club.",
  logo: null,
  favicon: null,
  cover: null,
};
