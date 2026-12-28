import { Camps } from "./Camps";
import { VenueInput } from "../../components/ui/VenueInput";
import { Places, usePlaces } from "./Places";
import { TrashPanel } from "./TrashPanel";
import { EnrollmentPreview } from "./EnrollmentPreview";
import {
  adminGroupsResponseSchema,
  slotsResponseSchema,
  usersResponseSchema,
  type AdminGroup,
  type Slot,
  type User,
} from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { useContextMenu, type MenuItem } from "../../components/ui/ContextMenu";
import { Input } from "../../components/ui/Input";
import { Icon } from "../../components/ui/Icon";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { WEEKDAYS, slotPatch, slotToForm, type SlotForm } from "./lib";
import { useAdminQuery, useAdminWrite } from "./query";
import { Async, CheckRow, ErrorNote } from "./ui";
import { DeleteGroupSheet } from "./DeleteGroupSheet";
import { RosterExport } from "./RosterExport";
import { ImportSwimmers } from "./ImportSwimmers";

const NEW_COLOR = "#0077b6";

function GroupSheet({
  group,
  open,
  onClose,
}: {
  group: AdminGroup | null;
  open: boolean;
  onClose(): void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={group ? "Modifier le groupe" : "Nouveau groupe"}>
      {open && <GroupForm key={group?.id ?? "new"} group={group} onClose={onClose} />}
    </Sheet>
  );
}

function GroupForm({ group, onClose }: { group: AdminGroup | null; onClose(): void }) {
  const save = useAdminWrite(group ? "PATCH" : "POST");
  const [name, setName] = useState(group?.name ?? "");
  const roster = useAdminQuery(["users"], "/users", usersResponseSchema);
  const [priority, setPriority] = useState(String(group?.priority ?? 100));
  const [coachIds, setCoachIds] = useState(group?.coachIds ?? []);
  const [color, setColor] = useState(group?.color ?? NEW_COLOR);

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(
      {
        path: group ? `/groups/${group.id}` : "/groups",
        body: { name, color, priority: Number(priority), coachIds },
      },
      { onSuccess: onClose },
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Input
        label="Nom"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={100}
        required
      />
      <Input
        label="Couleur"
        type="color"
        value={color}
        onChange={(e) => setColor(e.target.value)}
      />
      <Input
        type="number"
        label="Priorité d’affichage (0 en premier)"
        min={0}
        max={9999}
        required
        value={priority}
        onChange={(e) => setPriority(e.target.value)}
      />
      <fieldset className="space-y-3 rounded-xl border border-line p-3">
        <legend className="px-1 font-semibold">Équipe du groupe</legend>
        <Async q={roster}>
          {({ users }) => (
            <>
              <Select
                label="Titulaire du groupe"
                value={coachIds[0] ?? ""}
                onChange={(e) => {
                  const id = e.target.value;
                  setCoachIds(id ? [id, ...coachIds.filter((c) => c !== id)] : []);
                }}
              >
                <option value="">Aucune équipe fixe</option>
                {users
                  .filter((u) => u.active || u.id === coachIds[0])
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.displayName}
                      {!u.active ? " (inactif)" : ""}
                    </option>
                  ))}
              </Select>
              <p className="text-sm text-muted">
                Seuls le titulaire et les remplaçants peuvent consulter et exporter les présences de
                ce groupe en tant que coach. Le titulaire assure les séances sans responsable fixé
                sur le créneau. Changer de titulaire place le précédent parmi les remplaçants. «
                Aucune équipe fixe » retire toute l’équipe.
              </p>
              <fieldset>
                <legend className="font-semibold">
                  Remplaçants ({Math.max(0, coachIds.length - 1)})
                </legend>
                {!coachIds.length ? (
                  <p className="mt-1 text-sm text-muted">
                    Choisis un titulaire pour ajouter des remplaçants.
                  </p>
                ) : (
                  <>
                    <p className="mt-1 text-sm text-muted">
                      Coche les personnes qui peuvent prendre le relais. Une séance verrouillée
                      nécessite une réaffectation par un administrateur.
                    </p>
                    <div className="max-h-60 overflow-y-auto">
                      {users
                        .filter(
                          (u) => u.id !== coachIds[0] && (u.active || coachIds.includes(u.id)),
                        )
                        .map((u) => (
                          <CheckRow
                            key={u.id}
                            label={u.displayName + (u.active ? "" : " (inactif)")}
                            checked={coachIds.includes(u.id)}
                            onChange={(yes) =>
                              setCoachIds(
                                yes ? [...coachIds, u.id] : coachIds.filter((c) => c !== u.id),
                              )
                            }
                          />
                        ))}
                    </div>
                  </>
                )}
              </fieldset>
            </>
          )}
        </Async>
      </fieldset>
      <ErrorNote error={save.error} />
      <div className="grid gap-3">
        <Button type="submit" disabled={!name.trim()} loading={save.isPending}>
          Enregistrer
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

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

function SlotsPanel({ group, coaches }: { group: AdminGroup; coaches: User[] }) {
  const q = useAdminQuery(
    ["groups", group.id, "slots"],
    `/groups/${group.id}/slots`,
    slotsResponseSchema,
  );
  const [editing, setEditing] = useState<{ slot: Slot | null } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const name = (id: string | null) => coaches.find((c) => c.id === id)?.displayName;
  return (
    <div className="space-y-3 border-t border-line/60 pt-3">
      {note && (
        <p role="status" className="font-medium text-ok">
          {note}
        </p>
      )}
      <Async q={q}>
        {({ slots }) => (
          <ul className="space-y-2">
            {!slots.length && <li className="text-muted">Aucun créneau.</li>}
            {slots.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3">
                <p className={s.active ? undefined : "text-muted"}>
                  <span className="font-semibold">
                    {WEEKDAYS[s.weekday - 1]} · {s.startTime}–{s.endTime}
                  </span>
                  <br />
                  <span className="text-muted">
                    {[
                      s.location,
                      s.defaultCoachId
                        ? `Responsable du créneau · ${name(s.defaultCoachId) ?? "…"}${s.coachLocked ? " 🔒" : ""}`
                        : s.coachLocked
                          ? "Réservé à l’administration"
                          : group.coachIds?.length
                            ? "Titulaire du groupe"
                            : "Séance libre",
                    ]
                      .filter(Boolean)
                      .join(" · ") || "Sans entraîneur par défaut"}
                    {!s.active && " · inactif"}
                  </span>
                </p>
                <Button variant="secondary" onClick={() => setEditing({ slot: s })}>
                  Modifier
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Async>
      <Button variant="secondary" className="w-full" onClick={() => setEditing({ slot: null })}>
        Ajouter un créneau
      </Button>
      <SlotSheet
        groupId={group.id}
        slot={editing?.slot ?? null}
        coaches={coaches.filter((c) => c.role === "admin" || group.coachIds?.includes(c.id))}
        open={!!editing}
        onClose={() => setEditing(null)}
        onSaved={setNote}
      />
    </div>
  );
}

export function GroupsAdminPage() {
  const places = usePlaces();
  const ready =
    places.data?.groups.filter((g) => g.waiting && g.limit && g.peak < g.limit.maximum) ?? [];
  const q = useAdminQuery(["groups"], "/groups", adminGroupsResponseSchema);
  const users = useAdminQuery(["users"], "/users", usersResponseSchema);
  const coachName = (id: string) => {
    const u = users.data?.users.find((c) => c.id === id);
    return u ? u.displayName + (u.active ? "" : " (inactif)") : "…";
  };
  const archive = useAdminWrite("PATCH");
  const [editing, setEditing] = useState<{ group: AdminGroup | null } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<AdminGroup | null>(null);
  const [toArchive, setToArchive] = useState<AdminGroup | null>(null);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const menu = useContextMenu();
  const actions = (g: AdminGroup): MenuItem[] => [
    {
      label: "Créneaux",
      icon: "schedule",
      onSelect: () => setOpenId(openId === g.id ? null : g.id),
    },
    { label: "Modifier", icon: "edit", onSelect: () => setEditing({ group: g }) },
    {
      label: g.archived ? "Désarchiver" : "Archiver",
      icon: "backup",
      onSelect: () =>
        g.archived
          ? archive.mutate({ path: `/groups/${g.id}`, body: { archived: false } })
          : setToArchive(g),
    },
    { label: "Supprimer", icon: "trash", danger: true, onSelect: () => setToDelete(g) },
  ];

  const linked = q.data?.groups.find((g) => g.id === params.get("equipe"));
  if (params.get("stages") === "1") return <Camps back={() => setParams({}, { replace: true })} />;
  if (params.get("places") === "1") return <Places back={() => setParams({}, { replace: true })} />;
  if (params.get("import") === "1") {
    return (
      <Async q={q}>
        {({ groups }) => (
          <>
            <ImportSwimmers
              groups={groups.filter((g) => !g.archived)}
              onClose={() => setParams({}, { replace: true })}
              onCreateGroup={() => setEditing({ group: null })}
            />
            <GroupSheet group={null} open={!!editing} onClose={() => setEditing(null)} />
          </>
        )}
      </Async>
    );
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Groupes & créneaux</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setParams({ places: "1" })}>
            Places et essais
          </Button>
          <Button variant="secondary" onClick={() => setParams({ stages: "1" })}>
            Stages
          </Button>
          <TrashPanel />
          <EnrollmentPreview />
          <RosterExport groups={q.data?.groups ?? []} />
          <Button variant="secondary" onClick={() => setParams({ import: "1" })}>
            <Icon name="upload" />
            Importer un CSV
          </Button>
          <Button onClick={() => setEditing({ group: null })}>
            <Icon name="plus" />
            Nouveau
          </Button>
        </div>
      </div>
      <div className="space-y-3">
        {ready.length > 0 && (
          <Card>
            <p role="status" className="font-semibold">
              Places disponibles avec une file d’attente · {ready.map((g) => g.name).join(", ")}
            </p>
            <Button variant="ghost" onClick={() => setParams({ places: "1" })}>
              Examiner les demandes
            </Button>
          </Card>
        )}
        <ErrorNote error={archive.error} />
        <Async q={q}>
          {({ groups }) => (
            <ul className="space-y-3">
              {!groups.length && (
                <li>
                  <Card>Crée un groupe pour y ajouter des nageurs ou importer une liste.</Card>
                </li>
              )}
              {groups.map((g) => (
                <li key={g.id}>
                  <Card
                    className="space-y-3"
                    {...menu.on(g.name, [
                      {
                        label: "Voir les nageurs",
                        icon: "groups",
                        onSelect: () => void navigate("/groupes/" + g.id),
                      },
                      {
                        label: "Bilan du groupe",
                        icon: "history",
                        onSelect: () => void navigate("/historique?groupId=" + g.id),
                      },
                      ...actions(g),
                    ])}
                  >
                    <div className="grid items-center gap-3 lg:grid-cols-[minmax(0,1fr)_auto]">
                      <div className="flex flex-wrap items-center gap-3">
                        <span
                          className="size-6 shrink-0 rounded-full border border-line"
                          style={{ backgroundColor: g.color }}
                          aria-hidden="true"
                        />
                        <p className="min-w-0 flex-1 font-semibold wrap-anywhere">{g.name}</p>
                        <span className="text-sm text-muted">Ordre {g.priority ?? 100}</span>
                        {g.archived && <Badge>Archivé</Badge>}
                        <Link
                          className="inline-flex min-h-11 items-center font-semibold text-brand underline underline-offset-4"
                          to={"/groupes/" + g.id}
                        >
                          {g.swimmerCount} nageur{g.swimmerCount > 1 ? "s" : ""}
                        </Link>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {actions(g).map(({ label, danger, onSelect }) => (
                          <Button
                            key={label}
                            variant="secondary"
                            aria-expanded={label === "Créneaux" ? openId === g.id : undefined}
                            className={danger ? "px-2 text-danger" : "px-2"}
                            loading={
                              label.endsWith("rchiver") &&
                              archive.isPending &&
                              archive.variables?.path === `/groups/${g.id}`
                            }
                            onClick={onSelect}
                          >
                            {label}
                          </Button>
                        ))}
                      </div>
                    </div>
                    <div className="grid gap-1 text-sm wrap-anywhere sm:grid-cols-2">
                      <p>
                        <strong>Titulaire</strong> ·{" "}
                        {g.coachIds?.[0] ? coachName(g.coachIds[0]) : "Aucun"}
                      </p>
                      <p>
                        <strong>Remplaçants</strong> ·{" "}
                        {g.coachIds?.slice(1).map(coachName).join(", ") || "Aucun"}
                      </p>
                    </div>
                    {openId === g.id && <SlotsPanel group={g} coaches={users.data?.users ?? []} />}
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </Async>
      </div>
      <GroupSheet
        group={linked ?? editing?.group ?? null}
        open={!!editing || !!linked}
        onClose={() => {
          setEditing(null);
          if (linked) setParams({}, { replace: true });
        }}
      />
      {menu.view}
      {toDelete && (
        <DeleteGroupSheet
          groupId={toDelete.id}
          onClose={() => {
            if (openId === toDelete.id) setOpenId(null);
            setToDelete(null);
          }}
        />
      )}
      <ConfirmDialog
        open={!!toArchive}
        danger
        title="Archiver ce groupe ?"
        message={`« ${toArchive?.name ?? ""} » disparaît des listes des entraîneurs. Son historique est conservé et tu pourras le désarchiver.`}
        confirmLabel="Archiver"
        onConfirm={() => {
          if (toArchive)
            archive.mutate({ path: `/groups/${toArchive.id}`, body: { archived: true } });
          setToArchive(null);
        }}
        onCancel={() => setToArchive(null)}
      />
    </>
  );
}
