/**
 * Entity-trigger payloads are typed per trigger and VALIDATED at runtime: the
 * change is parsed against the entity's state schema, mapped with the
 * trigger's `toPayload`, then checked against its `payloadSchema`. Any drift
 * is a `{ ok: false, reason }` the dispatcher logs and skips.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { SYSTEM_ACTOR, defineMessages, entityKind } from "@checkstack/common";
import type { EntityChanged } from "@checkstack/automation-common";

import { defineEntityType, parseEntityChange } from "./entity-type";
import {
  defineEntityTrigger,
  toTriggerDefinition,
  deriveEntityTriggerEvents,
  entityTriggerPayload,
} from "./entity-triggers";

const ticketEntity = defineEntityType({
  kind: entityKind("ticket"),
  state: z.object({ status: z.enum(["open", "closed"]), title: z.string() }),
});

const ticketClosed = defineEntityTrigger({ category: "Test",
  entity: ticketEntity,
  id: "closed",
  label: "Ticket closed",
  description: "A ticket was closed",
  payloadSchema: z.object({ ticketId: z.string(), title: z.string() }),
  toPayload: (changed) => ({
    ticketId: changed.id,
    title: changed.next?.title ?? changed.prev?.title ?? "",
  }),
  when: (changed) =>
    changed.prev?.status === "open" && changed.next?.status === "closed",
});

function change(overrides: Partial<EntityChanged> = {}): EntityChanged {
  return {
    kind: "ticket",
    id: "t-1",
    prev: { status: "open", title: "Disk full" },
    next: { status: "closed", title: "Disk full" },
    delta: { status: "closed" },
    changedFields: ["status"],
    actor: SYSTEM_ACTOR,
    occurredAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("parseEntityChange", () => {
  it("types prev/next from the entity state schema", () => {
    const parsed = parseEntityChange({
      entity: ticketEntity,
      changed: change(),
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.change.next?.status).toBe("closed");
  });

  it("keeps a null side (created / deleted)", () => {
    const parsed = parseEntityChange({
      entity: ticketEntity,
      changed: change({ prev: null }),
    });
    expect(parsed.ok && parsed.change.prev).toBeNull();
  });

  it("rejects a change of another kind", () => {
    const parsed = parseEntityChange({
      entity: ticketEntity,
      changed: change({ kind: "other" }),
    });
    expect(parsed).toEqual({
      ok: false,
      reason: 'the change is for entity kind "other", not "ticket"',
    });
  });

  it("rejects a side that drifted from the state schema", () => {
    const parsed = parseEntityChange({
      entity: ticketEntity,
      changed: change({ next: { status: "archived", title: "Disk full" } }),
    });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.reason).toContain("`next` does not match");
  });
});

describe("entityTriggerPayload", () => {
  it("builds the trigger's declared payload", async () => {
    expect(
      await entityTriggerPayload({ trigger: ticketClosed, changed: change() }),
    ).toEqual({
      ok: true,
      payload: { ticketId: "t-1", title: "Disk full" },
    });
  });

  it("reports state drift instead of mapping it", async () => {
    const result = await entityTriggerPayload({
      trigger: ticketClosed,
      changed: change({ next: { status: "closed" } }),
    });
    expect(result.ok).toBe(false);
  });

  it("reports a payload that fails the trigger's payloadSchema", async () => {
    const strict = defineEntityTrigger({ category: "Test",
      entity: ticketEntity,
      id: "strict",
      label: "Strict",
      description: "Needs a non-empty title",
      payloadSchema: z.object({ title: z.string().min(1) }),
      toPayload: (changed) => ({ title: changed.next?.title ?? "" }),
      when: () => true,
    });
    const result = await entityTriggerPayload({
      trigger: strict,
      changed: change({ next: { status: "closed", title: "" } }),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("payloadSchema (title:");
  });

  it("awaits a payload with a looked-up field", async () => {
    const named = defineEntityTrigger({ category: "Test",
      entity: ticketEntity,
      id: "named",
      label: "Named",
      description: "Looks something up",
      payloadSchema: z.object({ name: z.string() }),
      toPayload: async () => ({ name: "looked up" }),
      when: () => true,
    });
    expect(
      await entityTriggerPayload({ trigger: named, changed: change() }),
    ).toEqual({ ok: true, payload: { name: "looked up" } });
  });

  it("reports a throwing toPayload", async () => {
    const throwing = defineEntityTrigger({ category: "Test",
      entity: ticketEntity,
      id: "throwing",
      label: "Throwing",
      description: "Always throws",
      payloadSchema: z.object({ title: z.string() }),
      toPayload: () => {
        throw new Error("boom");
      },
      when: () => true,
    });
    expect(
      await entityTriggerPayload({ trigger: throwing, changed: change() }),
    ).toEqual({
      ok: false,
      reason: "toPayload threw: boom",
    });
  });
});

describe("deriveEntityTriggerEvents", () => {
  it("fires the trigger whose `when` matches the typed change", () => {
    expect(
      deriveEntityTriggerEvents({
        pluginId: "tickets",
        triggers: [ticketClosed],
        changed: change(),
      }),
    ).toEqual(["tickets.closed"]);
  });

  it("fires nothing for a change that drifted from the state schema", () => {
    expect(
      deriveEntityTriggerEvents({
        pluginId: "tickets",
        triggers: [ticketClosed],
        changed: change({ next: { status: "closed", title: 42 } }),
      }),
    ).toEqual([]);
  });
});

describe("toTriggerDefinition", () => {
  it("keeps a translatable label, description and context label", () => {
    const text = defineMessages({
      plugin: { pluginId: "demo" },
      messages: { label: "Moved", description: "The ticket moved.", dimension: "Ticket" },
    });
    const trigger = defineEntityTrigger({
      category: "Test",
      entity: ticketEntity,
      id: "moved",
      label: text.label,
      description: text.description,
      contextKeyLabel: text.dimension,
      payloadSchema: z.object({}),
      toPayload: () => ({}),
      when: () => true,
    });
    const definition = toTriggerDefinition(trigger);
    expect(definition.label).toEqual(text.label);
    expect(definition.description).toEqual(text.description);
    expect(definition.contextKeyLabel).toEqual(text.dimension);
  });
});
