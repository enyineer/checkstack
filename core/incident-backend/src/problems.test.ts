import { describe, expect, it, mock } from "bun:test";
import type {
  ProblemLinkHandle,
  ProblemLinkTypeRegistration,
  ProblemMuteHandle,
  ProblemMuteSource,
} from "@checkstack/problems-backend";
import { incidentProblemLink } from "@checkstack/incident-common";
import { wireIncidentProblems } from "./problems";

function wire({ added }: { added: { systemIds: string[] } | null }) {
  let linkRegistration: ProblemLinkTypeRegistration | undefined;
  let source: ProblemMuteSource | undefined;
  const findSuppressingIncident = mock(async (systemId: string) =>
    systemId === "sys-1" ? { id: "inc-1", number: 3, title: "Payments degraded" } : null,
  );
  const addProblemEventUpdate = mock(async () => added);
  const onTimelineChanged = mock(async () => {});
  wireIncidentProblems({
    problems: {
      registerLinkType: (_type, registration) => {
        linkRegistration = registration;
        return {} as ProblemLinkHandle;
      },
      registerMuteSource: (registered) => {
        source = registered;
        return {} as ProblemMuteHandle;
      },
    },
    service: { findSuppressingIncident, addProblemEventUpdate },
    onTimelineChanged,
  });
  if (!source || !linkRegistration?.onProblemEvent) throw new Error("not wired");
  return {
    source,
    onProblemEvent: linkRegistration.onProblemEvent,
    findSuppressingIncident,
    addProblemEventUpdate,
    onTimelineChanged,
  };
}

describe("incident mute source", () => {
  it("mutes a system's problems while a suppressing incident covers it, and links them", async () => {
    const { source } = wire({ added: null });
    expect(source.id).toBe("suppression");
    expect(source.linkType).toBe(incidentProblemLink);
    expect(
      await source.mutedFor({ kindId: "k", systemId: "sys-1", environmentId: "prod" }),
    ).toEqual({ id: "inc-1", label: "INC-3 Payments degraded" });
    expect(await source.mutedFor({ kindId: "k", systemId: "sys-2", environmentId: null })).toBeNull();
  });

  it("never mutes a problem without a system (and does not even look)", async () => {
    const { source, findSuppressingIncident } = wire({ added: null });
    expect(await source.mutedFor({ kindId: "k", systemId: null, environmentId: null })).toBeNull();
    expect(findSuppressingIncident).not.toHaveBeenCalled();
  });
});

describe("linked problem events on the incident timeline", () => {
  const event = {
    problemId: "p1",
    objectId: "inc-1",
    eventType: "closed" as const,
    note: "Recovered",
    title: "HTTP check failing",
    href: "/problems/p1",
    idempotencyKey: "problem:p1:4:incident.incident:inc-1",
  };

  it("adds one internal update keyed by the idempotency key and refreshes the incident", async () => {
    const { onProblemEvent, addProblemEventUpdate, onTimelineChanged } = wire({
      added: { systemIds: ["sys-1"] },
    });
    await onProblemEvent(event);
    expect(addProblemEventUpdate).toHaveBeenCalledWith({
      incidentId: "inc-1",
      message: "Problem recovered: [HTTP check failing](/problems/p1) (Recovered)",
      sourceKey: "problem:p1:4:incident.incident:inc-1",
    });
    expect(onTimelineChanged).toHaveBeenCalledWith({ incidentId: "inc-1", systemIds: ["sys-1"] });
  });

  it("a redelivered event (or a deleted incident) changes nothing", async () => {
    const { onProblemEvent, onTimelineChanged } = wire({ added: null });
    await onProblemEvent(event);
    expect(onTimelineChanged).not.toHaveBeenCalled();
  });
});
