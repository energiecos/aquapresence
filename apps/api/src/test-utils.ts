import { uuidv7 } from "@aquapresence/shared";
import type { FastifyInstance } from "fastify";
import { migrateDb, openDb, type Db } from "./db/index.js";
import { users } from "./db/schema.js";
import { hashPassword } from "./services/auth.js";

export const PASSWORD = "mot-de-passe-long";
const hashed = hashPassword(PASSWORD); // one argon2 hash for every test user

export function memDb(): Db {
  const db = openDb(":memory:");
  migrateDb(db);
  return db;
}

export async function addUser(
  db: Db,
  username: string,
  o: Partial<typeof users.$inferInsert> = {},
): Promise<typeof users.$inferSelect> {
  const now = new Date().toISOString();
  return db
    .insert(users)
    .values({
      id: uuidv7(),
      username,
      displayName: username,
      passwordHash: await hashed,
      role: "coach",
      mustChangePassword: false,
      active: true,
      createdAt: now,
      updatedAt: now,
      ...o,
    })
    .returning()
    .get();
}

const CSRF = { "x-requested-with": "test" };

export const post = (app: FastifyInstance, url: string, payload?: object, cookie?: string) =>
  app.inject({ method: "POST", url, payload, headers: { ...CSRF, ...(cookie ? { cookie } : {}) } });

export const get = (app: FastifyInstance, url: string, cookie?: string) =>
  app.inject({ method: "GET", url, headers: { ...CSRF, ...(cookie ? { cookie } : {}) } });

/** Logs in and returns the `aq_session=…` cookie header value. */
export async function login(app: FastifyInstance, username: string, password = PASSWORD) {
  const res = await post(app, "/api/auth/login", { username, password });
  return `aq_session=${res.cookies.find((c) => c.name === "aq_session")!.value}`;
}

export const patch = (app: FastifyInstance, url: string, payload?: object, cookie?: string) =>
  app.inject({
    method: "PATCH",
    url,
    payload,
    headers: { ...CSRF, ...(cookie ? { cookie } : {}) },
  });

export const put = (app: FastifyInstance, url: string, payload?: object, cookie?: string) =>
  app.inject({ method: "PUT", url, payload, headers: { ...CSRF, ...(cookie ? { cookie } : {}) } });

/**
 * Admin test world: an active season around today, one group, admin + two coaches, logged in.
 * `before` receives the app before its routes are loaded.
 */
export async function adminWorld(before?: (app: FastifyInstance) => unknown) {
  const { buildApp } = await import("./app.js");
  const { parisNow } = await import("./services/sessionFactory.js");
  const { addDays } = await import("@aquapresence/shared");
  const { groups, seasons, sessions } = await import("./db/schema.js");
  const db = memDb();
  const app = buildApp(db);
  before?.(app);
  const admin = await addUser(db, "admin", { role: "admin" });
  const coach = await addUser(db, "coach");
  const coach2 = await addUser(db, "coach2");
  const today = parisNow().date;
  const now = new Date().toISOString();
  const seasonId = uuidv7();
  db.insert(seasons)
    .values({
      id: seasonId,
      label: "S",
      startDate: addDays(today, -100),
      endDate: addDays(today, 200),
      status: "active",
    })
    .run();
  const groupId = uuidv7();
  db.insert(groups)
    .values({
      id: groupId,
      name: "Poissons",
      coachIds: [coach.id, coach2.id],
      color: "#0088ff",
      createdAt: now,
      updatedAt: now,
    })
    .run();
  /** Inserts a session directly (no slot), `days` away from today. */
  const addSession = (days: number, o: Partial<typeof sessions.$inferInsert> = {}) => {
    const id = uuidv7();
    db.insert(sessions)
      .values({
        id,
        groupId,
        seasonId,
        date: addDays(today, days),
        startTime: "10:00",
        endTime: "11:00",
        createdBy: admin.id,
        createdAt: now,
        updatedAt: now,
        ...o,
      })
      .run();
    return id;
  };
  return {
    db,
    app,
    admin,
    coach,
    coach2,
    today,
    seasonId,
    groupId,
    addSession,
    adminCookie: await login(app, "admin"),
    coachCookie: await login(app, "coach"),
  };
}
