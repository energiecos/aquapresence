// Timestamps: ISO UTC. Calendar days: "YYYY-MM-DD" (Paris local day). Times: "HH:mm" (Paris local).
const TIMEZONE = "Europe/Paris";

const parisFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function parisParts(ms: number) {
  const p = Object.fromEntries(parisFormat.formatToParts(ms).map((x) => [x.type, x.value]));
  return { y: p.year!, mo: p.month!, d: p.day!, h: p.hour!, mi: p.minute!, s: p.second! };
}

/** Paris offset from UTC (ms) at the given instant: +1h in winter, +2h in summer. */
function parisOffsetMs(ms: number): number {
  const { y, mo, d, h, mi, s } = parisParts(ms);
  return Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) - Math.floor(ms / 1000) * 1000;
}

/** ISO UTC instant → Paris calendar day "YYYY-MM-DD". */
export function toParisDate(iso: string): string {
  const { y, mo, d } = parisParts(Date.parse(iso));
  return `${y}-${mo}-${d}`;
}

/** ISO UTC instant → Paris wall time "HH:mm". */
export function toParisTime(iso: string): string {
  const { h, mi } = parisParts(Date.parse(iso));
  return `${h}:${mi}`;
}

/** Paris wall clock (day + "HH:mm") → ISO UTC instant. Handles DST; a skipped hour moves forward. */
export function parisToUtcIso(date: string, time = "00:00"): string {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const wall = Date.UTC(y!, mo! - 1, d!, h, mi);
  const first = wall - parisOffsetMs(wall);
  return new Date(wall - parisOffsetMs(first)).toISOString();
}

/** ISO UTC instant → "JJ/MM/AAAA" (Paris). Also the CSV date format. */
export function formatDateFr(iso: string): string {
  const [y, m, d] = toParisDate(iso).split("-");
  return `${d}/${m}/${y}`;
}

/** Calendar day "2026-12-17" → "17/12/2026". Not for an instant: see formatDateFr. */
export const dayFr = (day: string) => day.split("-").reverse().join("/");

/** ISO UTC instant → "JJ/MM/AAAA HH:mm" (Paris). */
export function formatDateTimeFr(iso: string): string {
  return `${formatDateFr(iso)} ${toParisTime(iso)}`;
}

/** "JJ/MM/AAAA" → "YYYY-MM-DD", or null if malformed. */
export function parseDateFr(text: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const date = `${m[3]}-${m[2]}-${m[1]}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : null;
}

// --- Calendar-day arithmetic on "YYYY-MM-DD" (no timezone involved) ---

const toUtc = (date: string) => new Date(`${date}T00:00:00Z`);
const toDay = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(date: string, n: number): string {
  const d = toUtc(date);
  d.setUTCDate(d.getUTCDate() + n);
  return toDay(d);
}

/** ISO weekday: 1 = Monday … 7 = Sunday (same as slots.weekday). */
export function isoWeekday(date: string): number {
  return toUtc(date).getUTCDay() || 7;
}

export function isoWeek(date: string): { year: number; week: number } {
  const thursday = toUtc(addDays(date, 4 - isoWeekday(date)));
  const year = thursday.getUTCFullYear();
  const week = Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / 864e5 / 7) + 1;
  return { year, week };
}

/** "2026-W53" */
export function isoWeekKey(date: string): string {
  const { year, week } = isoWeek(date);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

export interface DateRange {
  from: string;
  to: string;
}

/** Monday → Sunday of the ISO week containing `date`. */
export function weekRange(date: string): DateRange {
  const from = addDays(date, 1 - isoWeekday(date));
  return { from, to: addDays(from, 6) };
}

export function monthKey(date: string): string {
  return date.slice(0, 7);
}

export function monthRange(date: string): DateRange {
  const [y, m] = date.split("-").map(Number);
  return { from: `${monthKey(date)}-01`, to: toDay(new Date(Date.UTC(y!, m!, 0))) };
}

/** Sports season: 1 Sept → 31 Aug. Label "2026-2027". */
export function seasonOf(date: string): DateRange & { label: string } {
  const [y, m] = date.split("-").map(Number);
  const start = m! >= 9 ? y! : y! - 1;
  return { label: `${start}-${start + 1}`, from: `${start}-09-01`, to: `${start + 1}-08-31` };
}

export function calendarYearRange(year: number): DateRange {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}
