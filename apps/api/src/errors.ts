import type { ErrorCode } from "@aquapresence/shared";
import type { FastifyInstance } from "fastify";
import { ZodError } from "zod";

// One table: HTTP status + French message per business code.
const ERRORS: Record<ErrorCode, [status: number, message: string]> = {
  SESSION_UNASSIGNED: [409, "Cette séance n'a pas encore de responsable."],
  SESSION_TAKEN: [409, "Cette séance est déjà prise en charge."],
  SESSION_LOCKED: [409, "L'affectation de cette séance est imposée par l'administrateur."],
  NOT_SESSION_COACH: [403, "Tu n'es pas le responsable de cette séance."],
  SEASON_CLOSED: [409, "La saison est clôturée : lecture seule."],
  SESSION_CANCELLED: [409, "Cette séance est annulée."],
  ALREADY_SESSION_COACH: [409, "Tu es déjà le responsable de cette séance."],
  UNAUTHENTICATED: [401, "Connexion requise."],
  INVALID_CREDENTIALS: [401, "Identifiant ou mot de passe incorrect."],
  FORBIDDEN: [403, "Action réservée à l'administrateur."],
  PASSWORD_CHANGE_REQUIRED: [403, "Tu dois changer ton mot de passe avant de continuer."],
  CSRF_REQUIRED: [403, "Requête refusée."],
  RATE_LIMITED: [429, "Trop de tentatives, réessaie dans une minute."],
  VALIDATION_ERROR: [400, "Données invalides."],
  NOT_FOUND: [404, "Introuvable."],
  CONFLICT: [409, "Cet élément existe déjà ou entre en conflit avec un autre."],
  INTERNAL_ERROR: [500, "Erreur interne."],
};

/** Business error; `statusCode` is also what @fastify/rate-limit reads when it throws one. */
export class AppError extends Error {
  readonly statusCode: number;
  constructor(
    readonly code: ErrorCode,
    message?: string,
  ) {
    const [status, defaultMessage] = ERRORS[code];
    super(message ?? defaultMessage);
    this.statusCode = status;
  }
}

/** Every error leaves as { error: { code, message } }. */
export function registerErrorHandlers(app: FastifyInstance): void {
  const send = (reply: { status(n: number): { send(b: unknown): unknown } }, e: AppError) =>
    reply.status(e.statusCode).send({ error: { code: e.code, message: e.message } });

  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    if (err instanceof AppError) return send(reply, err);
    if (err instanceof ZodError) return send(reply, new AppError("VALIDATION_ERROR"));
    if (err.statusCode && err.statusCode < 500) {
      // Fastify's own 4xx (malformed JSON, unsupported media type…).
      return send(
        reply,
        Object.assign(new AppError("VALIDATION_ERROR"), { statusCode: err.statusCode }),
      );
    }
    req.log.error(err);
    return send(reply, new AppError("INTERNAL_ERROR"));
  });
  app.setNotFoundHandler((_req, reply) => send(reply, new AppError("NOT_FOUND")));
}
