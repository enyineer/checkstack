import { describe, expect, it } from "bun:test";
import { rewriteClearedWindowsReferences } from "./cleared-windows-references";

const definition = (extra: Record<string, unknown> = {}) => ({
  name: "Clear and report",
  triggers: [{ id: "t", event: "test.event" }],
  actions: [
    { id: "clear", action: "maintenance.clear_system", config: { systemId: "s" } },
    { id: "open", action: "maintenance.create", config: {} },
    {
      action: "notification.send",
      config: {
        title: "Closed {{ artifacts.clear.window.closedMaintenanceIds | length }}",
        body: `{{ artifacts["clear"]["window"].systemId }} / {{ artifacts.open.window.maintenanceId }}`,
      },
    },
  ],
  ...extra,
});

describe("rewriteClearedWindowsReferences", () => {
  it("rewrites dot and bracket references to a clear_system step only", () => {
    const { definition: next, rewritten } = rewriteClearedWindowsReferences(definition());
    expect(rewritten).toBe(2);
    const config = (next.actions as Array<{ config: Record<string, string> }>)[2]!.config;
    expect(config.title).toBe(
      "Closed {{ artifacts.clear.cleared_windows.closedMaintenanceIds | length }}",
    );
    // The maintenance.create step's window reference is untouched.
    expect(config.body).toBe(
      `{{ artifacts["clear"]["cleared_windows"].systemId }} / {{ artifacts.open.window.maintenanceId }}`,
    );
  });

  it("rewrites references in conditions and nested blocks too", () => {
    const { definition: next, rewritten } = rewriteClearedWindowsReferences(
      definition({ conditions: ["artifacts.clear.window.closedMaintenanceIds"] }),
    );
    expect(rewritten).toBe(3);
    expect(next.conditions).toEqual([
      "artifacts.clear.cleared_windows.closedMaintenanceIds",
    ]);
  });

  it("is idempotent and leaves unrelated definitions untouched", () => {
    const once = rewriteClearedWindowsReferences(definition()).definition;
    expect(rewriteClearedWindowsReferences(once)).toEqual({
      definition: once,
      rewritten: 0,
    });
    const unrelated = { name: "x", triggers: [], actions: [{ id: "a", action: "maintenance.create" }] };
    expect(rewriteClearedWindowsReferences(unrelated).definition).toBe(unrelated);
  });

  it("does not touch a longer segment that only starts with window", () => {
    const { rewritten } = rewriteClearedWindowsReferences(
      definition({ description: "{{ artifacts.clear.windows }}" }),
    );
    expect(rewritten).toBe(2);
  });
});
