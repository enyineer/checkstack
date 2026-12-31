import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { oncallAccess, type OnCallResult } from "@checkstack/oncall-common";
import { OncallApi } from "./api";
import { GroupOnCallCell } from "./components/OnCallCard";

afterEach(() => cleanup());

/**
 * The backend refuses more than 200 groups per `whoIsOnCallForGroups` read, so
 * a groups table with more rows must be answered in chunks: no request may
 * exceed 200 ids, and a row past the cap still gets its answer.
 */
const answerFor = (name: string): OnCallResult => ({
  attached: true,
  source: { kind: "group", id: "g", name: "Group" },
  schedule: { id: "sched", name: "Rota" },
  policy: null,
  at: new Date("2026-01-14T10:00:00Z"),
  current: [
    {
      user: { userId: `u-${name}`, name },
      start: new Date("2026-01-12T09:00:00Z"),
      end: new Date("2026-01-19T09:00:00Z"),
    },
  ],
  next: [],
  escalation: [],
  repeatCount: 0,
  unknownReason: null,
});

describe("groups table past the 200 group cap of one read", () => {
  const ids = Array.from({ length: 450 }, (_, i) => `g${i}`);

  it("asks in chunks of at most 200 and answers rows of every chunk", async () => {
    const requests: string[][] = [];
    const api = mockApi(OncallApi, {
      whoIsOnCallForGroups: async ({ groupIds }) => {
        requests.push(groupIds);
        return {
          groups: Object.fromEntries(
            groupIds.map((id) => [id, answerFor(`Person ${id}`)]),
          ),
        };
      },
    });
    for (const id of ["g0", "g205", "g449"]) {
      const view = await renderPlugin({
        ui: <GroupOnCallCell groupId={id} visibleGroupIds={ids} />,
        as: userPersona({ rules: [oncallAccess.schedule.read.qualifiedId] }),
        apis: [api],
      });
      expect(await view.findByText(`Person ${id}`)).toBeTruthy();
      cleanup();
    }
    expect(requests.length).toBe(3);
    expect(Math.max(...requests.map((r) => r.length))).toBeLessThanOrEqual(200);
    expect(requests.map((r) => r.length)).toEqual([200, 200, 50]);
  });
});
