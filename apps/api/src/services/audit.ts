import { uuidv7, type auditQuery } from "@aquapresence/shared";
import { count, desc, eq, getTableColumns } from "drizzle-orm";
import type { z } from "zod";
import type { Db, DbLike } from "../db/index.js";
import { auditLog, users } from "../db/schema.js";

/** Actions: user.create|update|deactivate|reset-password|sign-out, group.*, slot.*, season.create|activate|close, session.*, swimmer.*. */
export function audit(
  db: DbLike,
  userId: string,
  action: string,
  entity: string,
  entityId: string,
  payload?: object,
): void {
  db.insert(auditLog)
    .values({
      id: uuidv7(),
      userId,
      action,
      entity,
      entityId,
      payloadJson: payload ? JSON.stringify(payload) : null,
      createdAt: new Date().toISOString(),
    })
    .run();
}

export function listAudit(db: Db, q: z.infer<typeof auditQuery>) {
  const where = q.action ? eq(auditLog.action, q.action) : undefined;
  const rows = db
    .select({ ...getTableColumns(auditLog), userName: users.displayName })
    .from(auditLog)
    .innerJoin(users, eq(users.id, auditLog.userId))
    .where(where)
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id)) // ids are UUID v7: time-ordered tie-break
    .limit(q.pageSize)
    .offset((q.page - 1) * q.pageSize)
    .all();
  const total = db.select({ n: count() }).from(auditLog).where(where).get()!.n;
  const items = rows.map(({ payloadJson, ...r }) => ({
    ...r,
    payload: payloadJson ? (JSON.parse(payloadJson) as unknown) : null,
  }));
  return { items, total, page: q.page, pageSize: q.pageSize };
}
