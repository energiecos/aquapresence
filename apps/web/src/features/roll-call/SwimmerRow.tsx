import type { Attendance, AttendanceStatus, Swimmer } from "@aquapresence/shared";
import { useRef } from "react";
import { Icon } from "../../components/ui/Icon";
import { Badge } from "../../components/ui/Badge";
import { cn } from "../../lib/cn";

export const STATUS_LABEL: Record<AttendanceStatus, string> = {
  present: "Présent",
  absent: "Absent",
  excuse: "Excusé",
  retard: "Retard",
};
const TONE = { present: "ok", absent: "danger", excuse: "warn", retard: "warn" } as const;

const LONG_PRESS_MS = 500;

/** Tap = onTap, hold 500 ms = onLong (and the tap that follows the release is swallowed). */
function useLongPress(onTap: () => void, onLong: () => void) {
  const timer = useRef<number>(undefined);
  const fired = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  return {
    onPointerDown: () => {
      fired.current = false;
      timer.current = window.setTimeout(() => {
        fired.current = true;
        onLong();
      }, LONG_PRESS_MS);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop, // the browser took the gesture over (scroll)
    onClick: () => (fired.current ? (fired.current = false) : onTap()),
    onContextMenu: (e: { preventDefault(): void }) => e.preventDefault(), // Android long-press menu
  };
}

type Props = {
  swimmer: Swimmer;
  mark?: Attendance;
  absences?: number; // in a row before this session, when the club's threshold is reached
  readOnly: boolean;
  onToggle(): void;
  onDetails(): void;
};

export function SwimmerRow({ swimmer, mark, absences, readOnly, onToggle, onDetails }: Props) {
  const press = useLongPress(onToggle, onDetails);
  const name = `${swimmer.lastName} ${swimmer.firstName}`;
  const alert = absences ? `${absences} absences de suite` : "";
  const state = mark ? STATUS_LABEL[mark.status] : "Pas encore appelé";
  const body = (
    <>
      <span className="min-w-0 text-left">
        <span className="block truncate font-semibold">{name}</span>
        {alert && <span className="block text-sm font-medium text-warn">{alert}</span>}
        {mark?.comment && <span className="block truncate text-sm text-muted">{mark.comment}</span>}
      </span>
      {mark ? (
        <Badge tone={TONE[mark.status]}>{STATUS_LABEL[mark.status]}</Badge>
      ) : (
        <Badge>À pointer</Badge>
      )}
    </>
  );
  const box =
    "flex min-h-14 min-w-0 flex-1 items-center justify-between gap-3 py-1 pr-1 pl-4 focus-visible:-outline-offset-4";
  return (
    <li className={cn("flex min-w-0", mark?.status === "present" && "bg-ok/7")}>
      {readOnly ? (
        <>
          <div
            className={cn(box, "pr-4")}
            aria-label={`${name} : ${state}${alert && `. ${alert}`}`}
          >
            {body}
          </div>
          {swimmer.emergency && (
            <button
              type="button"
              aria-label={`Contact d’urgence de ${name}`}
              onClick={onDetails}
              className="grid min-h-14 min-w-13 place-items-center text-danger"
            >
              <Icon name="phone" />
            </button>
          )}
        </>
      ) : (
        <>
          <button
            type="button"
            aria-label={`${name} : ${state}. Touche pour changer.${alert && ` ${alert}.`}`}
            className={cn(box, "select-none [-webkit-touch-callout:none] active:opacity-80")}
            {...press}
          >
            {body}
          </button>
          <button
            type="button"
            aria-label={`Excusé, retard, commentaire ou contact d’urgence pour ${name}`}
            onClick={onDetails}
            className="grid min-h-14 min-w-13 place-items-center text-muted focus-visible:-outline-offset-4"
          >
            <Icon name="more" />
          </button>
        </>
      )}
    </li>
  );
}
