import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chapterText, parseGuide, pieces } from "./guide";

const src = new URL("../../", import.meta.url);
const files = globSync("features/help/guides/*.md", { cwd: src });
const read = (path: string) => readFileSync(new URL(path.replaceAll("\\", "/"), src), "utf8");

describe("help guides", () => {
  it("reads headings, paragraphs and both kinds of list", () => {
    const guide = parseGuide("# T\n\n## C\n\n### S\n\nUn **mot**.\n\n1. a\n2. b\n\n- `c;d`\n");
    expect(guide).toEqual({
      title: "T",
      chapters: [
        {
          title: "C",
          blocks: [
            { type: "heading", text: "S" },
            { type: "text", text: "Un **mot**." },
            { type: "list", ordered: true, items: ["a", "b"] },
            { type: "list", ordered: false, items: ["`c;d`"] },
          ],
        },
      ],
    });
    expect(pieces("Un **mot** `x`.")).toEqual(["Un ", "mot", " x."]);
    expect(chapterText(guide.chapters[0]!)).toBe("C S Un mot. a b `c;d`");
  });

  it("covers every type of account plus the common part", () => expect(files).toHaveLength(7));

  // "**Profil → Aide**" sends the reader through the menus: each step must exist in the interface.
  const app = globSync("**/*.{ts,tsx}", { cwd: src })
    .map(read)
    .join(" ")
    .replace(/\s+/g, " ")
    .replaceAll("'", "’")
    .toLowerCase();
  it.each(files)("%s is well formed and names existing menus", (file) => {
    const { title, chapters } = parseGuide(read(file));
    expect(title).not.toBe("");
    expect(chapters.length).toBeGreaterThan(3);
    for (const c of chapters) {
      expect(c.blocks.length, c.title).toBeGreaterThan(0);
      for (const b of c.blocks)
        for (const text of b.type === "list" ? b.items : [b.text]) {
          const parts = pieces(text);
          expect(parts.length % 2, text).toBe(1);
          for (const path of parts.filter((p, i) => i % 2 && p.includes("→")))
            for (const step of path.split("→")) expect(app).toContain(step.trim().toLowerCase());
        }
    }
  });
});
