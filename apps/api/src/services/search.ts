import { dayFr, plain } from "@aquapresence/shared";
import type { FastifyInstance } from "fastify";
import { and, eq, inArray, isNull, ne, desc } from "drizzle-orm";
import { z } from "zod";
import { groups, swimmers, sessions } from "../db/schema.js";
import { requireAuth } from "../plugins/auth.js";
import { visibleGroups } from "./access.js";
export function registerSearch(app: FastifyInstance) {
  const db = app.db;
  app.post(
    "/api/search",
    {
      preHandler: [
        requireAuth,
        app.rateLimit({ max: 60, timeWindow: "1 minute", keyGenerator: (req) => req.user!.id }),
      ],
    },
    async (req) => {
      const { q } = z.object({ q: z.string().trim().min(2).max(80) }).parse(req.body);
      const terms = plain(q).split(/\s+/);
      const matches = (s: string) => {
        const label = plain(s);
        return terms.every((t) => label.includes(t));
      };
      const allowed = visibleGroups(db, req.user!);
      const visible = db
        .select({ id: groups.id, name: groups.name })
        .from(groups)
        .where(and(eq(groups.archived, false), allowed ? inArray(groups.id, allowed) : undefined))
        .orderBy(groups.priority, groups.name)
        .all();
      const names = new Map(visible.map((g) => [g.id, g.name]));
      const ids = [...names.keys()];
      if (!ids.length) return { groups: [], people: [], sessions: [] };
      const people = db
        .select({
          id: swimmers.id,
          groupId: swimmers.groupId,
          first: swimmers.firstName,
          last: swimmers.lastName,
        })
        .from(swimmers)
        .where(
          and(
            inArray(swimmers.groupId, ids),
            isNull(swimmers.deletedAt),
            eq(swimmers.archived, false),
          ),
        )
        .orderBy(swimmers.lastName, swimmers.firstName)
        .all()
        .filter((s) => matches(s.first + " " + s.last + " " + names.get(s.groupId)))
        .slice(0, 12)
        .map((s) => ({ ...s, group: names.get(s.groupId) }));
      const classes = [];
      for (const s of db
        .select({
          id: sessions.id,
          groupId: sessions.groupId,
          date: sessions.date,
          start: sessions.startTime,
          location: sessions.location,
        })
        .from(sessions)
        .where(
          and(
            inArray(sessions.groupId, ids),
            isNull(sessions.deletedAt),
            ne(sessions.status, "cancelled"),
          ),
        )
        .orderBy(desc(sessions.date), sessions.startTime)
        .all()) {
        const group = names.get(s.groupId);
        if (matches([group, s.date, dayFr(s.date), s.start, s.location].join(" ")))
          classes.push({ ...s, group });
        if (classes.length >= 12) break;
      }
      return {
        groups: visible.filter((g) => matches(g.name)).slice(0, 12),
        people,
        sessions: classes,
      };
    },
  );
}
