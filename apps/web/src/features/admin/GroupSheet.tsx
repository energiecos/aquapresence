import { usersResponseSchema, type AdminGroup } from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { useAdminQuery, useAdminWrite } from "./query";
import { Async, CheckRow, ErrorNote } from "./ui";

const NEW_COLOR = "#0077b6";

export function GroupSheet({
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
