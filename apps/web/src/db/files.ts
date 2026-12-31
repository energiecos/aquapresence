// Documents of the coming sessions, kept on the device: a pool often has no network.
import { addDays, fileType, toParisDate, type TrainingFile } from "@aquapresence/shared";
import { apiFile } from "../lib/api";
import { db, getMeta } from "./dexie";

const AHEAD_DAYS = 7;
const PER_ROUND = 5; // the server allows 30 documents a minute, exports included

/** From the device if it has it, else from the library. */
export async function openTrainingFile({ id, name }: TrainingFile, signal?: AbortSignal) {
  const kept = await db.files.get(id);
  return kept
    ? { blob: new Blob([kept.data], { type: fileType(name) }), name }
    : apiFile(`/api/training-files/${id}`, { signal });
}

let busy = false;
let full = false; // no room left on the device: do not download the same bytes at every sync
/** After a sync: drops what no coming session shows any more, fetches what is missing. */
export async function keepTrainingFiles(owner: string, signal: AbortSignal) {
  if (busy || full) return;
  busy = true;
  try {
    const today = toParisDate(new Date().toISOString());
    const office = (await getMeta("role")) === "admin"; // sees every group: only their own sessions
    const coming = await db.sessions
      .where("date")
      .between(today, addDays(today, AHEAD_DAYS), true, true)
      .filter((s) => !s.deletedAt && s.status !== "cancelled" && (!office || s.coachId === owner))
      .toArray();
    const wanted = [...new Set(coming.flatMap((s) => s.trainingFiles ?? []).map((f) => f.id))];
    const kept = await db.files.toCollection().primaryKeys();
    await db.files.bulkDelete(kept.filter((id) => !wanted.includes(id)));
    for (const id of wanted.filter((id) => !kept.includes(id)).slice(0, PER_ROUND)) {
      const { blob } = await apiFile(`/api/training-files/${id}`, { signal, syncOwner: owner });
      const data = await blob.arrayBuffer();
      await db
        .transaction("rw", db.files, db.meta, async () => {
          if ((await getMeta("userId")) === owner) await db.files.put({ id, data });
        })
        .catch((e) => {
          full = true;
          throw e;
        });
    }
  } catch {
    // Never worth an alert: the next sync tries again, and online the document opens anyway.
  } finally {
    busy = false;
  }
}
