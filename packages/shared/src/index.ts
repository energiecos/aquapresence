import "./browser.js";
export * from "./constants.js";
export * from "./dates.js";
export * from "./text.js";
export * from "./assignment.js";
export * from "./schemas.js";
export * from "./swimmers.js";
export * from "./uuid.js";
export * from "./club.js";

export * from "./payroll.js";

export * from "./communications.js";

export * from "./backupPolicy.js";

export * from "./planner.js";

export * from "./permissions.js";

export * from "./rollCall.js";

export type EnrollmentReport = {
  people: number;
  archived: number;
  anonymized: number;
  marks: number;
  enrollments: number;
  unknownPeriods: number;
  unknownSeasons: number;
  candidates: {
    id: string;
    name: string;
    year: number | null;
    group: string;
    archived: boolean;
  }[][];
  evidence: {
    name: string;
    group: string;
    season: string;
    marks: number;
    first: string;
    last: string;
    current: boolean;
  }[];
};

export * from "./enrollments.js";

export type TrashEntry = {
  id: string;
  kind: "group" | "swimmer";
  label: string;
  author: string;
  createdAt: string;
  purgeAfter: string;
  summary: string;
};
export type TrashList = { automatic?: boolean; days: number; items: TrashEntry[]; now: string };

export * from "./admissions.js";

export * from "./intake.js";

export * from "./venues.js";
export * from "./lanes.js";
export * from "./holidays.js";
export * from "./trainings.js";
export * from "./trials.js";
export * from "./memberFiles.js";

export * from "./supervision.js";

export * from "./camps.js";

export * from "./timesheets.js";

export * from "./watch.js";

export * from "./seasonReports.js";
