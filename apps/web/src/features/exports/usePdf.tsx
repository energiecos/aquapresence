import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { ApiError, apiFile } from "../../lib/api";
import { canShareFile, saveBlob, shareFile } from "../../lib/download";
import { isIos, isStandalone } from "../../lib/install";

/** Downloads a PDF made by the server. `view` says what went wrong, or offers to share it on iOS. */
export function usePdf() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [file, setFile] = useState<{ blob: Blob; name: string }>();
  const get = async (path: string) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setFile(undefined);
    try {
      const f = await apiFile(path);
      // An installed iOS app handles <a download> badly, and sharing needs a fresh tap.
      if (isIos() && isStandalone() && canShareFile(f.blob, f.name)) setFile(f);
      else saveBlob(f.blob, f.name);
    } catch (e) {
      setError(
        e instanceof ApiError && e.is("NETWORK")
          ? "Hors ligne : le PDF est préparé par le serveur, reviens en ligne."
          : e instanceof Error
            ? e.message
            : "PDF impossible.",
      );
    } finally {
      setBusy(false);
    }
  };
  const view = (error || file) && (
    <div className="space-y-2">
      {error && (
        <p role="alert" className="font-medium text-danger">
          {error}
        </p>
      )}
      {file && (
        <Button
          className="w-full"
          onClick={() =>
            void shareFile(file.blob, file.name).catch(() => setError("Partage impossible."))
          }
        >
          Imprimer ou partager le PDF
        </Button>
      )}
    </div>
  );
  return { get: (path: string) => void get(path), busy, view };
}
