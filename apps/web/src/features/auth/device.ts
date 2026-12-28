import { api, ApiError } from "../../lib/api";
import { remainingTime, lockSlot, confirmedTime } from "./idle";
import { readProfile } from "./session";

type Device = { id: string; created: string; device: string | null; failures?: number };
type Devices = {
  origin: string | null;
  key: string | null;
  locks: Device[];
  alerts: Device[];
};
export const devices = (owner: string) => api<Devices>("/api/devices", { syncOwner: owner });
export const removeDevice = (
  owner: string,
  kind: "locks" | "alerts",
  id: string,
  signal?: AbortSignal,
) => api("/api/devices/remove", { body: { kind, id }, syncOwner: owner, signal });

const encode = (value: ArrayBufferLike) => btoa(String.fromCharCode(...new Uint8Array(value)));
export const decode = (value: string) =>
  Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
const random = (size = 32) => crypto.getRandomValues(new Uint8Array(size));

type Proof = { id: string; owner: string; salt: string; iv: string; encrypted: string };
export function lockId(owner: string): string | null {
  try {
    const raw = localStorage.getItem(lockSlot(owner));
    if (raw === null) return null;
    try {
      return JSON.parse(raw).id || "invalid";
    } catch {
      return "invalid";
    }
  } catch {
    return null;
  }
}
function check(owner: string) {
  if (
    document.hidden ||
    window.top !== window ||
    readProfile()?.id !== owner ||
    !remainingTime(owner) ||
    !confirmedTime(owner)
  )
    throw Error();
}
function params(r: Proof) {
  return {
    name: "AES-GCM",
    iv: decode(r.iv),
    additionalData: new TextEncoder().encode(
      JSON.stringify(["AquaPresence", r.owner, r.id, r.salt]),
    ),
  };
}
async function derive(r: Proof) {
  const c = await navigator.credentials.get({
    publicKey: {
      challenge: random(),
      timeout: 45000,
      userVerification: "required",
      allowCredentials: [{ type: "public-key", id: decode(r.id), transports: ["internal"] }],
      extensions: { prf: { eval: { first: decode(r.salt) } } },
    },
  });
  if (
    !(c instanceof PublicKeyCredential) ||
    c.id !== r.id ||
    c.authenticatorAttachment !== "platform" ||
    !(c.response instanceof AuthenticatorAssertionResponse)
  )
    throw Error();
  const flags = new Uint8Array(c.response.authenticatorData)[32];
  const secret = c.getClientExtensionResults().prf?.results?.first;
  if ((flags & 0x1d) !== 5 || !secret || secret.byteLength !== 32) throw Error();
  return crypto.subtle.importKey("raw", secret, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function enrol(owner: string) {
  check(owner);
  if (!(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) throw Error();
  const options = await api<PublicKeyCredentialCreationOptionsJSON>("/api/devices/challenge", {
    body: {},
    syncOwner: owner,
  });
  const c = await navigator.credentials.create({
    publicKey: {
      ...PublicKeyCredential.parseCreationOptionsFromJSON(options),
      extensions: { prf: {} },
    },
  });
  if (
    !(c instanceof PublicKeyCredential) ||
    c.authenticatorAttachment !== "platform" ||
    !c.getClientExtensionResults().prf?.enabled ||
    !(c.response instanceof AuthenticatorAttestationResponse) ||
    (new Uint8Array(c.response.getAuthenticatorData())[32] & 0x1d) !== 5
  )
    throw Error();
  check(owner);
  const row: Proof = {
    id: c.id,
    owner,
    salt: encode(random().buffer),
    iv: encode(random(12).buffer),
    encrypted: "",
  };
  const key = await derive(row);
  row.encrypted = encode(await crypto.subtle.encrypt(params(row), key, random()));
  check(owner);
  const result = await api<{ id: string }>("/api/devices/locks", {
    body: c.toJSON(),
    syncOwner: owner,
  });
  try {
    check(owner);
    if (result.id !== row.id || lockId(owner)) throw Error();
    localStorage.setItem(lockSlot(owner), JSON.stringify(row));
  } catch (e) {
    await removeDevice(owner, "locks", result.id);
    throw e;
  }
}
export async function unlock(owner: string) {
  check(owner);
  const raw = localStorage.getItem(lockSlot(owner));
  if (!raw) throw Error();
  const r: Proof = JSON.parse(raw);
  if (r.owner !== owner) throw Error();
  const key = await derive(r);
  await crypto.subtle.decrypt(params(r), key, decode(r.encrypted));
  try {
    const data = await devices(owner);
    if (data.origin !== location.origin || !data.locks.some((d) => d.id === r.id)) throw Error();
  } catch (e) {
    if (!(e instanceof ApiError && e.is("NETWORK"))) throw e;
  }
  check(owner);
  if (localStorage.getItem(lockSlot(owner)) !== raw) throw Error();
}
