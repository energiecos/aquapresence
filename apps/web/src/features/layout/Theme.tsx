import { useSyncExternalStore } from "react";
import { Icon } from "../../components/ui/Icon";

const choices = { system: "Système", light: "Clair", dark: "Sombre" } as const;
type Theme = keyof typeof choices;
const key = "aq.theme";
const media = window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();
function read(): Theme {
  try {
    const value = localStorage.getItem(key);
    if (value === "dark" || value === "light") return value;
  } catch {
    /* Private browsing may disable storage. */
  }
  return "system";
}
let selected = read();
let dark = false;
function apply() {
  dark = selected === "dark" || (selected === "system" && media.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", dark ? "#101c29" : "#ffffff");
  listeners.forEach((l) => l());
}
function change(value: Theme) {
  selected = value;
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Keep selection in memory. */
  }
  apply();
}
apply();
media.addEventListener("change", apply);
window.addEventListener("storage", (e) => {
  if (e.key === key || e.key === null) {
    selected = read();
    apply();
  }
});
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function ThemeToggle() {
  const isDark = useSyncExternalStore(subscribe, () => dark);
  const title = isDark ? "Activer le mode clair" : "Activer le mode sombre";
  return (
    <button
      type="button"
      className="grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-brand/10 hover:text-brand"
      aria-label={title}
      title={title}
      onClick={() => change(isDark ? "light" : "dark")}
    >
      <Icon name={isDark ? "sun" : "moon"} />
    </button>
  );
}

export function ThemeChooser() {
  const theme = useSyncExternalStore(subscribe, () => selected);
  return (
    <fieldset>
      <legend className="mb-3 font-semibold">Apparence</legend>
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-bg p-1">
        {(Object.keys(choices) as Theme[]).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={t === theme}
            onClick={() => change(t)}
            className="flex min-h-12 flex-wrap items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold text-muted aria-pressed:bg-surface aria-pressed:text-brand aria-pressed:shadow-sm"
          >
            <Icon
              name={t === "light" ? "sun" : t === "dark" ? "moon" : "system"}
              className="size-4"
            />
            {choices[t]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
