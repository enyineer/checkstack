import { describe, expect, it } from "bun:test";
import {
  incidentLineView,
  latestUpdateTimes,
  pickHomeIncidents,
  STALE_UPDATE_AFTER_MS,
} from "./activeIncidentLine.logic";

const now = new Date("2026-06-01T12:00:00Z");
const ago = (min: number) => new Date(now.getTime() - min * 60_000);
const incident = (over: Partial<Parameters<typeof incidentLineView>[0]["incident"]> = {}) => ({
  id: "i1",
  reference: "INC-208",
  title: "Checkout errors",
  severity: "major" as const,
  createdAt: ago(34),
  ...over,
});

describe("incidentLineView", () => {
  it("is fresh when the last update is within the cadence", () => {
    const line = incidentLineView({ incident: incident(), lastUpdateAt: ago(5), now });
    expect(line.stale).toBe(false);
    expect(line.updateText).toBe("updated 5 min ago");
    expect(line.ageText).toBe("34 min");
    expect(line.impactLabel).toBe("Major");
  });

  it("highlights 'no update for' once over the 30 minute default", () => {
    const line = incidentLineView({
      incident: incident({ createdAt: ago(90) }),
      lastUpdateAt: ago(61),
      now,
    });
    expect(line.stale).toBe(true);
    expect(line.updateText).toBe("no update for 1 h 1 min");
  });

  it("is not stale exactly at the limit, stale one minute past it", () => {
    const edge = STALE_UPDATE_AFTER_MS / 60_000;
    expect(incidentLineView({ incident: incident({ createdAt: ago(100) }), lastUpdateAt: ago(edge), now }).stale).toBe(false);
    expect(incidentLineView({ incident: incident({ createdAt: ago(100) }), lastUpdateAt: ago(edge + 1), now }).stale).toBe(true);
  });

  it("measures an incident without updates from its creation", () => {
    const line = incidentLineView({ incident: incident({ createdAt: ago(45) }), now });
    expect(line.stale).toBe(true);
    expect(line.updateText).toBe("no update for 45 min");
  });

  it("honours a custom cadence", () => {
    const line = incidentLineView({
      incident: incident(),
      lastUpdateAt: ago(10),
      now,
      staleAfterMs: 5 * 60_000,
    });
    expect(line.stale).toBe(true);
  });
});

describe("latestUpdateTimes", () => {
  it("keeps the newest update per incident and skips empty timelines", () => {
    const map = latestUpdateTimes({
      updates: { a: [{ createdAt: ago(30) }, { createdAt: ago(5) }], b: [] },
    });
    expect(map.get("a")?.getTime()).toBe(ago(5).getTime());
    expect(map.has("b")).toBe(false);
  });
});

describe("pickHomeIncidents", () => {
  const list = [
    incident({ id: "minor", severity: "minor", createdAt: ago(1) }),
    incident({ id: "crit-old", severity: "critical", createdAt: ago(100) }),
    incident({ id: "crit-new", severity: "critical", createdAt: ago(10) }),
    incident({ id: "major", severity: "major", createdAt: ago(5) }),
  ];

  it("orders by severity then newest, shows 3 and counts the rest", () => {
    const { shown, more } = pickHomeIncidents({ incidents: list, total: 4 });
    expect(shown.map((i) => i.id)).toEqual(["crit-new", "crit-old", "major"]);
    expect(more).toBe(1);
  });

  it("counts incidents beyond the fetched page from the server total", () => {
    expect(pickHomeIncidents({ incidents: list, total: 12 }).more).toBe(9);
  });

  it("has no 'more' when everything fits", () => {
    expect(pickHomeIncidents({ incidents: list.slice(0, 2), total: 2 }).more).toBe(0);
  });
});
