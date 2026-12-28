import { dayFr } from "@aquapresence/shared";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { SheetData } from "@aquapresence/shared";

const navy = rgb(0.045, 0.15, 0.25),
  green = rgb(0.03, 0.4, 0.43),
  muted = rgb(0.24, 0.32, 0.4);
const states = {
  draft: "Brouillon",
  submitted: "À vérifier",
  approved: "Validé",
  locked: "Verrouillé",
  paid: "Règlement enregistré",
};

/** Empty document, its two fonts, and `clean`: a character the fonts lack loses its accent, or becomes « ? ». */
export async function newPdf(title: string) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setAuthor("AquaPresence");
  const body = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const allowed = new Set(body.getCharacterSet());
  const clean = (s: string) =>
    Array.from(
      s.normalize("NFC").replace(/\s/g, " "),
      (c) => [c, c.normalize("NFD").charAt(0)].find((x) => allowed.has(x.codePointAt(0)!)) ?? "?",
    ).join("");
  return { doc, body, bold, clean };
}

export async function makeReport(
  title: string,
  heading: string,
  lines: { text: string; strong?: boolean }[],
) {
  const { doc, body, bold, clean } = await newPdf(title);
  const pageOf = () => {
    const page = doc.addPage([595, 842]);
    page.drawRectangle({ x: 0, y: 760, width: 595, height: 82, color: navy });
    page.drawText("AquaPresence", {
      x: 44,
      y: 814,
      size: 11,
      font: bold,
      color: rgb(0.34, 0.86, 0.81),
    });
    page.drawText(clean(title), { x: 44, y: 782, size: 19, font: bold, color: rgb(1, 1, 1) });
    page.drawLine({ start: { x: 44, y: 48 }, end: { x: 551, y: 48 }, thickness: 1, color: green });
    page.drawText("Document interne au club", { x: 44, y: 30, size: 9, font: body, color: muted });
    return page;
  };
  let page = pageOf(),
    y = 728;
  for (const line of [{ text: heading, strong: true }, ...lines]) {
    const font = line.strong ? bold : body,
      size = line.strong ? 12 : 10;
    let text = clean(line.text);
    if (line.strong) y -= 6;
    while (text) {
      if (y < (line.strong ? 92 : 68)) {
        page = pageOf();
        y = 728;
      }
      let n = Math.min(112, text.length);
      while (n > 1 && font.widthOfTextAtSize(text.slice(0, n), size) > 505) n--;
      if (n < text.length && text.lastIndexOf(" ", n) > n / 2) n = text.lastIndexOf(" ", n);
      page.drawText(text.slice(0, n), { x: 44, y, font, size, color: line.strong ? green : navy });
      y -= line.strong ? 20 : 15;
      text = text.slice(n).trimStart();
    }
    y -= 3;
  }
  const list = doc.getPages();
  list.forEach((p, i) =>
    p.drawText(i + 1 + " / " + list.length, { x: 495, y: 30, font: body, size: 9, color: muted }),
  );
  return Buffer.from(await doc.save());
}

export function sheetPdf(s: SheetData) {
  const lines = [
    { text: "État du relevé · " + states[s.state], strong: true },
    {
      text:
        "Temps retenu · " +
        Math.floor(s.minutes / 60) +
        " h " +
        String(s.minutes % 60).padStart(2, "0") +
        "     Montant calculé · " +
        (s.cents / 100).toFixed(2).replace(".", ",") +
        " €",
    },
    {
      text: s.missingMinutes
        ? "Montant partiel · " + s.missingMinutes + " minutes sans tarif."
        : "Les minutes communes à plusieurs groupes sont comptées une seule fois.",
    },
    { text: "Préparation comptable interne. Ce document ne déclenche aucun virement." },
  ];
  if (s.approvedAt) lines.push({ text: "Validation du " + dayFr(s.approvedAt.slice(0, 10)) });
  if (s.lockedAt) lines.push({ text: "Verrouillage du " + dayFr(s.lockedAt.slice(0, 10)) });
  if (s.paidOn)
    lines.push({
      text: "Règlement déclaré le " + dayFr(s.paidOn) + " · " + s.reference,
    });
  if (s.review) lines.push({ text: "Retour du bureau · " + s.review });
  lines.push({ text: "Détail des interventions", strong: true });
  for (const r of s.entries) {
    lines.push({
      text:
        dayFr(r.date) +
        "    " +
        r.start +
        " – " +
        r.end +
        "    " +
        (r.skip ? "Écarté · " : "") +
        (r.sessionId ? "" : "Hors séance · ") +
        r.label,
    });
    if (r.reason)
      lines.push({
        text:
          (r.originalStart ? "Prévu " + r.originalStart + " – " + r.originalEnd + " · " : "") +
          r.reason,
      });
  }
  return makeReport("Relevé mensuel · " + s.month, s.coach, lines);
}
