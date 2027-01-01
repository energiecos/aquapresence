import { useAuth } from "../auth/AuthContext";
import { useClub } from "../club/ClubProvider";
import { closureText } from "../planning/message";
import { MessageSheet } from "../planning/MessageSheet";
import { Venues } from "./Venues";
import {
  dayFr,
  addDays,
  closureIdeas,
  closureInput,
  noticeInput,
  calendarSchema,
  SCHOOL_CALENDAR_END,
  SCHOOL_ZONES,
  toParisDate,
  toParisTime,
  type Closure,
  type ClosureIdea,
  type Notice,
  type SchoolZone,
} from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { Sheet } from "../../components/ui/Sheet";
import { Select } from "../../components/ui/Select";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { dayLabel } from "./lib";
import { useAdminQuery, useAdminWrite } from "./query";
import { Async, CheckRow, ErrorNote } from "./ui";

type Item = Notice | Closure;
const label = (item: Item) => ("title" in item ? item.title : item.reason);
const audience = { all: "Tout le club", coach: "Entraîneurs", admin: "Administrateurs" };
const dateTime = (s: string) => dayFr(s.slice(0, 10)) + " à " + s.slice(11, 16);

export function CalendarPage({ alerts = false }: { alerts?: boolean }) {
  const [directory, show] = useState(false);
  const admin = useAuth().user?.role === "admin";
  const section = alerts ? "notices" : "closures";
  const q = useAdminQuery(["calendar"], "/calendar", calendarSchema);
  const [editing, edit] = useState<Item | "new" | null>(null);
  const [idea, prepare] = useState<ClosureIdea>();
  const [deleting, remove] = useState<Item | null>(null);
  const [telling, tell] = useState<Closure>();
  const { club } = useClub();
  const del = useAdminWrite("DELETE");
  const toggle = useAdminWrite("PATCH");
  const path = "/calendar/" + section;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{alerts ? "Annonces du club" : "Fermetures"}</h2>
        <Button onClick={() => edit("new")}>
          {alerts ? "Nouvelle annonce" : "Nouvelle fermeture"}
        </Button>
      </div>
      <p className="text-muted">
        {alerts
          ? "Chaque destinataire voit le message à la connexion et lors de sa publication. Les heures sont celles de Paris."
          : "Une fermeture suspend les créneaux concernés et les séances planifiées sans pointage. La suppression de la fermeture rétablit ces séances."}
      </p>
      {admin && !alerts && (
        <>
          <Button variant="secondary" onClick={() => show(!directory)}>
            {directory ? "Masquer les lieux" : "Gérer les lieux"}
          </Button>
          <div hidden={!directory}>{directory && <Venues />}</div>
        </>
      )}
      <ErrorNote error={del.error ?? toggle.error} />
      <Async q={q}>
        {(data) => {
          const list = data[section];
          return !list.length ? (
            <Card>{alerts ? "Aucune annonce." : "Aucune fermeture enregistrée."}</Card>
          ) : (
            list.map((item) => (
              <Card key={item.id} className="space-y-2">
                <h3 className="font-bold wrap-anywhere">{label(item)}</h3>
                {"message" in item ? (
                  <>
                    <p className="text-sm text-muted">
                      {item.enabled ? "Activée" : "Suspendue"} · {audience[item.audience]} ·{" "}
                      {dateTime(item.starts)} → {dateTime(item.ends)}
                    </p>
                    <p className="whitespace-pre-wrap wrap-anywhere">{item.message}</p>
                  </>
                ) : (
                  <p>
                    {item.location || "Tous les sites"} · {dayFr(item.startDate)}
                    {item.startDate !== item.endDate && " → " + dayFr(item.endDate)} ·{" "}
                    {item.startTime} – {item.endTime}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => edit(item)}>
                    Modifier
                  </Button>
                  {"reason" in item && (
                    <Button variant="secondary" onClick={() => tell(item)}>
                      Prévenir
                    </Button>
                  )}
                  {"enabled" in item && (
                    <Button
                      variant="secondary"
                      disabled={toggle.isPending}
                      onClick={() =>
                        toggle.mutate({
                          path: path + "/" + item.id,
                          body: { ...item, enabled: !item.enabled },
                        })
                      }
                    >
                      {item.enabled ? "Suspendre" : "Réactiver"}
                    </Button>
                  )}
                  <Button variant="ghost" className="text-danger" onClick={() => remove(item)}>
                    Supprimer
                  </Button>
                </div>
              </Card>
            ))
          );
        }}
      </Async>
      {!alerts && q.data && <Ideas closures={q.data.closures} onPick={prepare} />}
      {telling && (
        <MessageSheet text={closureText(club.name, telling)} onClose={() => tell(undefined)} />
      )}
      {(editing || idea) && (
        <Editor
          idea={idea}
          names={q.data?.venueNames ?? []}
          path={path}
          item={!editing || editing === "new" ? undefined : editing}
          alerts={alerts}
          close={() => {
            edit(null);
            prepare(undefined);
          }}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        title={alerts ? "Supprimer l’annonce ?" : "Retirer la fermeture ?"}
        message={deleting ? label(deleting) : ""}
        danger
        confirmLabel="Supprimer"
        onCancel={() => remove(null)}
        onConfirm={() => {
          if (deleting) del.mutate({ path: path + "/" + deleting.id });
          remove(null);
        }}
      />
    </div>
  );
}

const ZONE = "aq.zone"; // a convenience of this device, not a club setting
function storedZone() {
  try {
    return SCHOOL_ZONES.find((z) => z === localStorage.getItem(ZONE)) ?? "";
  } catch {
    return "";
  }
}

/** Public holidays and school breaks to come. Each one only fills the form: the office decides. */
function Ideas({ closures, onPick }: { closures: Closure[]; onPick(idea: ClosureIdea): void }) {
  const [zone, setZone] = useState<SchoolZone | "">(storedZone);
  const today = toParisDate(new Date().toISOString());
  const list = closureIdeas(today, zone, closures);
  return (
    <Card className="space-y-3">
      <h3 className="font-bold">Jours fériés et vacances à venir</h3>
      <p className="text-sm text-muted">
        Rien n’est fermé tant que tu n’as pas enregistré la fermeture. Vérifie les dates sur le site
        du ministère. Corse, Alsace-Moselle et outre-mer ne sont pas pris en compte.
      </p>
      <Select
        label="Zone scolaire du club"
        value={zone}
        onChange={(e) => {
          const next = SCHOOL_ZONES.find((z) => z === e.target.value) ?? "";
          setZone(next);
          try {
            localStorage.setItem(ZONE, next);
          } catch {
            /* private browsing: asked again next time */
          }
        }}
      >
        <option value="">Jours fériés seulement</option>
        <option value="A">
          Zone A · Besançon, Bordeaux, Clermont-Ferrand, Dijon, Grenoble, Limoges, Lyon, Poitiers
        </option>
        <option value="B">
          Zone B · Aix-Marseille, Amiens, Lille, Nancy-Metz, Nantes, Nice, Normandie, Orléans-Tours,
          Reims, Rennes, Strasbourg
        </option>
        <option value="C">Zone C · Créteil, Montpellier, Paris, Toulouse, Versailles</option>
      </Select>
      {zone && addDays(today, 365) > SCHOOL_CALENDAR_END && (
        <p className="text-sm text-warn">
          Vacances connues jusqu’au {dayFr(SCHOOL_CALENDAR_END)}. Mets l’application à jour pour la
          suite.
        </p>
      )}
      <ul className="divide-y divide-line/60">
        {list.map((i) => (
          <li
            key={i.reason + i.startDate}
            className="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <span>
              <span className="block font-semibold">{i.reason}</span>
              <span className="text-sm text-muted">
                {i.startDate === i.endDate
                  ? dayLabel(i.startDate) + i.startDate.slice(0, 4).padStart(5, "/")
                  : `${dayFr(i.startDate)} → ${dayFr(i.endDate)}`}
              </span>
            </span>
            <Button
              variant="secondary"
              aria-label={`Préparer la fermeture : ${i.reason}, ${dayFr(i.startDate)}`}
              onClick={() => onPick(i)}
            >
              Préparer
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Editor({
  idea,
  names,
  path,
  item,
  alerts,
  close,
}: {
  idea?: ClosureIdea;
  names: string[];
  path: string;
  item?: Item;
  alerts: boolean;
  close(): void;
}) {
  const save = useAdminWrite(item ? "PATCH" : "POST");
  const iso = new Date().toISOString();
  const today = toParisDate(iso);
  const c = item && "reason" in item ? item : undefined;
  const n = item && "title" in item ? item : undefined;
  const [date, setDate] = useState((c ?? idea)?.startDate ?? today);
  const [end, setEnd] = useState((c ?? idea)?.endDate ?? today);
  const [day, allDay] = useState(!c || (c.startTime === "00:00" && c.endTime === "24:00"));
  const [error, setError] = useState("");
  const [enabled, setEnabled] = useState(n?.enabled ?? true);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    const body = alerts
      ? {
          title: text("title"),
          message: text("message"),
          starts: text("starts"),
          ends: text("ends"),
          level: text("level"),
          audience: text("audience"),
          enabled,
        }
      : {
          reason: text("reason"),
          location: text("location"),
          startDate: date,
          endDate: end,
          startTime: day ? "00:00" : text("startTime"),
          endTime: day ? "24:00" : text("endTime"),
        };
    const parsed = alerts ? noticeInput.safeParse(body) : closureInput.safeParse(body);
    if (!parsed.success)
      return setError("Vérifie les champs et choisis une fin postérieure au début.");
    setError("");
    save.mutate(
      { path: item ? path + "/" + item.id : path, body: parsed.data },
      { onSuccess: close },
    );
  }
  return (
    <Sheet open title={alerts ? "Annonce du club" : "Fermeture de l’établissement"} onClose={close}>
      <form className="space-y-4" onSubmit={submit}>
        {alerts ? (
          <>
            <Input label="Titre" name="title" required maxLength={100} defaultValue={n?.title} />
            <label className="block space-y-1">
              Message
              <textarea
                className="block min-h-32 w-full rounded-xl border border-line bg-surface p-3"
                required
                name="message"
                maxLength={1500}
                defaultValue={n?.message}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <Select label="Type" name="level" defaultValue={n?.level}>
                <option value="info">Information</option>
                <option value="important">Urgent</option>
                <option value="event">Événement</option>
              </Select>
              <Select label="Destinataires" name="audience" defaultValue={n?.audience}>
                {Object.entries(audience).map(([v, t]) => (
                  <option key={v} value={v}>
                    {t}
                  </option>
                ))}
              </Select>
            </div>
            <Input
              type="datetime-local"
              label="Afficher à partir du"
              name="starts"
              required
              defaultValue={n?.starts ?? today + "T" + toParisTime(iso)}
            />
            <Input
              type="datetime-local"
              label="Retirer le"
              name="ends"
              required
              defaultValue={n?.ends ?? addDays(today, 1) + "T" + toParisTime(iso)}
            />
            <CheckRow label="Diffusion activée" checked={enabled} onChange={setEnabled} />
          </>
        ) : (
          <>
            <Input
              label="Motif"
              name="reason"
              placeholder="Vidange, travaux, fermeture exceptionnelle…"
              maxLength={160}
              required
              defaultValue={(c ?? idea)?.reason}
            />
            <Input
              name="location"
              list="known-venues"
              label="Lieu exact du créneau (vide pour tout le club)"
              defaultValue={c?.location}
              maxLength={120}
            />
            <datalist id="known-venues">
              {names.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                type="date"
                label="Début"
                required
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  if (end === date || end < e.target.value) setEnd(e.target.value);
                }}
              />
              <Input
                type="date"
                label="Fin incluse"
                required
                min={date}
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </div>
            <CheckRow label="Journée entière" checked={day} onChange={allDay} />
            {!day && (
              <div className="grid grid-cols-2 gap-3">
                <Input
                  name="startTime"
                  type="time"
                  required
                  label="Chaque jour de"
                  defaultValue={c?.startTime ?? "08:00"}
                />
                <Input
                  name="endTime"
                  type="time"
                  label="À"
                  required
                  defaultValue={c && c.endTime !== "24:00" ? c.endTime : "18:00"}
                />
              </div>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <ErrorNote error={save.error} />
        <div className="grid gap-2">
          <Button type="submit" loading={save.isPending}>
            Enregistrer
          </Button>
          <Button variant="secondary" onClick={close}>
            Annuler
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
