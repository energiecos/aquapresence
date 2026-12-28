import { api } from "../../lib/api";
import { decode, removeDevice } from "../auth/device";
import { alertChanged, type Preferences } from "./alertPrefs";

const slot = "aq.background";
function binding(): { owner: string; id: string } | null {
  try {
    return JSON.parse(localStorage.getItem(slot) ?? "null");
  } catch {
    return null;
  }
}
function bind(value: ReturnType<typeof binding>) {
  if (value) localStorage.setItem(slot, JSON.stringify(value));
  else localStorage.removeItem(slot);
  window.dispatchEvent(new Event(alertChanged));
}
export function localPush(owner: string) {
  const b = binding();
  return b?.owner === owner ? b.id : null;
}
async function manager() {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg?.active || !reg.pushManager) throw Error();
  return reg.pushManager;
}
export async function dropForeign(owner: string) {
  const b = binding();
  if (!b || b.owner === owner) return;
  const sub = await (await manager()).getSubscription();
  if (binding()?.id !== b.id) return;
  if (sub) await sub.unsubscribe();
  bind(null);
}
export async function stopPush(owner: string, id: string) {
  await removeDevice(owner, "alerts", id);
  if (localPush(owner) === id) {
    bind(null);
    try {
      await (await (await manager()).getSubscription())?.unsubscribe();
    } catch {
      /* Already removed on the server. */
    }
  }
}
/** Remote erase: the server already forgot this registration. */
export async function dropPush(owner: string) {
  if (!localPush(owner)) return;
  bind(null);
  await manager()
    .then((pm) => pm.getSubscription())
    .then((sub) => sub?.unsubscribe())
    .catch(() => undefined);
}
const LEAVE_MS = 3_000;
/**
 * Voluntary logout: this device stops receiving the account's alerts. Best effort, it never throws
 * nor delays the logout beyond LEAVE_MS. Offline, the browser unsubscription is enough: the push
 * service then answers 404/410 and the server forgets the device.
 */
export async function leavePush(owner: string) {
  const id = localPush(owner);
  if (!id) return;
  const stop = AbortSignal.timeout(LEAVE_MS);
  await Promise.race([
    Promise.allSettled([
      removeDevice(owner, "alerts", id, stop),
      manager()
        .then((pm) => pm.getSubscription())
        .then((sub) => sub?.unsubscribe()),
    ]),
    new Promise((done) => stop.addEventListener("abort", done, { once: true })),
  ]);
  try {
    bind(null);
  } catch {
    /* Storage disabled: the logout must still reach the server. */
  }
}
export async function subscribe(owner: string, prefs: Preferences, key?: string) {
  if (!prefs.system || !prefs.active.length || Notification.permission !== "granted") throw Error();
  const pm = await manager();
  const old = binding();
  if (old && old.owner !== owner) throw Error();
  const sub = key
    ? await pm.subscribe({ applicationServerKey: decode(key), userVisibleOnly: true })
    : await pm.getSubscription();
  if (!sub) throw Error();
  try {
    const result = await api<{ id: string }>("/api/devices/alerts", {
      body: { prefs, sub: sub.toJSON(), existing: old?.id },
      syncOwner: owner,
    });
    try {
      bind({ owner, id: result.id });
    } catch (e) {
      await removeDevice(owner, "alerts", result.id);
      throw e;
    }
  } catch (e) {
    if (!old) await sub.unsubscribe();
    throw e;
  }
}
