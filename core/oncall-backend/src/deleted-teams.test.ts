import { describe, expect, test } from "bun:test";
import { removeMissingTeams } from "./deleted-teams";

describe("teams deleted by an earlier release", () => {
  test("are removed, the others stay", async () => {
    const removed: string[] = [];
    await removeMissingTeams({
      teamIds: ["here", "gone"],
      teamExists: async ({ teamId }) => teamId === "here",
      removeTeam: async ({ teamId }) => {
        removed.push(teamId);
      },
    });
    expect(removed).toEqual(["gone"]);
  });

  test("a failed lookup removes nothing and is reported", async () => {
    const removed: string[] = [];
    await expect(
      removeMissingTeams({
        teamIds: ["here"],
        teamExists: async () => {
          throw new Error("auth is unreachable");
        },
        removeTeam: async ({ teamId }) => {
          removed.push(teamId);
        },
      }),
    ).rejects.toThrow("auth is unreachable");
    expect(removed).toEqual([]);
  });
});
