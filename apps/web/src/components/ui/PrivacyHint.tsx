import { plain } from "@aquapresence/shared";

// Local reminder only. Never log or forward the detected words.
export function PrivacyHint({ value }: { value: string }) {
  const words = plain(value);
  if (
    !/\b(asthm\w*|allerg\w*|malad\w*|medecin\w*|traitement\w*|bless\w*|hospital\w*|diabet\w*|medicament\w*|diagnostic\w*|ordonnance\w*)\b/.test(
      words,
    )
  )
    return null;
  return (
    <p role="status" className="my-2 text-sm font-semibold text-danger">
      Ce texte peut contenir des informations de santé. Garde uniquement les renseignements
      nécessaires à la séance, par exemple « absence excusée ».
    </p>
  );
}
