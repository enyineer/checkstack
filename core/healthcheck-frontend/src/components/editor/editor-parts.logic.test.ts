import { describe, expect, it } from "bun:test";
import type { EditorSavePart } from "@checkstack/healthcheck-common";
import {
  dirtyParts,
  emptyEditorPartRegistry,
  saveDirtyParts,
  withPart,
  withoutPart,
} from "./editor-parts.logic";

function part({
  id,
  dirty = true,
  save = async () => {},
}: {
  id: string;
  dirty?: boolean;
  save?: EditorSavePart["save"];
}): EditorSavePart {
  return { id, label: `Label ${id}`, dirty, save };
}

describe("editor part registry", () => {
  it("adds parts in registration order and replaces by id in place", () => {
    const a = part({ id: "a" });
    const b = part({ id: "b" });
    const a2 = part({ id: "a" });
    let registry = withPart({ registry: emptyEditorPartRegistry, part: a });
    registry = withPart({ registry, part: b });
    registry = withPart({ registry, part: a2 });
    expect([...registry.values()]).toEqual([a2, b]);
  });

  it("ignores a stale unregister of an older registration with the same id", () => {
    const old = part({ id: "a" });
    const fresh = part({ id: "a" });
    let registry = withPart({ registry: emptyEditorPartRegistry, part: old });
    registry = withPart({ registry, part: fresh });
    registry = withoutPart({ registry, part: old });
    expect(registry.get("a")).toBe(fresh);
    registry = withoutPart({ registry, part: fresh });
    expect(registry.size).toBe(0);
  });

  it("lists only dirty parts", () => {
    let registry = withPart({
      registry: emptyEditorPartRegistry,
      part: part({ id: "a", dirty: false }),
    });
    registry = withPart({ registry, part: part({ id: "b" }) });
    expect(dirtyParts({ registry }).map((p) => p.id)).toEqual(["b"]);
  });
});

describe("saveDirtyParts", () => {
  it("saves every dirty part with the configuration id and reports each", async () => {
    const seen: string[] = [];
    const results = await saveDirtyParts({
      configurationId: "cfg-1",
      parts: [
        part({
          id: "a",
          save: async ({ configurationId }) => {
            seen.push(`a:${configurationId}`);
          },
        }),
        part({
          id: "clean",
          dirty: false,
          save: async () => {
            seen.push("clean");
          },
        }),
        part({
          id: "b",
          save: async () => {
            throw new Error("You cannot change this system");
          },
        }),
        part({
          id: "c",
          save: async ({ configurationId }) => {
            seen.push(`c:${configurationId}`);
          },
        }),
      ],
    });
    expect(seen.toSorted()).toEqual(["a:cfg-1", "c:cfg-1"]);
    expect(results).toEqual([
      { id: "a", label: "Label a", ok: true },
      {
        id: "b",
        label: "Label b",
        ok: false,
        error: "You cannot change this system",
      },
      { id: "c", label: "Label c", ok: true },
    ]);
  });

  it("falls back to a generic message for an empty error", async () => {
    const results = await saveDirtyParts({
      configurationId: "cfg",
      parts: [
        part({
          id: "a",
          save: () => Promise.reject(new Error("")),
        }),
      ],
    });
    expect(results).toEqual([
      { id: "a", label: "Label a", ok: false, error: "Could not save" },
    ]);
  });

  it("returns no results when nothing is dirty", async () => {
    expect(
      await saveDirtyParts({
        configurationId: "cfg",
        parts: [part({ id: "a", dirty: false })],
      }),
    ).toEqual([]);
  });
});
