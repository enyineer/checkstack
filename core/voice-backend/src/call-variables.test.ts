import { describe, expect, it } from "bun:test";
import {
  buildCallVariables,
  buildTestVariables,
  describeSince,
  isDialable,
  normalizeAddress,
} from "./call-variables";

const now = new Date("2026-01-01T12:00:00Z");

describe("buildCallVariables", () => {
  it("maps a notification onto the documented variables", () => {
    expect(
      buildCallVariables({
        notification: {
          title: "High error rate",
          importance: "critical",
          timestamp: "2026-01-01T11:55:00Z",
          subjects: [
            { kind: "catalog.group", name: "Shop" },
            { kind: "catalog.system", name: "Checkout API" },
          ],
          fields: [
            { name: "Escalation level", value: "2" },
            { name: "Team", value: "Platform" },
          ],
        },
        instanceName: "Acme Checkstack",
        now,
      }),
    ).toEqual({
      "system.name": "Checkout API",
      "problem.title": "High error rate",
      "problem.severity": "critical",
      since: "5 minutes ago",
      "escalation.level": "2",
      "team.name": "Platform",
      "instance.name": "Acme Checkstack",
    });
  });

  it("falls back for missing pieces", () => {
    const variables = buildCallVariables({
      notification: { title: "t", importance: "info" },
      instanceName: "C",
      now,
    });
    expect(variables["system.name"]).toBe("");
    expect(variables["escalation.level"]).toBe("1");
    expect(variables.since).toBe("just now");
  });

  it("uses the first subject when none is a system", () => {
    const variables = buildCallVariables({
      notification: {
        title: "t",
        importance: "info",
        subjects: [{ kind: "x.thing", name: "Thing" }],
      },
      instanceName: "C",
      now,
    });
    expect(variables["system.name"]).toBe("Thing");
  });
});

describe("describeSince", () => {
  it("speaks minutes, hours and days", () => {
    const at = (ms: number) => new Date(now.getTime() - ms).toISOString();
    expect(describeSince({ timestamp: at(60_000), now })).toBe("1 minute ago");
    expect(describeSince({ timestamp: at(3 * 3_600_000), now })).toBe(
      "3 hours ago",
    );
    expect(describeSince({ timestamp: at(72 * 3_600_000), now })).toBe(
      "3 days ago",
    );
    expect(describeSince({ timestamp: "garbage", now })).toBe("just now");
    expect(describeSince({ timestamp: at(-5000), now })).toBe("just now");
  });
});

describe("dialable addresses", () => {
  it("accepts E.164 numbers and SIP URIs only", () => {
    expect(isDialable({ address: "+4915123456789" })).toBe(true);
    expect(isDialable({ address: "sip:oncall@pbx.example.com" })).toBe(true);
    expect(isDialable({ address: "sips:oncall@pbx.example.com" })).toBe(true);
    expect(isDialable({ address: "015123456789" })).toBe(false);
    expect(isDialable({ address: "+0123" })).toBe(false);
    expect(isDialable({ address: "tel:+4915123456789" })).toBe(false);
    expect(isDialable({ address: "sip:evil@host;transport=udp" })).toBe(false);
  });

  it("normalizes typed numbers", () => {
    expect(normalizeAddress({ address: " +49 (151) 234-567 " })).toBe(
      "+49151234567",
    );
    expect(normalizeAddress({ address: "sip:a@b.c" })).toBe("sip:a@b.c");
  });
});

describe("buildTestVariables", () => {
  const graphSaying = (text: string) => ({
    entryNodeId: "a",
    nodes: [{ id: "a", type: "voice.say", source: "fixed", text: { en: text } }],
    edges: [],
  });

  it("gives sample values only to what the flow says, so the assistant invents no other alert", () => {
    expect(
      buildTestVariables({
        instanceName: "Home",
        graph: graphSaying("This is a test: Schwifty is slow."),
      }),
    ).toEqual({ "instance.name": "Home" });
    expect(
      buildTestVariables({
        instanceName: "Home",
        graph: graphSaying("{{problem.title}} on {{ system.name }}"),
      }),
    ).toEqual({
      "instance.name": "Home",
      "problem.title": "High error rate",
      "system.name": "Checkout API",
    });
  });
});
