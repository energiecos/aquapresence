import { z } from "zod";

// The job title selects initial defaults only. Every request checks the granted action.
export const PERMISSIONS = [
  "payroll",
  "planning",
  "sessions",
  "roster",
  "closures",
  "notices",
  "trials",
  "club",
] as const;
export type Permission = (typeof PERMISSIONS)[number];
export const STAFF_PROFILES = ["coach", "president", "treasurer", "secretary", "sports"] as const;
export type StaffProfile = (typeof STAFF_PROFILES)[number];
export const permissionFields = {
  staffProfile: z.enum(STAFF_PROFILES).optional(),
  permissions: z
    .array(z.enum(PERMISSIONS))
    .max(PERMISSIONS.length)
    .refine((a) => new Set(a).size === a.length)
    .optional(),
  // An omitted restriction permits current teams only. An explicit [] permits none.
  grantGroups: z
    .array(z.uuid())
    .max(500)
    .refine((a) => new Set(a).size === a.length)
    .nullable()
    .optional(),
};
export const delegationSchema = z.object(permissionFields);
export type Delegation = z.infer<typeof delegationSchema>;
export const clubWide = (p: string) =>
  ["payroll", "notices", "closures", "trials", "club"].includes(p);
export function canAccess(
  user:
    | { role: string; grantGroups?: readonly string[] | null; permissions?: readonly string[] }
    | null
    | undefined,
  permission: Permission,
) {
  return (
    user?.role === "admin" ||
    (user?.role === "coach" &&
      (!clubWide(permission) || user.grantGroups == null) &&
      user.permissions?.includes(permission) === true)
  );
}
export function appliesToTeam(user: Delegation, id: string) {
  return user.grantGroups == null || user.grantGroups.includes(id);
}
