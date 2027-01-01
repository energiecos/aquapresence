import { MAX_IMPORT_ROWS, type ImportRow } from "@aquapresence/shared";

export const MAX_CSV_BYTES = 256 * 1024;
export const CSV_TEMPLATE =
  "\uFEFFNom;Prénom;Date de naissance;Groupe;Contact d’urgence;Téléphone du contact\r\n";
const SEPARATORS = [";", ",", "\t"];

// One member per physical line. A broken quote must not swallow the rest of the file.
function splitLine(text: string, separator: string, line: number) {
  const values: string[] = [];
  let value = "";
  let quoted = false;
  let closed = false;
  const malformed = () =>
    new Error(`Ligne ${line} — vérifie les guillemets. Une seule ligne par membre.`);
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') value += char;
      else if (text[i + 1] === '"') {
        value += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === separator) {
      values.push(value.trim());
      value = "";
      closed = false;
    } else if (char === '"' && !closed && !value.trim()) {
      quoted = true;
    } else if (char === '"' || (closed && char.trim())) {
      throw malformed();
    } else value += char;
  }
  if (quoted) throw malformed();
  values.push(value.trim());
  return values;
}

function column(text: string): Exclude<keyof ImportRow, "line"> | undefined {
  const key = text
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  if (["nom", "nomdefamille", "lastname", "surname"].includes(key)) return "lastName";
  if (["prenom", "prenoms", "firstname"].includes(key)) return "firstName";
  if (
    [
      "datenaissance",
      "datedenaissance",
      "naissance",
      "annee",
      "anneedenaissance",
      "birthdate",
      "birthyear",
    ].includes(key)
  )
    return "birth";
  if (["groupe", "nomdugroupe", "group"].includes(key)) return "group";
  // Always said in full: a plain « Téléphone » is often the swimmer's own number.
  if (["contactdurgence", "contacturgence", "personneaprevenir"].includes(key)) return "contact";
  if (
    [
      "telephoneducontact",
      "telephonecontact",
      "telephonedurgence",
      "telephoneurgence",
      "telephonedelapersonneaprevenir",
    ].includes(key)
  )
    return "phone";
}

export function parseSwimmerCsv(text: string) {
  if (text.includes("\0"))
    throw new Error("Fichier illisible. Exporte la liste au format CSV UTF-8.");
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  const start = lines.findIndex((line) => line.trim());
  if (start < 0) throw new Error("Ce fichier est vide.");
  const header = lines[start];
  const separator = SEPARATORS.find((sep) => {
    try {
      const fields = splitLine(header, sep, start + 1).map(column);
      return fields.includes("lastName") && fields.includes("firstName");
    } catch {
      return false;
    }
  });
  if (!separator) throw new Error("La première ligne doit contenir les colonnes Nom et Prénom.");
  const titles = splitLine(header, separator, start + 1);
  if (titles.length > 256)
    throw new Error("Plus de 256 colonnes. Garde uniquement les colonnes utiles.");
  const columns = titles.map(column);
  const ignored: string[] = [];
  columns.forEach((field, i) => {
    if (!field) {
      if (titles[i]) ignored.push(titles[i]);
    } else if (columns.indexOf(field) !== i) {
      throw new Error(`La colonne « ${titles[i]} » figure plusieurs fois.`);
    }
  });

  // Drop unrelated columns locally so that they are never sent to the server.
  const rows: ImportRow[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const values = splitLine(lines[i], separator, i + 1);
    if (!values.some(Boolean)) continue;
    if (values.length > columns.length && values.slice(columns.length).some(Boolean)) {
      throw new Error(
        `Ligne ${i + 1} — trop de colonnes. Vérifie le séparateur et les guillemets.`,
      );
    }
    const row: ImportRow = { line: i + 1, firstName: "", lastName: "", birth: "", group: "" };
    columns.forEach((field, index) => {
      if (!field) return;
      const value = values[index] ?? "";
      row[field] = value;
      if (value.length > 256)
        throw new Error(`Ligne ${i + 1} — la cellule « ${titles[index]} » dépasse 256 caractères.`);
    });
    rows.push(row);
    if (rows.length > MAX_IMPORT_ROWS)
      throw new Error(
        `Limite de ${MAX_IMPORT_ROWS} membres. Divise la liste en plusieurs fichiers.`,
      );
  }
  if (!rows.length) throw new Error("Aucun membre après les en-têtes.");
  return { rows, ignored };
}

export async function readSwimmerCsv(file: File) {
  if (file.size > MAX_CSV_BYTES)
    throw new Error("Le fichier dépasse 256 Kio. Divise la liste en plusieurs fichiers.");
  const bytes = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Excel's legacy CSV export on Windows in France.
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  return parseSwimmerCsv(text);
}
