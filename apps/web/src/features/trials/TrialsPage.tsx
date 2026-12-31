import { dayFr, toParisDate, type Trial, type TrialCommand } from "@aquapresence/shared";
import { useState } from "react";
import { Link } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { Async, ErrorNote } from "../admin/ui";
import { useDecision, useTrials } from "./useTrials";

const nameOf = (t: Trial) => `${t.lastName.toLocaleUpperCase("fr")} ${t.firstName}`;

const lateFirst = (a: Trial, b: Trial) => Number(b.late) - Number(a.late);

export function TrialsPage() {
  const q = useTrials();
  const decide = useDecision();
  const [forcing, force] = useState<Trial>();
  const [refusing, refuse] = useState<Trial>();
  const [done, tell] = useState("");
  const send = (t: Trial, body: TrialCommand, message: string) => {
    tell("");
    decide.mutate(
      { id: t.id, ...body },
      {
        onSuccess: (r) =>
          tell(
            `${nameOf(t)} · ${body.action === "approve" && !r.done ? "ta validation est enregistrée, il manque l’autre" : message}.`,
          ),
      },
    );
  };
  return (
    <section className="space-y-5">
      <div>
        <Link to="/groupes" className="inline-flex min-h-12 items-center font-semibold text-brand">
          ← Groupes
        </Link>
        <h1 className="text-2xl font-bold">Nageurs à l’essai</h1>
        <p className="mt-1 text-muted">
          Un nageur à l’essai figure déjà dans l’appel du groupe. Il y est inscrit quand le référent
          du groupe et le président ont validé.
        </p>
      </div>
      {done && (
        <p role="status" className="font-semibold text-ok">
          {done}
        </p>
      )}
      <ErrorNote error={decide.error} />
      <Async q={q}>
        {({ trials, groups }) => (
          <>
            {!trials.length && <Card className="text-muted">Aucun nageur à l’essai.</Card>}
            {(
              [
                ["À valider par toi", trials.filter((t) => t.can.approve).sort(lateFirst)],
                [
                  "En attente d’une autre validation",
                  trials.filter((t) => !t.can.approve).sort(lateFirst),
                ],
              ] as const
            ).map(
              ([title, list]) =>
                !!list.length && (
                  <section key={title} aria-label={title} className="space-y-3">
                    <h2 className="text-lg font-bold">
                      {title} ({list.length})
                    </h2>
                    <ul className="grid items-start gap-4 md:grid-cols-2 2xl:grid-cols-3">
                      {list.map((t) => (
                        <li key={t.id}>
                          <TrialCard
                            t={t}
                            busy={decide.isPending}
                            onApprove={() =>
                              send(t, { action: "approve" }, `inscrit dans ${t.group}`)
                            }
                            onForce={() => force(t)}
                            onRefuse={() => refuse(t)}
                            onLink={(sourceId) =>
                              send(t, { action: "link", sourceId }, "fiches reliées")
                            }
                          />
                        </li>
                      ))}
                    </ul>
                  </section>
                ),
            )}
            {forcing && (
              <ForceSheet
                t={forcing}
                groups={groups.filter((g) => g.id !== forcing.from?.groupId)}
                onClose={() => force(undefined)}
                onChoose={(groupId, name) => {
                  force(undefined);
                  send(forcing, { action: "force", groupId }, `inscrit dans ${name}`);
                }}
              />
            )}
          </>
        )}
      </Async>
      <ConfirmDialog
        open={!!refusing}
        danger
        title="Refuser cet essai ?"
        message={
          refusing
            ? `${refusing.firstName} ${refusing.lastName} quitte l’appel de ${refusing.group}. ` +
              (refusing.from
                ? `Rien ne change dans son groupe, ${refusing.from.group}.`
                : "Sa fiche va dans la corbeille du bureau.")
            : ""
        }
        confirmLabel="Refuser l’essai"
        onCancel={() => refuse(undefined)}
        onConfirm={() => {
          if (refusing) send(refusing, { action: "refuse" }, "essai refusé");
          refuse(undefined);
        }}
      />
    </section>
  );
}

function TrialCard({
  t,
  busy,
  onApprove,
  onForce,
  onRefuse,
  onLink,
}: {
  t: Trial;
  busy: boolean;
  onApprove(): void;
  onForce(): void;
  onRefuse(): void;
  onLink(sourceId: string): void;
}) {
  const approvals = [
    ...(t.lead ? [[`Référent (${t.lead})`, t.leadBy] as const] : []),
    ["Président", t.officeBy] as const,
  ];
  return (
    <Card className="space-y-3">
      <div>
        <h3 className="text-lg font-bold wrap-anywhere">
          {nameOf(t)}
          {t.birthYear && <span className="font-normal text-muted"> · {t.birthYear}</span>}
        </h3>
        <p>
          <strong>{t.group}</strong> · {t.from ? `vient de ${t.from.group}` : "nouveau nageur"}
        </p>
        {t.from && <p className="text-sm">Une fois validé, il quitte {t.from.group}.</p>}
        <p className="text-sm text-muted">
          Proposé{t.proposedBy && ` par ${t.proposedBy}`} le {dayFr(toParisDate(t.createdAt))} ·{" "}
          {t.presences} présence{t.presences > 1 ? "s" : ""} à l’essai
        </p>
        {t.late && <Badge tone="danger">Décision en retard</Badge>}
      </div>
      <ul className="space-y-1">
        {approvals.map(([who, by]) => (
          <li key={who} className="flex flex-wrap items-center justify-between gap-2">
            <span>{who}</span>
            <Badge tone={by ? "ok" : "warn"}>{by ? `Validé par ${by}` : "En attente"}</Badge>
          </li>
        ))}
      </ul>
      {!t.lead && (
        <p className="text-sm text-muted">Ce groupe n’a pas de référent : le président suffit.</p>
      )}
      {t.namesakes.map((n) => (
        <div key={n.id} className="space-y-2 rounded-xl bg-warn/10 p-3">
          <p className="text-sm">Un nageur du même nom est inscrit dans {n.group}.</p>
          <Button variant="secondary" disabled={busy} onClick={() => onLink(n.id)}>
            C’est la même personne
          </Button>
        </div>
      ))}
      {(t.can.approve || t.can.force || t.can.refuse) && (
        <div className="flex flex-wrap gap-2">
          {t.can.approve && (
            <Button disabled={busy} aria-label={`Valider ${nameOf(t)}`} onClick={onApprove}>
              Valider
            </Button>
          )}
          {t.can.force && (
            <Button
              variant="secondary"
              disabled={busy}
              aria-label={`Forcer le groupe de ${nameOf(t)}`}
              onClick={onForce}
            >
              Forcer le groupe
            </Button>
          )}
          {t.can.refuse && (
            <Button
              variant="ghost"
              className="text-danger"
              disabled={busy}
              aria-label={`Refuser ${nameOf(t)}`}
              onClick={onRefuse}
            >
              Refuser
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function ForceSheet({
  t,
  groups,
  onClose,
  onChoose,
}: {
  t: Trial;
  groups: { id: string; name: string }[];
  onClose(): void;
  onChoose(groupId: string, name: string): void;
}) {
  const [groupId, choose] = useState(t.groupId);
  return (
    <Sheet open onClose={onClose} title={`Choisir le groupe de ${t.firstName} ${t.lastName}`}>
      <div className="space-y-4">
        <Select label="Groupe" value={groupId} onChange={(e) => choose(e.target.value)}>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </Select>
        <p>L’inscription est immédiate, sans attendre l’accord du référent.</p>
        {t.from && <p>Il quitte alors {t.from.group}.</p>}
        <div className="grid gap-3">
          <Button onClick={() => onChoose(groupId, groups.find((g) => g.id === groupId)!.name)}>
            Inscrire dans ce groupe
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
