import { useClub } from "../../features/club/ClubProvider";
const paths = {
  messages: "M4 4h16v12H9l-5 4V4ZM8 8h8M8 12h5",
  backup: "M4 6c0-4 16-4 16 0s-16 4-16 0v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0",
  club: "M3 19V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm0-2 5-5 4 4 5-6 4 5M8 7a1 1 0 1 0 0 2 1 1 0 1 0 0-2",
  calendar:
    "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18M8 15h3v2H8z",
  groups:
    "M3 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM17 5a3 3 0 0 1 0 6m1 4q3 1 3 5",
  history: "M4 13a8.5 8.5 0 1 0 2-6M3 3v5h5m4 0v5l3 2",
  download: "M12 3v12M7 10l5 5 5-5M4 16v4h16v-4",
  upload: "M12 15V3M7 8l5-5 5 5M4 16v4h16v-4",
  account: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 7 0 0 1 16 0",
  admin: "M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3ZM9 12l2 2 4-4",
  dashboard: "M3 4h7v7H3zM14 4h7v4h-7zM3 15h7v5H3zM14 12h7v8h-7z",
  schedule: "M4 4h16v16H4zM4 9h16M9 9v11m6-11v11M4 14h16",
  settings: "M4 6h7m4 0h5M4 12h2m4 0h10M4 18h10m4 0h2M11 4v4m4-4v4M6 10v4m4-4v4m4 2v4m4-4v4",
  season: "M5 21V4m0 1c5-5 9 4 15-1v10c-6 5-10-4-15 1",
  lanes: "M3 7c3-3 6 3 9 0s6 3 9 0M3 12c3-3 6 3 9 0s6 3 9 0M3 17c3-3 6 3 9 0s6 3 9 0",
  log: "M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h4",
  plus: "M5 12h14M12 5v14",
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
  moon: "M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z",
  system: "M3 4h18v13H3zM9 21h6m-3-4v4",
  arrow: "M9 6l6 6-6 6",
  back: "M15 6l-6 6 6 6",
  menu: "M4 7h16M4 12h16M4 17h16",
  undo: "M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3",
  print: "M7 9V3h10v6M7 18H4v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7h-3M7 14h10v7H7z",
  bell: "M6 17V11a6 6 0 0 1 12 0v6l2 2H4l2-2ZM10 21h4",
  close: "M6 6l12 12M6 18 18 6",
  eye: "M2 12q10-15 20 0-10 15-20 0Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  eyeClosed: "M3 3l18 18M6 6Q4 8 2 12q6 9 13 6M10 5q6-2 12 7l-3 4",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
  check: "M4 12l5 5L20 6",
  lock: "M6 10h12v10H6zM8 10V7a4 4 0 0 1 8 0v3M12 14v2",
  more: "M6 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0Zm7 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0Zm7 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5",
  phone:
    "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.5 9.5a2.5 2.5 0 1 1 3.8 2.1c-.8.5-1.3 1-1.3 1.9M12 16.8v.1",
  edit: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
};
export type IconName = keyof typeof paths;
export function Icon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function Wordmark() {
  const { club } = useClub();
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-2.5 text-xl font-bold tracking-tight">
      {club.logo ? (
        <img
          alt=""
          className="size-9 shrink-0 rounded-xl bg-white object-contain"
          src={club.logo.small}
        />
      ) : (
        <svg
          className="size-9 shrink-0 rounded-xl bg-brand text-on-brand"
          viewBox="0 0 36 36"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M7 16Q12 10 18 15T29 14M7 23Q12 17 18 22T29 21" />
        </svg>
      )}
      <span className="min-w-0 truncate" title={club.name}>
        {club.name}
      </span>
    </span>
  );
}
