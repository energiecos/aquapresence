import {
  dayFr,
  appliesToTeam,
  dateSchema,
  idSchema,
  MAX_IMPORT_ROWS,
  toParisDate,
} from "@aquapresence/shared";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { enrollments, groups, swimmers, trials } from "../db/schema.js";
import { AppError } from "../errors.js";
import { visibleGroups } from "./access.js";
import { audit } from "./audit.js";
import { renderCsv, type Table } from "./exports.js";

export function registerRoster(app: FastifyInstance, db: Db) {
  app.post(
    "/roster/export",
    {
      preHandler: app.rateLimit({
        max: 10,
        timeWindow: "1 minute",
        keyGenerator: (req) => req.user!.id,
      }),
    },
    async (req, reply) => {
      const { groupId, asOf = toParisDate(new Date().toISOString()) } = z
        .object({ groupId: idSchema.optional(), asOf: dateSchema.optional() })
        .parse(req.body);
      const actor = req.user!;
      const visible = visibleGroups(db, actor, groupId ? [groupId] : undefined);
      const allowed =
        actor.role === "admin" ? visible : visible?.filter((id) => appliesToTeam(actor, id));
      if (groupId && allowed && !allowed.includes(groupId)) throw new AppError("FORBIDDEN");
      const rows = db
        .select({
          first: swimmers.firstName,
          last: swimmers.lastName,
          date: swimmers.birthDate,
          year: swimmers.birthYear,
          group: groups.name,
        })
        .from(swimmers)
        .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
        .leftJoin(trials, eq(trials.swimmerId, swimmers.id))
        .innerJoin(groups, eq(groups.id, swimmers.groupId))
        .where(
          and(
            eq(groups.archived, false),
            eq(swimmers.archived, false),
            isNull(swimmers.deletedAt),
            isNull(trials.swimmerId), // not a member yet
            sql`(${enrollments.swimmerId} IS NULL OR ${asOf} BETWEEN ${enrollments.startDate} AND ${enrollments.endDate})`,
            allowed ? inArray(groups.id, allowed) : undefined,
          ),
        )
        .orderBy(groups.priority, groups.name, swimmers.lastName, swimmers.firstName)
        .all();
      const parts: string[] = [];
      function append(batch: Table["rows"]) {
        const csv = renderCsv({
          name: "Nageurs",
          header: ["Nom", "Prénom", "Date de naissance", "Groupe"],
          rows: batch,
        });
        if (csv.length > 256 * 1024 && batch.length > 1) {
          const half = Math.floor(batch.length / 2);
          append(batch.slice(0, half));
          append(batch.slice(half));
        } else parts.push(csv.toString("utf8"));
      }
      for (let i = 0; i < rows.length; i += MAX_IMPORT_ROWS)
        append(
          rows
            .slice(i, i + MAX_IMPORT_ROWS)
            .map((r) => [
              r.last,
              r.first,
              actor.role === "admin"
                ? r.date
                  ? dayFr(r.date)
                  : r.year
                : (r.year ?? r.date?.slice(0, 4) ?? null),
              r.group,
            ]),
        );
      audit(db, req.user!.id, "roster.export", "group", groupId ?? req.user!.id, {
        count: rows.length,
      });
      reply.header("Cache-Control", "no-store");
      return { count: rows.length, parts };
    },
  );
}
