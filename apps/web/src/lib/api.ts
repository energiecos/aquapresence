import { errorSchema, ERROR_CODES, type ErrorCode } from "@aquapresence/shared";

/** `NETWORK` = the request never reached the server (offline, DNS, proxy down). */
type ApiErrorCode = ErrorCode | "NETWORK";

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
  is(...codes: ApiErrorCode[]): boolean {
    return codes.includes(this.code);
  }
}

type AuthHandlers = { onUnauthenticated(): void; onPasswordChangeRequired(): void };
let activeOwner: string | undefined;
export function bindAccount(id: string | undefined) {
  activeOwner = id;
}
let handlers: AuthHandlers = { onUnauthenticated() {}, onPasswordChangeRequired() {} };
/** Wired once by the auth provider: 401 → login screen, 403 PASSWORD_CHANGE_REQUIRED → change-password screen. */
export const setAuthHandlers = (h: AuthHandlers) => {
  handlers = h;
};

const isErrorCode = (c: unknown): c is ErrorCode => ERROR_CODES.includes(c as ErrorCode);

type Options<T> = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** Validates the response with the shared zod schema (the single source of the data shapes). */
  schema?: { parse(data: unknown): T };
  signal?: AbortSignal;
  syncOwner?: string;
};

async function request(path: string, opts: Options<unknown>): Promise<Response> {
  const headers: Record<string, string> = { "X-Requested-With": "aquapresence" }; // CSRF header, required on writes
  const owner = opts.syncOwner ?? (path.startsWith("/api/admin/") ? activeOwner : undefined);
  if (owner) headers["X-Sync-Owner"] = owner;
  if (opts.body !== undefined)
    headers["Content-Type"] = opts.body instanceof Blob ? opts.body.type : "application/json";

  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
      headers,
      credentials: "include",
      body:
        opts.body instanceof Blob
          ? opts.body
          : opts.body === undefined
            ? undefined
            : JSON.stringify(opts.body),
      signal: opts.signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError("NETWORK", "Réseau indisponible.");
  }

  if (!res.ok) {
    const body = errorSchema.safeParse(await res.json().catch(() => null)).data;
    opts.signal?.throwIfAborted();
    const code = isErrorCode(body?.error?.code)
      ? body.error.code
      : res.status === 401
        ? "UNAUTHENTICATED"
        : "INTERNAL_ERROR";
    const message =
      res.status === 413
        ? "Fichier trop volumineux pour le serveur ou le proxy."
        : typeof body?.error?.message === "string"
          ? body.error.message
          : "Erreur inattendue.";
    // Wrong credentials are also a 401 but must not bounce the login form: only a missing session does.
    if (code === "UNAUTHENTICATED") handlers.onUnauthenticated();
    if (code === "PASSWORD_CHANGE_REQUIRED") handlers.onPasswordChangeRequired();
    throw new ApiError(code, message, res.status);
  }
  return res;
}

async function jsonRequest<T>(path: string, opts: Options<T>): Promise<T> {
  const res = await request(path, opts);
  const data = res.status === 204 ? undefined : await res.json();
  opts.signal?.throwIfAborted();
  try {
    return (opts.schema ? opts.schema.parse(data) : data) as T;
  } catch {
    throw new ApiError("INTERNAL_ERROR", "Données reçues incompatibles. Actualise l’application.");
  }
}

export async function api<T = unknown>(path: string, opts: Options<T> = {}): Promise<T> {
  // A suspended mobile connection can stall even after receiving the headers.
  if (!opts.syncOwner && path !== "/api/auth/me" && !path.startsWith("/club/identity"))
    return jsonRequest(path, opts);
  const timeout = opts.syncOwner ? 25_000 : 10_000;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  opts.signal?.throwIfAborted();
  opts.signal?.addEventListener("abort", cancel, { once: true });
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(controller.signal.reason), {
      once: true,
    });
  });
  const timer = setTimeout(cancel, timeout);
  try {
    return await Promise.race([jsonRequest(path, { ...opts, signal: controller.signal }), aborted]);
  } catch (e) {
    if (controller.signal.aborted && !opts.signal?.aborted)
      throw new ApiError("NETWORK", "Le serveur met trop de temps à répondre.");
    throw e;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", cancel);
  }
}

/** A file download (exports): the body and the name the server gave it (Content-Disposition). */
export async function apiFile(
  path: string,
  options: Options<unknown> = {},
): Promise<{ blob: Blob; name: string }> {
  const res = await request(path, options);
  const cd = res.headers.get("Content-Disposition") ?? "";
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd)?.[1];
  const plain = /filename="([^"]+)"/i.exec(cd)?.[1];
  let name = plain ?? "presences";
  try {
    if (star) name = decodeURIComponent(star);
  } catch {
    /* malformed RFC 5987 value: keep the ASCII fallback */
  }
  name =
    name
      .replace(/[\\/:*?"<>|\p{Cc}]/gu, "_")
      .replace(/^\.+/, "")
      .trim() || "export";
  return { blob: await res.blob(), name };
}
