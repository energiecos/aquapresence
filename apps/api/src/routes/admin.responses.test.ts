// The admin screens parse every response with a shared schema: a drift between API and schema fails here, not in the browser.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addDays,
  adminGroupsResponseSchema,
  archivesResponseSchema,
  auditResponseSchema,
  closeSeasonResponseSchema,
  createUserResponseSchema,
  overviewSchema,
  planningResponseSchema,
  resetPasswordResponseSchema,
  seasonsResponseSchema,
  slotsResponseSchema,
  updateUserResponseSchema,
  usersResponseSchema,
} from "@aquapresence/shared";
import { describe, expect, it } from "vitest";
import { adminWorld, get, patch, post } from "../test-utils.js";

describe("admin responses match the shared schemas", () => {
  it("parses every admin read and the user / season mutations", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aquapresence-resp-"));
    process.env.DATA_DIR = dir;
    try {
      const w = await adminWorld();
      const c = w.adminCookie;
      const json = (res: { statusCode: number; body: string }) => {
        expect(res.statusCode, res.body).toBeLessThan(300);
        return JSON.parse(res.body);
      };
      // a locked future session of coach2 → shows up in `lockedSessions` after deactivation
      const locked = w.addSession(2, { coachId: w.coach2.id, coachLocked: true });
      w.addSession(3);

      expect(
        usersResponseSchema.parse(json(await get(w.app, "/api/admin/users", c))).users,
      ).toHaveLength(3);
      const created = createUserResponseSchema.parse(
        json(
          await post(
            w.app,
            "/api/admin/users",
            { username: "newbie", displayName: "N", role: "coach" },
            c,
          ),
        ),
      );
      resetPasswordResponseSchema.parse(
        json(await post(w.app, `/api/admin/users/${created.user.id}/reset-password`, {}, c)),
      );
      const deactivated = updateUserResponseSchema.parse(
        json(await patch(w.app, `/api/admin/users/${w.coach2.id}`, { active: false }, c)),
      );
      expect(deactivated.lockedSessions.map((s) => s.id)).toEqual([locked]);

      expect(
        adminGroupsResponseSchema.parse(json(await get(w.app, "/api/admin/groups", c))).groups,
      ).toHaveLength(1);
      slotsResponseSchema.parse(json(await get(w.app, `/api/admin/groups/${w.groupId}/slots`, c)));
      const range = `from=${w.today}&to=${addDays(w.today, 6)}`;
      expect(
        planningResponseSchema.parse(json(await get(w.app, `/api/admin/planning?${range}`, c)))
          .sessions.length,
      ).toBeGreaterThan(0);
      const ov = overviewSchema.parse(json(await get(w.app, "/api/admin/overview", c)));
      expect(ov.season).not.toBeNull();
      auditResponseSchema.parse(json(await get(w.app, "/api/admin/audit?page=1", c)));
      seasonsResponseSchema.parse(json(await get(w.app, "/api/admin/seasons", c)));
      expect(
        archivesResponseSchema.parse(json(await get(w.app, "/api/admin/archives", c))).archives,
      ).toEqual([]);

      closeSeasonResponseSchema.parse(
        json(await post(w.app, `/api/admin/seasons/${w.seasonId}/close`, {}, c)),
      );
      expect(
        archivesResponseSchema.parse(json(await get(w.app, "/api/admin/archives", c))).archives,
      ).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
