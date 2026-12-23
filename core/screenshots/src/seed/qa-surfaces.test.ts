import { describe, expect, test } from "bun:test";
import { identityPreview, importPlan, teamPlan } from "../capture/qa-backstage.ts";
import { seriesPoints } from "./qa-surfaces.ts";

describe("data of the review shots", () => {
  test("the chart dashboard gets 2, 5 and 14 series", () => {
    const series = new Map<string, Set<string>>();
    for (const line of seriesPoints({ now: Date.UTC(2026, 0, 2) })) {
      const point = JSON.parse(line) as { name: string; labels: Record<string, string> };
      series.set(point.name, (series.get(point.name) ?? new Set()).add(JSON.stringify(point.labels)));
    }
    expect([...series.values()].map((labels) => labels.size)).toEqual([2, 5, 14]);
  });

  test("the Backstage previews show every kind of row", () => {
    const plan = importPlan();
    expect([plan.create.length, plan.update.length, plan.orphan.length]).toEqual([6, 2, 1]);
    const teams = teamPlan();
    expect(new Set(teams.teams.map((team) => team.action))).toEqual(new Set(["create", "update"]));
    expect(teams.teams.some((team) => team.unresolvedMembers.length > 0)).toBe(true);
    expect(teams.orphanTeamIds).toHaveLength(1);
    expect(identityPreview().counts).toEqual({ matched: 6, ambiguous: 1, noAccount: 3 });
  });
});
