import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Sheet } from "../../components/ui/Sheet";

/** A text ready to send: the phone asks where (WhatsApp, SMS…). The application sends nothing itself. */
export function MessageSheet({ text, onClose }: { text: string; onClose(): void }) {
  const [value, setValue] = useState(text);
  const [result, setResult] = useState<string>();
  const share = async () => {
    try {
      await navigator.share({ text: value });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        setResult("Partage impossible sur cet appareil. Copie le message.");
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setResult("Message copié.");
    } catch {
      setResult("Copie impossible. Sélectionne le texte à la main.");
    }
  };
  const canShare = typeof navigator.share === "function";
  return (
    <Sheet open onClose={onClose} title="Message à partager">
      <div className="space-y-4">
        <label className="block space-y-1">
          <span className="font-medium">Message</span>
          <textarea
            className="block min-h-52 w-full rounded-xl border border-line bg-surface p-3"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setResult(undefined);
            }}
          />
        </label>
        <p className="text-sm text-muted">
          Relis, puis choisis l’application et les destinataires. N’ajoute aucun nom de nageur.
        </p>
        <p role="status" className="font-medium empty:hidden">
          {result}
        </p>
        <div className="grid gap-3">
          {canShare && (
            <Button disabled={!value.trim()} onClick={() => void share()}>
              Partager
            </Button>
          )}
          <Button
            variant={canShare ? "secondary" : "primary"}
            disabled={!value.trim()}
            onClick={() => void copy()}
          >
            Copier
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
