import {
  slotsResponseSchema,
  usersResponseSchema,
  type AdminGroup,
  type Slot,
  type User,
} from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { Icon } from "../../components/ui/Icon";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { VenueInput } from "../../components/ui/VenueInput";
import { WEEKDAYS, slotPatch, slotToForm, type SlotForm } from "./lib";
import { useAdminQuery, useAdminWrite } from "./query";
import { Async, CheckRow, ErrorNote } from "./ui";

function SlotSheet({
  groupId,
  slot,
  coaches,
  open,
  onClose,
  onSaved,
}: {
  groupId: string;
  slot: Slot | null; // null = new slot
  coaches: User[]; // every account, to name a deactivated default coach too
  open: boolean;
  onClose(): void;
  onSaved(note: string | null): void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={slot ? "Modifier le créneau" : "Nouveau créneau"}>
      {open && (
        <SlotForm
          key={slot?.id ?? "new"}
          groupId={groupId}
          slot={slot}
          coaches={coaches}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </Sheet>
  );
}

const EMPTY_SLOT: SlotForm = {
  weekday: 1,
  startTime: "18:00",
  endTime: "19:00",
  location: "",
  defaultCoachId: "",
  coachLocked: false,
  active: true,
};

function SlotForm({
  groupId,
  slot,
  coaches,
  onClose,
  onSaved,
}: {
  groupId: string;
  slot: Slot | null;
  coaches: User[];
  onClose(): void;
  onSaved(note: string | null): void;
}) {
  const save = useAdminWrite<{ updatedSessions?: number }>(slot ? "PATCH" : "POST");
  const initial = slot ? slotToForm(slot) : EMPTY_SLOT;
  const [f, setF] = useState(initial);
  const [applyToFuture, setApplyToFuture] = useState(false);
  const [days, setDays] = useState<number[]>([]); // creation only: the same slot on each of them
  const set = <K extends keyof SlotForm>(k: K, v: SlotForm[K]) => setF((p) => ({ ...p, [k]: v }));
  // active accounts, plus the current default coach even if deactivated (keeps the select honest)
  const options = coaches.filter((c) => c.active);
  const invalid = !!f.defaultCoachId && !options.some((c) => c.id === f.defaultCoachId);

  function submit(e: FormEvent) {
    e.preventDefault();
    const body = slot
      ? slotPatch(initial, f, applyToFuture)
      : {
          ...f,
          weekday: days[0],
          alsoOn: days.slice(1),
          location: f.location.trim() || null,
          defaultCoachId: f.defaultCoachId || null,
        };
    save.mutate(
      { path: slot ? `/slots/${slot.id}` : `/groups/${groupId}/slots`, body },
      {
        onSuccess: (r) => {
          onSaved(
            applyToFuture
              ? `${r.updatedSessions ?? 0} séance(s) future(s) mise(s) à jour.`
              : days.length > 1
                ? `${days.length} créneaux ajoutés.`
                : null,
          );
          onClose();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {slot ? (
        <Select
          label="Jour"
          value={f.weekday}
          onChange={(e) => set("weekday", Number(e.target.value))}
        >
          {WEEKDAYS.map((d, i) => (
            <option key={d} value={i + 1}>
              {d}
            </option>
          ))}
        </Select>
      ) : (
        <fieldset>
          <legend className="font-medium">Jours, un ou plusieurs</legend>
          <div className="grid grid-cols-2 sm:grid-cols-3">
            {WEEKDAYS.map((d, i) => (
              <CheckRow
                key={d}
                label={d}
                checked={days.includes(i + 1)}
                onChange={(on) =>
                  setDays((now) =>
                    (on ? [...now, i + 1] : now.filter((x) => x !== i + 1)).sort((a, b) => a - b),
                  )
                }
              />
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Input
          label="Début"
          type="time"
          value={f.startTime}
          onChange={(e) => set("startTime", e.target.value)}
          required
        />
        <Input
          label="Fin"
          type="time"
          value={f.endTime}
          onChange={(e) => set("endTime", e.target.value)}
          required
        />
      </div>
      <VenueInput
        label="Lieu"
        value={f.location}
        onChange={(e) => set("location", e.target.value)}
      />
      <Select
        label="Entraîneur par défaut"
        value={f.defaultCoachId}
        onChange={(e) => set("defaultCoachId", e.target.value)}
      >
        <option value="">Titulaire du groupe ou séance libre</option>
        {invalid && (
          <option disabled value={f.defaultCoachId}>
            Affectation à corriger
          </option>
        )}
        {options.map((c) => (
          <option key={c.id} value={c.id}>
            {c.displayName}
            {c.active ? "" : " (désactivé)"}
          </option>
        ))}
      </Select>
      {f.defaultCoachId && (
        <p className="text-sm text-muted">
          Vérifie que cet entraîneur figure aussi parmi les titulaires ou remplaçants du groupe pour
          accéder aux appels.
        </p>
      )}
      <CheckRow
        label="Verrouiller : les séances générées sont imposées à cet entraîneur"
        checked={f.coachLocked}
        onChange={(v) => set("coachLocked", v)}
      />
      {slot && (
        <>
          <CheckRow label="Créneau actif" checked={f.active} onChange={(v) => set("active", v)} />
          <CheckRow
            label="Appliquer aux séances futures déjà créées"
            checked={applyToFuture}
            onChange={setApplyToFuture}
          />
        </>
      )}
      <ErrorNote error={save.error} />
      <div className="grid gap-3">
        <Button
          type="submit"
          disabled={
            (!slot && !days.length) ||
            f.endTime <= f.startTime ||
            (invalid && (f.active || applyToFuture))
          }
          loading={save.isPending}
        >
          Enregistrer
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

/** The weekly slots of a group, inactive ones included. */
export function SlotsPanel({ group, box }: { group: AdminGroup; box: string }) {
  const q = useAdminQuery(
    ["groups", group.id, "slots"],
    `/groups/${group.id}/slots`,
    slotsResponseSchema,
  );
  const coaches =
    useAdminQuery(["users"], "/users", usersResponseSchema).data?.users ?? ([] as User[]);
  const [editing, setEditing] = useState<{ slot: Slot | null } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const name = (id: string | null) => coaches.find((c) => c.id === id)?.displayName;
  return (
    <>
      {note && (
        <p role="status" className="p-4 font-medium text-ok">
          {note}
        </p>
      )}
      <Async q={q}>
        {({ slots }) => (
          <ul className={box}>
            {!slots.length && <li className="line text-muted">Aucun créneau.</li>}
            {slots.map((s) => (
              <li key={s.id} className="line">
                <p className={"min-w-0 flex-1" + (s.active ? "" : " text-muted")}>
                  <span className="font-semibold">
                    {WEEKDAYS[s.weekday - 1]} · {s.startTime}–{s.endTime}
                  </span>
                  <span className="block text-sm text-muted">
                    {[
                      s.location,
                      s.defaultCoachId
                        ? `Responsable du créneau · ${name(s.defaultCoachId) ?? "…"}${s.coachLocked ? " 🔒" : ""}`
                        : s.coachLocked
                          ? "Réservé à l’administration"
                          : group.coachIds?.length
                            ? "Titulaire du groupe"
                            : "Séance libre",
                      !s.active && "inactif",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </p>
                <Button variant="secondary" onClick={() => setEditing({ slot: s })}>
                  Modifier
                </Button>
              </li>
            ))}
            <li>
              <button
                type="button"
                className="line font-semibold text-brand"
                onClick={() => setEditing({ slot: null })}
              >
                <Icon name="plus" className="size-5" /> Ajouter un créneau
              </button>
            </li>
          </ul>
        )}
      </Async>
      <SlotSheet
        groupId={group.id}
        slot={editing?.slot ?? null}
        coaches={coaches.filter((c) => c.role === "admin" || group.coachIds?.includes(c.id))}
        open={!!editing}
        onClose={() => setEditing(null)}
        onSaved={setNote}
      />
    </>
  );
}
