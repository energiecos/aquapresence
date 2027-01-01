import { z } from "zod";
import { parseDateFr } from "./dates.js";
import { createSwimmerInput, emergencyContact, idSchema } from "./schemas.js";

/** A blank date clears the optional field. Older records often only specify a year. */
export function parseBirth(text: string) {
  const value = text.trim();
  const yearOnly = /^\d{4}$/.test(value);
  const frenchDate = value.replace(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
    (_, day: string, month: string, year: string) =>
      [day.padStart(2, "0"), month.padStart(2, "0"), year].join("/"),
  );
  const birthDate = yearOnly || !value ? null : (parseDateFr(frenchDate) ?? value);
  const birthYear = yearOnly ? Number(value) : birthDate ? Number(birthDate.slice(0, 4)) : null;
  if (
    !createSwimmerInput.shape.birthDate.safeParse(birthDate).success ||
    !createSwimmerInput.shape.birthYear.safeParse(birthYear).success
  )
    return null;
  return { birthYear, birthDate };
}

export const MAX_IMPORT_ROWS = 1000;
const cell = z.string().trim().max(256);
const row = z.object({
  line: z.number().int().positive(),
  firstName: cell,
  lastName: cell,
  birth: cell,
  group: cell,
  contact: cell.optional(),
  phone: cell.optional(),
});

export const importSwimmersInput = z.object({
  rows: z.array(row).min(1).max(MAX_IMPORT_ROWS),
  defaultGroupId: idSchema.optional(),
  confirmation: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});

export const importSwimmersResponse = z.object({
  results: z.array(
    z.object({
      groupName: z.string(),
      status: z.enum(["ready", "update", "duplicate", "error"]),
      message: z.string().optional(),
      contact: emergencyContact.optional(), // as it will be saved
    }),
  ),
  confirmation: z.string().optional(),
  newGroups: z.array(z.string()).default([]),
  created: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative().default(0), // cards that only lacked a contact
});
export type ImportRow = z.infer<typeof row>;
export type ImportSwimmersInput = z.infer<typeof importSwimmersInput>;
export type ImportSwimmersResponse = z.infer<typeof importSwimmersResponse>;
