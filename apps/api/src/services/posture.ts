// What the server can check by itself about its own installation. Shown to administrators only:
// labels are fixed, no path, address or secret leaves the server.
import { isIP } from "node:net";
import type { FastifyRequest } from "fastify";
import type { BackupSettings } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { adminMfa, users } from "../db/schema.js";
import { initialSecretLeft, privileged, toUser } from "./auth.js";
import { mfaKeyState } from "./mfa.js";
import { deviceOrigin } from "./push.js";

export const trustedProxy = () =>
  process.env.NODE_ENV === "production" && isIP(process.env.TRUSTED_PROXY ?? "") !== 0
    ? process.env.TRUSTED_PROXY!
    : false;

/**
 * Behind DSM or Nginx without the right TRUSTED_PROXY, every user shares the proxy address, so the
 * per-network login limit lets one stranger lock out the whole club.
 */
export function proxyIssue(trusted: string | false, peer: string): string | null {
  if (trusted && peer.replace(/^::ffff:/, "") === trusted) return null;
  return trusted
    ? "Proxy reçu depuis une autre adresse que TRUSTED_PROXY : tous les utilisateurs partagent la même limite de connexion. Déclarer l’adresse affichée dans TRUSTED_PROXY."
    : "Proxy détecté sans TRUSTED_PROXY : tous les utilisateurs partagent la même limite de connexion. Déclarer l’adresse du proxy dans TRUSTED_PROXY.";
}

type Item = { id: string; label: string; state: "ok" | "todo" | "alert"; detail?: string };

export function securityPosture(
  db: Db,
  req: FastifyRequest,
  backups: BackupSettings | null,
): Item[] {
  const items: Item[] = [];
  const add = (id: string, label: string, state: Item["state"], detail?: string) =>
    items.push({ id, label, state, ...(state !== "ok" && { detail }) });

  const origin = deviceOrigin();
  add(
    "origin",
    "Adresse HTTPS du site",
    origin?.protocol === "https:" ? "ok" : "todo",
    "Renseigner APP_ORIGIN avec l’adresse HTTPS exacte du site.",
  );
  // This very request shows how visitors reach the server.
  const forwarded = !!req.headers["x-forwarded-for"];
  const issue = forwarded ? proxyIssue(trustedProxy(), req.socket.remoteAddress ?? "") : null;
  add(
    "proxy",
    "Adresse réelle des visiteurs",
    issue ? "alert" : forwarded ? "ok" : "todo",
    issue
      ? "Tous les visiteurs partagent la même limite de connexion. Corriger TRUSTED_PROXY : l’adresse à déclarer figure dans le journal du conteneur."
      : "Aucun proxy détecté pour cette consultation. Ouvrir l’application par l’adresse HTTPS du club, et vérifier que le proxy transmet X-Forwarded-For.",
  );
  const key = mfaKeyState();
  add(
    "mfa-key",
    "Clé de la double authentification",
    key === "error" ? "alert" : key === "external" ? "ok" : "todo",
    key === "error"
      ? "Clé absente ou incorrecte : les codes ne peuvent plus être vérifiés. Remettre la clé d’origine."
      : "La clé est rangée avec les données. Copier le fichier existant hors du volume, puis définir MFA_KEY_FILE.",
  );
  const accounts = db
    .select({ user: users, factor: adminMfa.userId })
    .from(users)
    .leftJoin(adminMfa, eq(adminMfa.userId, users.id))
    .where(eq(users.active, true))
    .all()
    .map((r) => ({ ...toUser(r.user, db), factor: !!r.factor }));
  const missing = accounts.filter((u) => privileged(u) && !u.factor).map((u) => u.displayName);
  add(
    "mfa-accounts",
    "Double authentification des administrateurs et délégués",
    missing.length ? "todo" : "ok",
    "À activer dans le profil de : " + missing.join(", ") + ".",
  );
  add(
    "admins",
    "Deux administrateurs actifs",
    accounts.filter((u) => u.role === "admin").length > 1 ? "ok" : "todo",
    "Un second administrateur évite de perdre l’accès au club.",
  );
  const external = !!backups?.policy.targets.length;
  add(
    "copies",
    "Copie de sauvegarde hors du serveur",
    external ? "ok" : "todo",
    "Aucune destination externe active. Ignorer ce point seulement si une autre copie chiffrée est vérifiée.",
  );
  if (external)
    add(
      "copies-key",
      "Chiffrement des copies externes",
      backups!.encryption === "on" ? "ok" : backups!.encryption === "error" ? "alert" : "todo",
      backups!.encryption === "error"
        ? "Clé illisible : aucune copie externe n’est produite. Corriger BACKUP_KEY_FILE."
        : "Les copies externes sont lisibles sans clé. Définir BACKUP_KEY_FILE.",
    );
  add(
    "initial-secret",
    "Mot de passe d’installation retiré",
    initialSecretLeft() ? "todo" : "ok",
    "Vider le fichier secrets/admin_password.txt, inutile après la première connexion.",
  );
  return items;
}
