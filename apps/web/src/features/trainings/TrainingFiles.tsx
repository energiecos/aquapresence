import { fileType, type TrainingFile } from "@aquapresence/shared";
import { useQuery } from "@tanstack/react-query";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/Button";
import { Icon } from "../../components/ui/Icon";
import { Sheet } from "../../components/ui/Sheet";
import { db } from "../../db/dexie";
import { openTrainingFile } from "../../db/files";
import { canShareFile, saveBlob, shareFile } from "../../lib/download";
import { isIos, isStandalone } from "../../lib/install";
import { Async, ErrorNote } from "../admin/ui";

export const megabytes = (bytes: number) =>
  `${(bytes / (1024 * 1024)).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo`;

/** The documents of a training, each opening the viewer. */
export function TrainingFiles({ files }: { files: TrainingFile[] }) {
  const [open, setOpen] = useState<TrainingFile>();
  const kept = useLiveQuery(() => db.files.toCollection().primaryKeys(), []);
  if (!files.length) return null;
  return (
    <>
      <ul aria-label="Documents" className="space-y-1">
        {files.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              className="flex min-h-11 w-full items-center gap-2 text-left font-semibold text-brand"
              onClick={() => setOpen(f)}
            >
              <Icon name="log" />
              <span className="wrap-anywhere">{f.name}</span>
              <span className="ml-auto shrink-0 text-sm font-normal text-muted">
                {megabytes(f.size)}
                {kept?.includes(f.id) && " · hors ligne"}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {open && <Viewer file={open} onClose={() => setOpen(undefined)} />}
    </>
  );
}

/** The same documents while editing. */
export function FileRows({
  files,
  disabled,
  onDrop,
}: {
  files: TrainingFile[];
  disabled?: boolean;
  onDrop(file: TrainingFile): void;
}) {
  return files.map((f) => (
    <div key={f.id} className="flex items-center justify-between gap-2">
      <span className="wrap-anywhere">
        {f.name} <span className="text-sm text-muted">{megabytes(f.size)}</span>
      </span>
      <Button
        variant="ghost"
        className="shrink-0 text-danger"
        aria-label={`Retirer ${f.name}`}
        disabled={disabled}
        onClick={() => onDrop(f)}
      >
        Retirer
      </Button>
    </div>
  ));
}

function Viewer({ file, onClose }: { file: TrainingFile; onClose(): void }) {
  const [error, setError] = useState<Error | null>(null);
  const q = useQuery({
    queryKey: ["training-file", file.id],
    queryFn: ({ signal }) => openTrainingFile(file, signal),
    staleTime: Infinity, // a document never changes, it is replaced by another
    networkMode: "always",
    retry: false,
  });
  return (
    <Sheet open wide onClose={onClose} title={file.name}>
      <Async q={q}>
        {({ blob, name }) => {
          // An installed iOS app handles <a download> badly: its share sheet opens and saves files.
          const share = isIos() && isStandalone() && canShareFile(blob, name);
          return (
            <div className="space-y-4">
              <Preview blob={blob} name={name} />
              <ErrorNote error={error} />
              <Button
                className="w-full"
                onClick={() => {
                  if (!share) return saveBlob(blob, name);
                  shareFile(blob, name).catch(() => setError(new Error("Partage impossible.")));
                }}
              >
                {share ? "Ouvrir ou partager" : "Télécharger"}
              </Button>
            </div>
          );
        }}
      </Async>
    </Sheet>
  );
}

/** Pictures everywhere, PDF where the browser has its own viewer: phones hand it to another app. */
function Preview({ blob, name }: { blob: Blob; name: string }) {
  const ref = useRef<HTMLImageElement & HTMLIFrameElement>(null);
  const image = fileType(name)?.startsWith("image/");
  const pdf = fileType(name) === "application/pdf" && navigator.pdfViewerEnabled && !isIos();
  useEffect(() => {
    if (!ref.current) return;
    const url = URL.createObjectURL(blob);
    ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  if (image)
    return <img ref={ref} alt={name} className="mx-auto max-h-[calc(90dvh-13rem)] rounded-xl" />;
  if (pdf)
    return <iframe ref={ref} title={name} className="h-[calc(90dvh-13rem)] w-full rounded-xl" />;
  return <p>Ce document s’ouvre dans une autre application de ton appareil.</p>;
}
