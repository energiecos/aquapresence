import { clubSchema, defaultClub, type Club } from "@aquapresence/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api } from "../../lib/api";

const KEY = "aq_club";
function cachedClub() {
  try {
    return clubSchema.parse(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return defaultClub;
  }
}
const ClubContext = createContext<{ club: Club; publish(value: Club): void }>({
  club: defaultClub,
  publish() {},
});
export function useClub() {
  return useContext(ClubContext);
}

export function ClubProvider({ children }: { children: ReactNode }) {
  const [club, setClub] = useState(cachedClub);
  const request = useRef<AbortController | null>(null);
  const publish = useCallback((value: Club) => {
    request.current?.abort();
    setClub(value);
    try {
      localStorage.setItem(KEY, JSON.stringify(value));
    } catch {
      /* Optional offline copy. */
    }
  }, []);
  useEffect(() => {
    document.title = club.name;
    document
      .querySelector('meta[name="apple-mobile-web-app-title"]')
      ?.setAttribute("content", club.name);
    for (const [rel, size] of [
      ["icon", 48],
      ["apple-touch-icon", 180],
    ] as const) {
      const link = document.querySelector<HTMLLinkElement>('link[rel="' + rel + '"]');
      if (link) link.href = "/club/icon-" + size + ".png?v=" + encodeURIComponent(club.revision);
    }
    const refresh = async () => {
      if (document.visibilityState === "hidden") return;
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      try {
        const data = await api<Club | undefined>(
          "/club/identity?revision=" + encodeURIComponent(club.revision),
          { signal: controller.signal },
        );
        if (data && !controller.signal.aborted) publish(clubSchema.parse(data));
      } catch {
        /* Keep the last known identity without blocking offline access. */
      }
    };
    void refresh();
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    const timer = setInterval(refresh, 300000);
    return () => {
      clearInterval(timer);
      request.current?.abort();
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [club, publish]);
  return <ClubContext.Provider value={{ club, publish }}>{children}</ClubContext.Provider>;
}
