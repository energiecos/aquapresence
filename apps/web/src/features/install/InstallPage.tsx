import { useClub } from "../club/ClubProvider";
import { PageHeader } from "../layout/PageHeader";
import { Link } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { isIos, isStandalone, promptInstall, useInstallPrompt } from "../../lib/install";

const IOS_STEPS = [
  "Ouvre le site du club dans Safari.",
  "Touche le bouton Partager (le carré avec la flèche vers le haut), en bas de l'écran.",
  "Fais défiler et touche « Sur l'écran d'accueil ».",
  "Touche « Ajouter » : l'icône apparaît avec tes autres applis.",
];

export function InstallPage() {
  const { club } = useClub();
  const prompt = useInstallPrompt();
  const standalone = isStandalone();
  return (
    <>
      <PageHeader
        title="Installer l’application"
        back={{ to: "/profil", label: "Retour au profil" }}
      />
      <div className="max-w-2xl space-y-4">
        {standalone ? (
          <Card>
            <Badge tone="ok">Installée</Badge>
            <p className="mt-2">L’application {club.name} est installée sur cet appareil.</p>
          </Card>
        ) : isIos() ? (
          <Card>
            <h2 className="mb-2 text-lg font-bold">Sur iPhone et iPad</h2>
            <ol className="list-decimal space-y-2 pl-5">
              {IOS_STEPS.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </Card>
        ) : (
          <Card className="space-y-3">
            <h2 className="text-lg font-bold">Sur ordinateur ou Android</h2>
            {prompt ? (
              <Button className="w-full" onClick={() => void promptInstall()}>
                Installer l'application
              </Button>
            ) : (
              <p className="text-muted">
                Cherche l’option d’installation dans le menu du navigateur ou dans la barre
                d’adresse. Tu peux aussi garder le site dans tes favoris.
              </p>
            )}
          </Card>
        )}
        <Card className="text-muted">
          Connecte-toi avec du réseau et attends la fin de la synchronisation avant ton premier
          appel hors ligne. Les données locales peuvent être effacées par le navigateur. Synchronise
          les appels dès que le réseau revient.
        </Card>
        <Link
          to="/profil"
          className="block min-h-12 text-center leading-[3rem] text-brand underline"
        >
          Retour au profil
        </Link>
      </div>
    </>
  );
}
