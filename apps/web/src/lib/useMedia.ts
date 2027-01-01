import { useSyncExternalStore } from "react";

/** The width from which the menu stays on the left and a list keeps its detail beside it. */
export const WIDE = "(width >= 64rem)";

export function useMedia(query: string) {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    () => window.matchMedia(query).matches,
  );
}
