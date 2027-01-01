import { MAX_IMPORT_ROWS } from "@aquapresence/shared";
import { describe, expect, it } from "vitest";
import { CSV_TEMPLATE, MAX_CSV_BYTES, parseSwimmerCsv, readSwimmerCsv } from "./swimmerCsv";

describe("member CSV import", () => {
  it("accepts a name-only list, a BOM, Excel line endings, quoted separators, spaces and escaped quotes", () => {
    const { rows } = parseSwimmerCsv(
      '\uFEFF"Nom";"Prénom"\r\n\r\n"Durand; dit ""Jo"""; Anaïs \r\nJean;Jean-Paul\r\n',
    );
    expect(rows).toEqual([
      { line: 3, lastName: 'Durand; dit "Jo"', firstName: "Anaïs", birth: "", group: "" },
      { line: 4, lastName: "Jean", firstName: "Jean-Paul", birth: "", group: "" },
    ]);
  });

  it("recognises optional fields in any order and removes unknown columns locally", () => {
    const parsed = parseSwimmerCsv(
      'Groupe,PRENOM,Notes,Date de naissance,NOM\n"Jeunes, 2",Léo,secret,01/10/2014,Anne',
    );
    expect(parsed.rows[0]).toEqual({
      line: 2,
      group: "Jeunes, 2",
      firstName: "Léo",
      birth: "01/10/2014",
      lastName: "Anne",
    });
    expect(parsed.ignored).toEqual(["Notes"]);
    expect(JSON.stringify(parsed)).not.toContain("secret");
    expect(parseSwimmerCsv("nom\tprénom\tgroupe\nLo\tTom\t").rows[0].group).toBe("");
  });

  it("reads the emergency contact, and leaves a swimmer's own number on the computer", () => {
    const parsed = parseSwimmerCsv(
      "Nom;Prénom;Contact d’urgence;Téléphone du contact;Téléphone\nA;B;Anne, mère;0600000001;0700000000",
    );
    expect(parsed.rows[0]).toMatchObject({ contact: "Anne, mère", phone: "0600000001" });
    expect(parsed.ignored).toEqual(["Téléphone"]);
    expect(JSON.stringify(parsed)).not.toContain("0700000000");
    expect(parseSwimmerCsv(CSV_TEMPLATE + "A;B;;;Anne;0600000001").ignored).toEqual([]);
  });

  it("can read a Windows CSV with French accents", async () => {
    const file = new File(["Nom;Prenom\r\nGarnier;L", new Uint8Array([0xe9]), "a"], "nageurs.csv");
    expect((await readSwimmerCsv(file)).rows[0].firstName).toBe("Léa");
  });

  it("returns actionable errors for damaged files and oversized imports", async () => {
    expect(() => parseSwimmerCsv("")).toThrow("vide");
    expect(() => parseSwimmerCsv("Nom;Groupe\nx;g")).toThrow("Nom et Prénom");
    expect(() => parseSwimmerCsv("Nom;Prenom;Prénom\nA;B;C")).toThrow("plusieurs fois");
    expect(() => parseSwimmerCsv("Nom;Prenom\n")).toThrow("Aucun membre");
    expect(() => parseSwimmerCsv("Nom;Prenom\nX;Y;Z")).toThrow("Ligne 2");
    expect(() => parseSwimmerCsv('Nom;Prenom\nX;"Z')).toThrow("guillemets");
    expect(() => parseSwimmerCsv("Nom;Prenom\nX;\0Z")).toThrow("illisible");
    expect(() => parseSwimmerCsv("Nom;Prenom\n" + "X;Y\n".repeat(MAX_IMPORT_ROWS + 1))).toThrow(
      "Limite",
    );
    await expect(
      readSwimmerCsv(new File([new Uint8Array(MAX_CSV_BYTES + 1)], "trop.csv")),
    ).rejects.toThrow("256 Kio");
  });
});
