/** For searching: no accents, lower case. */
export const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** For telling whether two names are the same: also ignores surrounding and repeated spaces. */
export const folded = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").trim().replace(/\s+/gu, " ").toLocaleLowerCase("fr");
