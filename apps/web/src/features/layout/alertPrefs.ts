import { toParisTime } from "@aquapresence/shared";
export const labels = {
  reminder: "Appel disponible dans les 30 minutes ou en cours",
  missed: "Appel à terminer",
  closed: "Fermeture sur mon planning",
  replacement: "Remplacement à consulter",
  message: "Messages non lus",
  trial: "Nageur à l’essai à valider",
  vacancy: "Place disponible en liste d’attente",
  backup: "Sauvegarde à contrôler",
};
export type Category = keyof typeof labels;
export const categories = Object.keys(labels) as Category[];
export type Preferences = { system: boolean; active: Category[]; from: string; to: string };
export type Signals = Partial<Record<Category, string>> & {
  times?: Partial<Record<Category, string>>;
};
export const defaults: Preferences = { system: false, active: [], from: "21:00", to: "07:00" };
export function quiet(p: Preferences, t = toParisTime(new Date().toISOString())) {
  return p.from <= p.to ? t >= p.from && t < p.to : t >= p.from || t < p.to;
}
export const storageKey = (owner: string) => "aq.deviceAlerts." + owner;
export const alertChanged = "aq-alert-preferences";
export function loadPrefs(owner: string): Preferences {
  try {
    const p = JSON.parse(localStorage.getItem(storageKey(owner)) ?? "null");
    if (
      p &&
      typeof p.system === "boolean" &&
      Array.isArray(p.active) &&
      [p.from, p.to].every((t) => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t))
    )
      return {
        system: p.system,
        active: categories.filter((c) => p.active.includes(c)),
        from: p.from,
        to: p.to,
      };
  } catch {
    /* Treat inaccessible settings as an opt-out. */
  }
  return defaults;
}
export const allowedAlert = (k: Category, admin: boolean) =>
  admin || (k !== "backup" && k !== "vacancy");
export const enabledAlerts = (p: Preferences, data: Signals, admin: boolean) =>
  p.active.filter((k) => !!data[k] && allowedAlert(k, admin));
export const canNotify = () =>
  typeof Notification !== "undefined" && window.isSecureContext && "serviceWorker" in navigator;
export async function dismissAlerts() {
  try {
    if (!canNotify()) return;
    const reg = await navigator.serviceWorker.getRegistration();
    for (const n of (await reg?.getNotifications({ tag: "aq-alerts" })) ?? []) n.close();
  } catch {
    /* Permissions may already be revoked. */
  }
}
