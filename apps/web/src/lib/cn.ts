type ClassValue = string | false | null | undefined;

// shortcut: simple join, no Tailwind conflict merging; switch to clsx + tailwind-merge if needed
export function cn(...classes: ClassValue[]): string {
  return classes.filter(Boolean).join(" ");
}
