// The guides are written in a small part of Markdown. Shared with scripts/render-docs.ts (PDF).
export type Block =
  | { type: "heading"; text: string }
  | { type: "text"; text: string }
  | { type: "list"; ordered: boolean; items: string[] };
export type Chapter = { title: string; blocks: Block[] };

export function parseGuide(source: string) {
  const [head = "", ...chapters] = source
    .replaceAll("\r", "")
    .replace(/ (?=[:;?!»])|(?<=«) /g, "\u00a0") // French punctuation never starts a line
    .trim()
    .split(/^## /m);
  return {
    title: head.replace(/^# /, "").trim(),
    chapters: chapters.map((chunk): Chapter => {
      const [title = "", ...rest] = chunk.split("\n");
      const blocks = rest
        .join("\n")
        .split(/\n{2,}/)
        .map((b) => b.trim())
        .filter(Boolean)
        .map((b): Block => {
          if (b.startsWith("### ")) return { type: "heading", text: b.slice(4) };
          const lines = b.split("\n");
          const mark = /^(-|\d+\.) /;
          return lines.every((l) => mark.test(l))
            ? {
                type: "list",
                ordered: !b.startsWith("-"),
                items: lines.map((l) => l.replace(mark, "")),
              }
            : { type: "text", text: lines.join(" ") };
        });
      return { title, blocks };
    }),
  };
}

/** "Open **Profil**." → pieces, one in two is bold. Backticks only mark file contents. */
export const pieces = (text: string) => text.replaceAll("`", "").split("**");

export const chapterText = (c: Chapter) =>
  [c.title, ...c.blocks.flatMap((b) => (b.type === "list" ? b.items : b.text))]
    .join(" ")
    .replaceAll("**", "");
