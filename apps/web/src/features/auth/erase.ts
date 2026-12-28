import { eraseAccounts } from "../../db/sync";
import { api } from "../../lib/api";
import { storageKey } from "../layout/alertPrefs";
import { dropPush } from "../layout/push";
import { confirmedKey, lockSlot } from "./idle";
import { readProfile, storeProfile } from "./session";

/**
 * Erases the accounts whose owner (or the club) reported this device lost, unsent entries included.
 * Throws when the local storage resists: the server must then keep the request open.
 */
export async function eraseIfAsked(): Promise<boolean> {
  const { erase } = await api<{ erase: string[] }>("/api/auth/device", {
    signal: AbortSignal.timeout(10_000),
  });
  if (!erase.length) return false;
  if (erase.includes(readProfile()?.id ?? "")) storeProfile(null);
  await eraseAccounts(erase);
  for (const id of erase) {
    for (const key of [
      lockSlot(id),
      confirmedKey(id),
      storageKey(id),
      storageKey(id) + ".seen",
      "aq.signIns." + id,
    ])
      localStorage.removeItem(key);
    await dropPush(id);
  }
  // Not confirmed: asked again at the next start, erasing twice is harmless.
  await api("/api/auth/device/erased", { body: { ids: erase } }).catch(() => undefined);
  return true;
}
