// Minimal hand-rolled UUID v7 (RFC 9562) to avoid a dependency. `crypto` exists in Node 24 and browsers.
declare const crypto: { getRandomValues<T extends Uint8Array>(array: T): T };

let lastMs = 0;
let seq = 0;

/** Monotonic (RFC 9562 §6.2): a 12-bit counter in rand_a orders ids of the same millisecond. */
export function uuidv7(now: number = Date.now()): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  if (now > lastMs) {
    lastMs = now;
    seq = ((b[6]! << 8) | b[7]!) & 0x7ff; // random start, half the range kept free for increments
  } else if (++seq > 0xfff) {
    lastMs++; // counter exhausted (or clock went back): borrow the next millisecond
    seq = 0;
  }
  for (let i = 0; i < 6; i++) b[i] = Math.floor(lastMs / 2 ** (8 * (5 - i))) & 0xff;
  b[6] = 0x70 | (seq >> 8);
  b[7] = seq & 0xff;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
