import { useEffect } from "react";

let forms = 0; // forms on screen with typing that is not saved yet

/** Asks before typing is lost. For the menu (see Layout), and for a choice that replaces the form in the same page. */
export const mayLeave = () =>
  !forms || window.confirm("Quitter sans enregistrer ? Tes modifications seront perdues.");

/** While `dirty`, nothing closes the form without a question: neither the application nor the browser. */
export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: Event) => e.preventDefault(); // a reload or a closed tab: the browser asks
    forms++;
    window.addEventListener("beforeunload", warn);
    return () => {
      forms--;
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty]);
}
