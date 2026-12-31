import { describe, it, expect } from "bun:test";
import { SYSTEM_ACTOR } from "@checkstack/common";
import type { EntityChanged } from "@checkstack/automation-common";

import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";

import { createChangeDeriverRegistry } from "./change-derivers";

const owner = { pluginId: "fake-owner" };

function change(overrides: Partial<EntityChanged> = {}): EntityChanged {
  return {
    kind: "fake",
    id: "id-1",
    prev: null,
    next: { status: "open" },
    delta: { status: "open" },
    changedFields: ["status"],
    actor: SYSTEM_ACTOR,
    occurredAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("ChangeDeriverRegistry", () => {
  it("returns [] for a kind with no registered deriver", () => {
    const reg = createChangeDeriverRegistry();
    expect(reg.derive(change())).toEqual([]);
  });

  it("routes a change through a registered per-kind deriver", () => {
    const reg = createChangeDeriverRegistry();
    reg.register({
      owner,
      kind: "fake",
      derive: (c) =>
        c.next?.status === "open" ? ["fake.opened"] : ["fake.closed"],
    });
    expect(reg.derive(change({ next: { status: "open" } }))).toEqual([
      "fake.opened",
    ]);
    expect(reg.derive(change({ next: { status: "done" } }))).toEqual([
      "fake.closed",
    ]);
  });

  it("only invokes derivers for the matching kind", () => {
    const reg = createChangeDeriverRegistry();
    reg.register({ owner, kind: "fake", derive: () => ["fake.evt"] });
    expect(reg.derive(change({ kind: "other" }))).toEqual([]);
  });

  it("unions + de-duplicates across multiple derivers for one kind", () => {
    const reg = createChangeDeriverRegistry();
    reg.register({ owner, kind: "fake", derive: () => ["a", "shared"] });
    reg.register({ owner, kind: "fake", derive: () => ["shared", "b"] });
    expect(reg.derive(change())).toEqual(["a", "shared", "b"]);
  });

  it("isolates a throwing deriver from the others", () => {
    const reg = createChangeDeriverRegistry();
    reg.register({
      owner,
      kind: "fake",
      derive: () => {
        throw new Error("boom");
      },
    });
    reg.register({ owner, kind: "fake", derive: () => ["safe"] });
    expect(reg.derive(change())).toEqual(["safe"]);
  });

  it("ignores duplicate registration of the same deriver function", () => {
    const reg = createChangeDeriverRegistry();
    const derive = () => ["once"];
    reg.register({ owner, kind: "fake", derive });
    reg.register({ owner, kind: "fake", derive });
    expect(reg.derive(change())).toEqual(["once"]);
  });

  it("rejects an empty kind", () => {
    const reg = createChangeDeriverRegistry();
    expect(() => reg.register({ owner, kind: "", derive: () => [] })).toThrow();
  });

  it("lists kinds with derivers", () => {
    const reg = createChangeDeriverRegistry();
    reg.register({ owner, kind: "a", derive: () => [] });
    reg.register({ owner, kind: "b", derive: () => [] });
    expect(reg.kinds().toSorted()).toEqual(["a", "b"]);
  });
});

/** A builder that always maps successfully. */
function ok(payload: (c: EntityChanged) => Record<string, unknown>) {
  return (c: EntityChanged) => ({ ok: true as const, payload: payload(c) });
}

describe("ChangeDeriverRegistry — payload mapper", () => {
  it("returns undefined when the kind has no registered mapper", () => {
    const reg = createChangeDeriverRegistry();
    reg.register({ owner, kind: "fake", derive: () => ["fake.evt"] });
    expect(reg.payload({ changed: change() })).toBeUndefined();
  });

  it("maps a change to the domain-named payload via the registered mapper", () => {
    const reg = createChangeDeriverRegistry();
    reg.register({
      owner,
      kind: "fake",
      derive: () => ["fake.evt"],
      toPayload: ok((c) => ({ fakeId: c.id, status: c.next?.["status"] })),
    });
    expect(
      reg.payload({ changed: change({ id: "x", next: { status: "open" } }) }),
    ).toEqual({ ok: true, payload: { fakeId: "x", status: "open" } });
  });

  it("only applies the mapper for the matching kind", () => {
    const reg = createChangeDeriverRegistry();
    reg.register({
      owner,
      kind: "fake",
      derive: () => [],
      toPayload: ok(() => ({ mapped: true })),
    });
    expect(reg.payload({ changed: change({ kind: "other" }) })).toBeUndefined();
  });

  it("prefers a trigger's own payload builder over the kind mapper", () => {
    const reg = createChangeDeriverRegistry();
    reg.register({
      owner,
      kind: "fake",
      derive: () => ["fake.evt"],
      toPayload: ok(() => ({ from: "kind" })),
      triggerPayloads: new Map([["p.evt", ok(() => ({ from: "trigger" }))]]),
    });
    expect(reg.payload({ changed: change(), triggerId: "p.evt" })).toEqual({
      ok: true,
      payload: { from: "trigger" },
    });
    // Another trigger of the same kind falls back to the kind mapper.
    expect(reg.payload({ changed: change(), triggerId: "p.other" })).toEqual({
      ok: true,
      payload: { from: "kind" },
    });
  });

  it("passes a builder's drift verdict through unchanged", () => {
    const reg = createChangeDeriverRegistry();
    reg.register({
      owner,
      kind: "fake",
      derive: () => [],
      triggerPayloads: new Map([
        ["p.evt", () => ({ ok: false as const, reason: "status is missing" })],
      ]),
    });
    expect(reg.payload({ changed: change(), triggerId: "p.evt" })).toEqual({
      ok: false,
      reason: "status is missing",
    });
  });

  it("re-registering the SAME mapper for a kind is harmless", () => {
    const reg = createChangeDeriverRegistry();
    const toPayload = ok((c) => ({ id: c.id }));
    reg.register({ owner, kind: "fake", derive: () => [], toPayload });
    reg.register({ owner, kind: "fake", derive: () => [], toPayload });
    expect(reg.payload({ changed: change({ id: "id-1" }) })).toEqual({
      ok: true,
      payload: { id: "id-1" },
    });
  });

  it("throws on a second DISTINCT mapper for the same kind", () => {
    const reg = createChangeDeriverRegistry();
    reg.register({ owner, kind: "fake", derive: () => [], toPayload: ok(() => ({ a: 1 })) });
    expect(() =>
      reg.register({
        owner,
        kind: "fake",
        derive: () => [],
        toPayload: ok(() => ({ b: 2 })),
      }),
    ).toThrow();
  });
});

describe("ChangeDeriverRegistry ownership", () => {
  it("drops a plugin's derivers and payload mappers on uninstall, leaving others", () => {
    const reg = createChangeDeriverRegistry();
    const gone = { pluginId: "derivers-uninstalled" };
    reg.register({
      owner: gone,
      kind: "fake",
      derive: () => ["gone.evt"],
      toPayload: () => ({ ok: true, payload: { from: "gone" } }),
    });
    reg.register({ owner, kind: "fake", derive: () => ["kept.evt"] });
    expect(reg.derive(change())).toEqual(["gone.evt", "kept.evt"]);

    unregisterAllRegistriesByOwner({ pluginId: gone.pluginId });

    expect(reg.derive(change())).toEqual(["kept.evt"]);
    expect(reg.payload({ changed: change() })).toBeUndefined();
    expect(reg.kinds()).toEqual(["fake"]);
  });
});
