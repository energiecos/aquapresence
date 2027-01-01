import { canAccess, type Permission } from "@aquapresence/shared";
import type { FastifyRequest } from "fastify";
import { requireAdmin, requireAuth } from "./auth.js";

// Explicit method + matched route only. New routes are admin-only by default.
const routes: ReadonlyMap<string, readonly Permission[]> = new Map<string, readonly Permission[]>([
  ["GET /api/admin/overview", ["club"]],
  ["GET /api/admin/planning", ["planning"]],
  ["GET /api/admin/planning.pdf", ["planning"]],
  ["POST /api/admin/sessions/remove", ["sessions"]],
  ["POST /api/admin/sessions/restore", ["sessions"]],
  ["POST /api/admin/roster/export", ["roster"]],
  ["GET /api/admin/seasons", ["payroll"]],
  ["GET /api/admin/payroll", ["payroll"]],
  ["GET /api/admin/payroll.xlsx", ["payroll"]],
  ["POST /api/admin/payroll/rates", ["payroll"]],
  ["PATCH /api/admin/payroll/rates/:id", ["payroll"]],
  ["DELETE /api/admin/payroll/rates/:id", ["payroll"]],
  ["GET /api/admin/calendar", ["closures", "notices"]],
  ["POST /api/admin/calendar/closures", ["closures"]],
  ["PATCH /api/admin/calendar/closures/:id", ["closures"]],
  ["DELETE /api/admin/calendar/closures/:id", ["closures"]],
  ["POST /api/admin/calendar/notices", ["notices"]],
  ["PATCH /api/admin/calendar/notices/:id", ["notices"]],
  ["DELETE /api/admin/calendar/notices/:id", ["notices"]],
]);
export async function requireAdministration(req: FastifyRequest) {
  const permissions = routes.get(req.method + " " + req.routeOptions.url);
  if (!permissions) return requireAdmin(req);
  await requireAuth(req);
  if (!permissions.some((permission) => canAccess(req.user, permission))) return requireAdmin(req);
}
