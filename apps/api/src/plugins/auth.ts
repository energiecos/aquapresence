import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Db } from "../db/index.js";
import { AppError } from "../errors.js";
import { requiresMfa, findSession, IDLE_TIMEOUT_MS, type AuthUser } from "../services/auth.js";

export const COOKIE = process.env.NODE_ENV === "production" ? "__Host-aq_session" : "aq_session";

declare module "fastify" {
  interface FastifyInstance {
    db: Db;
  }
  interface FastifyRequest {
    user: AuthUser | null;
    remainingMs: number;
  }
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: IDLE_TIMEOUT_MS / 1000,
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(COOKIE, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
  });
}

// A page load costs about 11 requests; the browser scenarios, one account at robot speed, peak at 1250.
const MAX_REQUESTS_PER_MINUTE = 2000;
/**
 * Ceiling per account over the whole API: a runaway script or a stolen session cannot flood the server.
 * Not made with @fastify/rate-limit, which runs one limiter per request: a general one there would
 * silence the stricter ones declared on the routes.
 */
function accountCeiling() {
  const counts = new Map<string, { n: number; until: number }>();
  return (id: string) => {
    const now = Date.now();
    let entry = counts.get(id);
    if (!entry || entry.until <= now) counts.set(id, (entry = { n: 0, until: now + 60_000 }));
    if (++entry.n > MAX_REQUESTS_PER_MINUTE) throw new AppError("RATE_LIMITED");
  };
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Needs @fastify/cookie registered. Adds CSRF check, session resolution and the forced password change. */
export function registerAuth(app: FastifyInstance, db: Db): void {
  app.decorate("db", db);
  app.decorateRequest("user", null);
  app.decorateRequest("remainingMs", 0);
  const countRequest = accountCeiling();

  // CSRF: SameSite=Strict + a header a cross-site form cannot set.
  app.addHook("onRequest", async (req) => {
    if (
      !SAFE_METHODS.has(req.method) &&
      (!req.headers["x-requested-with"] ||
        ["cross-site", "same-site"].includes(String(req.headers["sec-fetch-site"])))
    ) {
      throw new AppError("CSRF_REQUIRED");
    }
  });

  // Use the matched route, not a client-supplied path. Static assets must never refresh cookies.
  app.addHook("preHandler", async (req) => {
    const route = req.routeOptions.url;
    if (!route?.startsWith("/api/")) return;
    const token = req.cookies[COOKIE];
    const found = token ? findSession(db, token) : null;
    if (!found) return;
    // AUTH2-1: reads too must come from the app's own fetch, not from a typed URL, a link or a
    // browser without Sec-Fetch headers (the device lock only hides the screen).
    if (
      (req.headers["sec-fetch-mode"] === "navigate" || !req.headers["x-requested-with"]) &&
      !route.startsWith("/api/calendar/feed/") &&
      route !== "/api/health"
    )
      throw new AppError("FORBIDDEN", "Ouvre cette page depuis l’application.");
    countRequest(found.user.id);
    // Tabs share the cookie: never answer, or apply a queue prepared, for a different account.
    // The only place where this header is checked.
    const owner = req.headers["x-sync-owner"];
    if (owner && owner !== found.user.id && !route.startsWith("/api/auth/login"))
      throw new AppError("CONFLICT", "Compte modifié. Recharge la page.");
    req.user = found.user;
    req.remainingMs = found.remainingMs;
    if (!route.startsWith("/api/auth/") && requiresMfa(db, found.user))
      throw new AppError("FORBIDDEN", "Active la double authentification dans ton profil.");
    if (found.user.mustChangePassword && !route.startsWith("/api/auth/")) {
      throw new AppError("PASSWORD_CHANGE_REQUIRED");
    }
  });
}

/** Documents cost far more than a read: 30 a minute per account. Not under a hook that already limits. */
export const documentLimit = (app: FastifyInstance) => ({
  preHandler: app.rateLimit({
    max: 30,
    timeWindow: "1 minute",
    keyGenerator: (req) => req.user!.id,
  }),
});

/** Route guards: `{ preHandler: requireAuth }`. */
export async function requireAuth(req: FastifyRequest): Promise<void> {
  if (!req.user) throw new AppError("UNAUTHENTICATED");
}

export async function requireAdmin(req: FastifyRequest): Promise<void> {
  await requireAuth(req);
  if (req.user!.role !== "admin") throw new AppError("FORBIDDEN");
}
