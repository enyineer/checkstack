import { describe, expect, it } from "bun:test";
import type { EmitHookFn } from "@checkstack/backend-api";
import type { Hook } from "@checkstack/common";
import {
  incidentHooks,
  incidentResourceTypes,
  systemIdsOfIncidentEvent,
} from "@checkstack/incident-common";
import {
  emitIncidentLifecycle,
  announceInTransaction,
  incidentChangedFields,
  type IncidentFacts,
} from "./hooks";

const incident: IncidentFacts = {
  id: "inc-1",
  systemIds: ["sys-1", "sys-2"],
  status: "investigating",
  severity: "major",
};

const TX = { execute: async () => {} };

function recorder() {
  const emitted: Array<{ id: string; payload: unknown; tx?: unknown }> = [];
  const emitHook: EmitHookFn = async ({ hook, payload, tx }) => {
    emitted.push({ id: (hook as Hook<unknown>).id, payload, tx });
  };
  return { emitted, emitHook };
}

describe("incidentChangedFields", () => {
  it("names every changed scalar, the systems and the extra fields, once", () => {
    expect(
      incidentChangedFields({
        before: { ...incident, title: "a", healthOverride: null },
        after: {
          ...incident,
          severity: "critical",
          title: "b",
          healthOverride: "degraded",
          systemIds: ["sys-1"],
        },
        extra: ["updates", "title"],
      }),
    ).toEqual(["title", "severity", "healthOverride", "systemIds", "updates"]);
  });

  it("treats a reordered system list as no change", () => {
    expect(
      incidentChangedFields({
        before: incident,
        after: { ...incident, systemIds: ["sys-2", "sys-1"] },
      }),
    ).toEqual([]);
  });
});

describe("emitIncidentLifecycle", () => {
  it("created emits core.resource.created then incident.incident.created", async () => {
    const { emitted, emitHook } = recorder();
    await emitIncidentLifecycle({ emitHook, change: { event: "created", incident }, tx: TX });
    expect(emitted).toEqual([
      {
        id: "core.resource.created",
        payload: { resourceType: incidentResourceTypes.incident, ids: ["inc-1"] },
        tx: TX,
      },
      {
        id: "incident.incident.created",
        payload: {
          incidentId: "inc-1",
          systemIds: ["sys-1", "sys-2"],
          status: "investigating",
          severity: "major",
        },
        tx: TX,
      },
    ]);
    expect(incidentHooks.created.payload.safeParse(emitted[1]!.payload).success).toBe(true);
  });

  it("updated carries changedFields on both hooks", async () => {
    const { emitted, emitHook } = recorder();
    await emitIncidentLifecycle({
      emitHook,
      change: { event: "updated", incident, changedFields: ["severity"] },
      tx: TX,
    });
    expect(emitted.map((e) => e.id)).toEqual([
      "core.resource.updated",
      "incident.incident.updated",
    ]);
    expect((emitted[0]!.payload as { changedFields: string[] }).changedFields).toEqual(["severity"]);
    expect(incidentHooks.updated.payload.parse(emitted[1]!.payload).changedFields).toEqual(["severity"]);
  });

  it("a status change to resolved emits resolved, not updated; a reopen is an update", async () => {
    const resolved = recorder();
    await emitIncidentLifecycle({
      emitHook: resolved.emitHook,
      change: {
        event: "updated",
        incident: { ...incident, status: "resolved" },
        changedFields: ["status", "updates"],
      },
      tx: TX,
    });
    expect(resolved.emitted.map((e) => e.id)).toEqual([
      "core.resource.updated",
      "incident.incident.resolved",
    ]);

    const reopened = recorder();
    await emitIncidentLifecycle({
      emitHook: reopened.emitHook,
      change: { event: "updated", incident, changedFields: ["status", "updates"] },
      tx: TX,
    });
    expect(reopened.emitted.map((e) => e.id)).toEqual([
      "core.resource.updated",
      "incident.incident.updated",
    ]);

    const stillResolved = recorder();
    await emitIncidentLifecycle({
      emitHook: stillResolved.emitHook,
      change: {
        event: "updated",
        incident: { ...incident, status: "resolved" },
        changedFields: ["updates"],
      },
      tx: TX,
    });
    expect(stillResolved.emitted.map((e) => e.id)).toEqual([
      "core.resource.updated",
      "incident.incident.updated",
    ]);
  });

  it("deleted emits core.resource.deleted then incident.incident.deleted", async () => {
    const { emitted, emitHook } = recorder();
    await emitIncidentLifecycle({ emitHook, change: { event: "deleted", incident }, tx: TX });
    expect(emitted.map((e) => e.id)).toEqual([
      "core.resource.deleted",
      "incident.incident.deleted",
    ]);
    expect(incidentHooks.deleted.payload.safeParse(emitted[1]!.payload).success).toBe(true);
  });

  it("an update with no changed field, or no wired emitter, emits nothing", async () => {
    const { emitted, emitHook } = recorder();
    await emitIncidentLifecycle({
      emitHook,
      change: { event: "updated", incident, changedFields: [] },
      tx: TX,
    });
    expect(emitted).toEqual([]);
    await emitIncidentLifecycle({
      emitHook: undefined,
      change: { event: "created", incident },
      tx: TX,
    });
  });

  it("records every event through the SAME tx it was given", async () => {
    const { emitted, emitHook } = recorder();
    await emitIncidentLifecycle({ emitHook, change: { event: "created", incident }, tx: TX });
    await emitIncidentLifecycle({
      emitHook,
      change: { event: "updated", incident, changedFields: ["severity"] },
      tx: TX,
    });
    await emitIncidentLifecycle({ emitHook, change: { event: "deleted", incident }, tx: TX });
    expect(emitted).toHaveLength(6);
    expect(emitted.every((event) => event.tx === TX)).toBe(true);
  });
});

describe("announceInTransaction", () => {
  it("created and deleted announce the snapshot through the tx", async () => {
    const { emitted, emitHook } = recorder();
    await announceInTransaction({ emitHook, event: "created" })({ tx: TX, incident });
    await announceInTransaction({ emitHook, event: "deleted" })({ tx: TX, incident });
    expect(emitted.map((e) => e.id)).toEqual([
      "core.resource.created",
      "incident.incident.created",
      "core.resource.deleted",
      "incident.incident.deleted",
    ]);
    expect(emitted.every((event) => event.tx === TX)).toBe(true);
  });

  it("updated names the fields that differ from `before` plus `extra`", async () => {
    const { emitted, emitHook } = recorder();
    await announceInTransaction({
      emitHook,
      event: "updated",
      before: incident,
      extra: ["updates"],
    })({ tx: TX, incident: { ...incident, severity: "critical" } });
    expect((emitted[0]!.payload as { changedFields: string[] }).changedFields).toEqual([
      "severity",
      "updates",
    ]);
    expect(emitted.every((event) => event.tx === TX)).toBe(true);
  });

  it("updated names the systems the change took off the incident", async () => {
    const { emitted, emitHook } = recorder();
    const announce = announceInTransaction({
      emitHook,
      event: "updated",
      before: incident,
    });
    await announce({ tx: TX, incident: { ...incident, systemIds: ["sys-2", "sys-3"] } });
    const payload = incidentHooks.updated.payload.parse(emitted[1]!.payload);
    expect(payload.systemIds).toEqual(["sys-2", "sys-3"]);
    expect(payload.removedSystemIds).toEqual(["sys-1"]);
    expect(systemIdsOfIncidentEvent(payload)).toEqual(["sys-2", "sys-3", "sys-1"]);

    const grown = recorder();
    await announceInTransaction({ emitHook: grown.emitHook, event: "updated", before: incident })({
      tx: TX,
      incident: { ...incident, systemIds: ["sys-1", "sys-2", "sys-3"] },
    });
    expect(grown.emitted[1]!.payload).not.toHaveProperty("removedSystemIds");
  });

  it("updated without a `before` announces just `extra`; no change announces nothing", async () => {
    const { emitted, emitHook } = recorder();
    await announceInTransaction({ emitHook, event: "updated", extra: ["links"] })({
      tx: TX,
      incident,
    });
    expect((emitted[0]!.payload as { changedFields: string[] }).changedFields).toEqual(["links"]);

    const none = recorder();
    await announceInTransaction({
      emitHook: none.emitHook,
      event: "updated",
      before: incident,
    })({ tx: TX, incident });
    expect(none.emitted).toEqual([]);
  });

  it("with no wired emitter records nothing", async () => {
    await announceInTransaction({ emitHook: undefined, event: "created" })({
      tx: TX,
      incident,
    });
  });
});
