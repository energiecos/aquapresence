import { checkCapacity } from "./capacity.js";
import { createHash } from "node:crypto";
import {
  createGroupInput,
  createSwimmerInput,
  emergencyContact,
  parseBirth,
  uuidv7,
  type CreateSwimmerInput,
  type EmergencyContact,
  type ImportSwimmersInput,
  type ImportSwimmersResponse,
} from "@aquapresence/shared";
import { eq, isNull } from "drizzle-orm";
import { insertGroup } from "./groups.js";
import type { Db, DbLike } from "../db/index.js";
import { enrollments, groups, swimmers } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { AuthUser } from "./auth.js";
import { insertSwimmer, updateSwimmer } from "./swimmers.js";

const normalize = (s: string) => s.normalize("NFC").trim().replace(/\s+/gu, " ");
const key = (s: string) => normalize(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const validName = (s: string) =>
  createSwimmerInput.shape.firstName.safeParse(s).success &&
  /\p{L}/u.test(s) &&
  !/^[=+@-]|\p{C}/u.test(s);
type Member = Pick<
  CreateSwimmerInput,
  "groupId" | "firstName" | "lastName" | "birthYear" | "birthDate" | "emergency"
>;
type Candidate = Member & { id?: string; person?: string; archived?: boolean };
const memberKey = (m: Member) => JSON.stringify([m.groupId, key(m.lastName), key(m.firstName)]);

// When an entry lacks a date, prefer flagging a possible duplicate for review to creating a second record.
function matches(a: Member, b: Member) {
  if (a.birthDate && b.birthDate) return a.birthDate === b.birthDate;
  return !a.birthYear || !b.birthYear || a.birthYear === b.birthYear;
}

/** A spreadsheet drops the first zero of a French number: « 612345678 ». Shown back before saving. */
const phone = (s: string) => s.replace(/^[1-9](?:[ .-]?\d){8}$/, "0$&");

function checkRows(tx: DbLike, input: ImportSwimmersInput) {
  const all = tx
    .select({ id: groups.id, name: groups.name, archived: groups.archived })
    .from(groups)
    .all();
  const fallback = all.find((g) => !g.archived && g.id === input.defaultGroupId);
  const byName = new Map<string, { id: string; name: string } | null>();
  const archived = new Set<string>();
  const pending = new Map<string, string>();
  for (const group of all) {
    const k = key(group.name);
    if (group.archived) {
      archived.add(k);
      continue;
    }
    byName.set(k, byName.has(k) ? null : group);
  }

  const known = new Map<string, Candidate[]>();
  const names = new Map<string, Set<string>>();
  const identityKey = (member: Candidate) =>
    JSON.stringify([key(member.lastName), key(member.firstName)]);
  function remember(member: Candidate) {
    const identity = identityKey(member);
    if (!names.has(identity)) names.set(identity, new Set());
    names.get(identity)!.add(member.groupId);
    const k = memberKey(member);
    const list = known.get(k) ?? [];
    list.push(member);
    known.set(k, list);
  }
  for (const member of tx
    .select({
      id: swimmers.id,
      person: enrollments.personId,
      emergency: swimmers.emergency,
      groupId: swimmers.groupId,
      firstName: swimmers.firstName,
      lastName: swimmers.lastName,
      birthYear: swimmers.birthYear,
      birthDate: swimmers.birthDate,
      archived: swimmers.archived,
    })
    .from(swimmers)
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .where(isNull(swimmers.deletedAt))
    .all())
    remember({ ...member, person: member.person ?? member.id });

  const additions: Member[] = [];
  const contacts = new Map<string, { id: string; emergency: EmergencyContact }>(); // by person
  const results: ImportSwimmersResponse["results"] = input.rows.map((row) => {
    const groupKey = key(row.group);
    let group = row.group ? byName.get(groupKey) : fallback;
    const groupName = group?.name ?? normalize(row.group);
    const error = (message: string) => ({ status: "error" as const, groupName, message });
    if (!validName(row.lastName) || !validName(row.firstName)) {
      return error(
        "Nom et prénom obligatoires, 100 caractères maximum, sans formule ni caractère de contrôle.",
      );
    }
    const birth = parseBirth(row.birth);
    if (!birth)
      return error("Naissance invalide. Saisis une date réelle entre 1930 et aujourd’hui.");
    let emergency: EmergencyContact | undefined;
    if (row.contact || row.phone) {
      const contact = emergencyContact.safeParse({
        name: normalize(row.contact ?? ""),
        phone: phone(row.phone ?? ""),
      });
      if (!contact.success || /^[=+@-]|\p{C}/u.test(contact.data.name))
        return error(
          "Contact d’urgence incomplet ou numéro invalide. Indique un nom et un téléphone, ou laisse les deux vides.",
        );
      emergency = contact.data;
    }
    if (group === null)
      return error("Plusieurs groupes portent ce nom. Renomme-les avant l’import.");
    if (!group) {
      if (!row.group) return error("Choisis un groupe par défaut.");
      if (archived.has(groupKey)) return error("Groupe archivé. Réactive-le avant l’import.");
      if (
        !createGroupInput.shape.name.safeParse(groupName).success ||
        !/[\p{L}\p{N}]/u.test(groupKey) ||
        /^[=+@-]|\p{C}/u.test(row.group)
      )
        return error(
          "Nom de groupe invalide. Utilise 100 caractères maximum, sans formule ni caractère de contrôle.",
        );
      // Stable between preview and confirmation. Real IDs are assigned on commit.
      group = { id: "new:" + groupKey, name: groupName };
      pending.set(group.id, groupName);
      byName.set(groupKey, group);
    }
    const member = {
      firstName: normalize(row.firstName),
      lastName: normalize(row.lastName),
      groupId: group.id,
      ...birth,
      ...(emergency && { emergency }),
    };
    const same = (known.get(memberKey(member)) ?? []).filter((other) => matches(other, member));
    const active = same.filter((other) => !other.archived);
    const previous = active[0] ?? same[0];
    if (previous) {
      const skip = (message: string) => ({ status: "duplicate" as const, groupName, message });
      if (previous.archived) return skip("Membre archivé. Réactive sa fiche si nécessaire.");
      if (!previous.id || !previous.person) return skip("Déjà dans ce fichier.");
      if (!emergency) return skip("Déjà dans ce groupe.");
      if (active.length > 1)
        return skip("Plusieurs fiches possibles. Ajoute le contact depuis la bonne fiche.");
      // Never replaces a number: the office corrects it on the card.
      if (previous.emergency)
        return skip(
          JSON.stringify([previous.emergency.name, previous.emergency.phone]) ===
            JSON.stringify([emergency.name, emergency.phone])
            ? "Déjà dans ce groupe."
            : "Un autre contact est déjà enregistré. Fiche inchangée.",
        );
      if (contacts.has(previous.person)) return skip("Contact déjà lu sur une autre ligne.");
      contacts.set(previous.person, { id: previous.id, emergency });
      return {
        status: "update",
        groupName,
        message: "Contact ajouté à sa fiche.",
        contact: emergency,
      };
    }
    const elsewhere = Array.from(names.get(identityKey(member)) ?? []).some(
      (id) => id !== member.groupId,
    );
    remember(member);
    additions.push(member);
    return {
      status: "ready",
      groupName,
      ...(emergency && { contact: emergency }),
      ...(elsewhere
        ? { message: "Même nom et prénom dans un autre groupe. Une fiche distincte sera créée." }
        : {}),
    };
  });
  return { results, additions, pending, contacts: [...contacts.values()] };
}

/** A second request rechecks the exact set of additions under the SQLite write lock. */
export function importSwimmers(
  db: Db,
  user: AuthUser,
  input: ImportSwimmersInput,
): ImportSwimmersResponse {
  return db.transaction(
    (tx) => {
      const { additions, results, pending, contacts } = checkRows(tx, input);
      const newGroups = [...pending.values()];
      const valid =
        additions.length + contacts.length > 0 && !results.some((r) => r.status === "error");
      const confirmation = valid
        ? createHash("sha256")
            .update(JSON.stringify([user.id, additions, contacts, results, newGroups]))
            .digest("hex")
        : undefined;
      if (!input.confirmation) return { results, confirmation, newGroups, created: 0, updated: 0 };
      if (confirmation !== input.confirmation) {
        throw new AppError("CONFLICT", "Les données ont changé. Vérifie le fichier à nouveau.");
      }
      const ids = new Map<string, string>();
      for (const [ref, name] of pending) {
        const group = insertGroup(tx, user, { name, color: "#0077b6" });
        ids.set(ref, group.id);
      }
      for (const member of additions) {
        const groupId = ids.get(member.groupId) ?? member.groupId;
        insertSwimmer(tx, user, { ...member, groupId, id: uuidv7() }, "csv");
      }
      for (const { id, emergency } of contacts) updateSwimmer(db, user, id, { emergency });
      for (const id of new Set(additions.map((m) => ids.get(m.groupId) ?? m.groupId)))
        checkCapacity(tx, id);
      return { results, newGroups, created: additions.length, updated: contacts.length };
    },
    { behavior: input.confirmation ? "immediate" : "deferred" },
  );
}
