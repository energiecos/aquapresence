export const ROLES = ["admin", "coach"] as const;
export type Role = (typeof ROLES)[number];

export const ATTENDANCE_STATUSES = ["present", "absent", "excuse", "retard"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const SEASON_STATUSES = ["planned", "active", "closed"] as const;
export type SeasonStatus = (typeof SEASON_STATUSES)[number];

export const SESSION_STATUSES = ["planned", "done", "cancelled"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const ERROR_CODES = [
  "SESSION_UNASSIGNED",
  "SESSION_TAKEN",
  "SESSION_LOCKED",
  "NOT_SESSION_COACH",
  "SEASON_CLOSED",
  "SESSION_CANCELLED",
  "ALREADY_SESSION_COACH",
  "UNAUTHENTICATED",
  "INVALID_CREDENTIALS",
  "FORBIDDEN",
  "PASSWORD_CHANGE_REQUIRED",
  "CSRF_REQUIRED",
  "RATE_LIMITED",
  "VALIDATION_ERROR",
  "NOT_FOUND",
  "CONFLICT",
  "INTERNAL_ERROR",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
