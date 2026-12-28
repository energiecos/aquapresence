import { clubSchema, defaultClub, type Club } from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { api } from "../../lib/api";
import { useClub } from "../club/ClubProvider";
import { Pool } from "../auth/Pool";

const fields = {
  logo: "Logo et icône de l’application",
  favicon: "Favicon personnalisé",
  cover: "Photo d’accueil",
};
type Slot = keyof typeof fields;

// Redraw a single frame, without uploading the original file or its embedded metadata.
async function imagePatch(file: File, slot: Slot): Promise<Partial<Club>> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024)
    throw new Error("Choisis un PNG, JPEG ou WebP de 8 Mo maximum.");
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    img.src = url;
    await img.decode();
    const draw = (size: number, photo = false) => {
      const canvas = document.createElement("canvas");
      const factor = photo
        ? Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight))
        : size / Math.max(img.naturalWidth, img.naturalHeight);
      const w = Math.max(1, Math.round(img.naturalWidth * factor)),
        h = Math.max(1, Math.round(img.naturalHeight * factor));
      canvas.width = photo ? w : size;
      canvas.height = photo ? h : size;
      const ctx = canvas.getContext("2d")!;
      if (size !== 48) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      return photo ? canvas.toDataURL("image/jpeg", 0.78) : canvas.toDataURL();
    };
    if (slot === "logo") return { logo: { large: draw(512), small: draw(192), apple: draw(180) } };
    if (slot === "favicon") return { favicon: draw(48) };
    for (const size of [1440, 1080, 800, 540]) {
      const cover = draw(size, true);
      if (cover.length <= 365000) return { cover };
    }
    throw new Error("Photo trop volumineuse.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ClubPage() {
  const { club, publish } = useClub();
  const [draft, setDraft] = useState<Club | null>(null);
  const value = draft ?? club;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  function change(patch: Partial<Club>) {
    setDraft({ ...value, ...patch });
    setError("");
    setSaved(false);
  }
  async function choose(file: File, slot: Slot) {
    setBusy(true);
    setSaved(false);
    try {
      const patch = await imagePatch(file, slot);
      const next = { ...value, ...patch };
      if (
        !clubSchema.safeParse({ ...next, name: "Club" }).success ||
        JSON.stringify(next).length > 950000
      )
        throw new Error(
          "L’ensemble est trop lourd. Utilise un logo plus simple ou une photo plus petite.",
        );
      change(patch);
    } catch (e) {
      setError(
        e instanceof Error && !(e instanceof DOMException)
          ? e.message
          : "Image illisible. Choisis une autre image.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const body = clubSchema.parse(value);
      const { revision } = await api<{ revision: string }>("/api/admin/club", { body });
      publish({ ...body, revision });
      setDraft(null);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  }
  const logo = value.logo?.small ?? "/icons/icon-192.png";
  return (
    <div className="space-y-5">
      <h2 className="text-2xl font-bold">Identité du club</h2>
      <div className="grid items-start gap-6 md:grid-cols-2">
        <form onSubmit={save} className="min-w-0">
          <Card>
            <fieldset disabled={busy} className="min-w-0 space-y-5">
              <Input
                required
                label="Nom de l’application"
                value={value.name}
                maxLength={56}
                onChange={(e) => change({ name: e.target.value })}
              />
              <Input
                label="Message d’accueil"
                value={value.welcome}
                maxLength={160}
                onChange={(e) => change({ welcome: e.target.value })}
              />
              <p className="text-sm text-muted">
                Ces éléments sont publics. Choisis des images PNG, JPEG ou WebP de 8 Mo maximum.
              </p>
              {(Object.keys(fields) as Slot[]).map((slot) => (
                <div key={slot} className="border-t border-line pt-4">
                  <label className="block font-medium">
                    {fields[slot]}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="mt-2 block w-full min-w-0 truncate text-sm text-muted file:mr-3 file:min-h-11 file:rounded-lg file:bg-bg file:px-3 file:font-semibold file:text-brand"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void choose(file, slot);
                      }}
                    />
                  </label>
                  <p className="mt-1 text-sm text-muted">
                    {slot === "logo"
                      ? "Format carré conseillé, 512 × 512 pixels ou plus."
                      : slot === "favicon"
                        ? "Par défaut, le navigateur reprend le logo."
                        : "Choisis une photo dont le sujet est bien centré."}
                  </p>
                  {value[slot] && (
                    <button
                      type="button"
                      className="min-h-11 text-sm font-semibold text-danger"
                      onClick={() => change({ [slot]: null })}
                    >
                      Retirer
                    </button>
                  )}
                </div>
              ))}
              {error && (
                <p role="alert" className="text-danger">
                  {error}
                </p>
              )}
              {saved && (
                <p role="status" className="text-ok">
                  Identité enregistrée.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" loading={busy} disabled={!draft || !value.name.trim()}>
                  Enregistrer
                </Button>
                {draft && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setDraft(null);
                      setError("");
                    }}
                  >
                    Annuler
                  </Button>
                )}
                <Button
                  variant="ghost"
                  onClick={() => change({ ...defaultClub, revision: club.revision })}
                >
                  Valeurs par défaut
                </Button>
              </div>
            </fieldset>
          </Card>
        </form>
        <div className="min-w-0 space-y-4 md:sticky md:top-6">
          <Card className="space-y-4">
            <h3 className="font-bold">Aperçu de la connexion</h3>
            <div className="overflow-hidden rounded-xl border border-line">
              <div className="flex items-center gap-2 bg-bg px-4 py-3 text-sm">
                <img alt="" className="size-4" src={value.favicon ?? logo} />
                <span className="truncate">{value.name}</span>
              </div>
              <div className="relative h-52 overflow-hidden bg-brand">
                {value.cover ? (
                  <img className="size-full object-cover" alt="" src={value.cover} />
                ) : (
                  <Pool />
                )}
                <div className="absolute inset-0 flex items-start gap-3 bg-linear-to-b from-black/60 to-transparent to-70% p-5 text-white">
                  <img src={logo} className="size-11 rounded-xl" alt="" />
                  <span className="min-w-0 truncate pt-2 text-xl font-bold">{value.name}</span>
                </div>
              </div>
              <div className="space-y-2 p-5">
                <strong className="text-xl">Connexion</strong>
                <p className="break-words text-muted">{value.welcome}</p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <img
                className="size-16 rounded-2xl border border-line"
                src={logo}
                alt="Icône mobile"
              />
              <p className="text-sm text-muted">
                L’icône des applications déjà installées peut nécessiter un nouvel ajout à l’écran
                d’accueil.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
