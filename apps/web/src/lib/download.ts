// Saving a generated file on a phone. Primary path: blob + <a download>. iOS PWAs (standalone) handle that badly,
// so there the user gets an explicit "Partager" button (navigator.share with the file needs a fresh tap).
const toFile = (blob: Blob, name: string) => new File([blob], name, { type: blob.type });

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // iOS reads the blob lazily: not right away
}

export const canShareFile = (blob: Blob, name: string) =>
  typeof navigator.canShare === "function" && navigator.canShare({ files: [toFile(blob, name)] });

/** Resolves false if the user closed the share sheet. */
export async function shareFile(blob: Blob, name: string): Promise<boolean> {
  try {
    await navigator.share({ files: [toFile(blob, name)], title: name });
    return true;
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return false;
    throw e;
  }
}
