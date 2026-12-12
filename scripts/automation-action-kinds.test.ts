/**
 * Guard: every action primitive the schema accepts is known to the engine
 * and to the editor. A new primitive (`set_subject` was one) must be added
 * to the backend's `detectActionKind` and to the editor's `ACTION_KIND_META`
 * (a `Record<ActionKind, ...>`, so its keys are the editor's kinds),
 * `makeEmptyAction` and `actionKindOf`; the editor's card switch is not
 * exhaustiveness-checked by the compiler, so a missing kind would silently
 * render no card.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { ActionSchema } from "../core/automation-common/src/index.ts";
import { detectActionKind } from "../core/automation-backend/src/dispatch/action-kind.ts";
import {
  ACTION_KIND_META,
  actionKindOf,
  makeEmptyAction,
  type ActionKind,
} from "../core/automation-frontend/src/editor/action-helpers.ts";
import { summarizeAction } from "../core/automation-frontend/src/editor/item-summary.ts";

/** The editor's action kinds: the keys of its exhaustive kind metadata. */
const ACTION_KINDS = Object.keys(ACTION_KIND_META) as ActionKind[];

/** Keys every action variant shares (not discriminators). */
const SHARED = new Set(["id", "description", "enabled", "continue_on_error", "config", "else"]);

type JsonNode = {
  anyOf?: JsonNode[];
  $ref?: string;
  properties?: Record<string, unknown>;
  required?: string[];
};

/** The discriminator key of each variant of the action union, from its JSON Schema. */
function schemaDiscriminators(): string[] {
  const root = z.toJSONSchema(ActionSchema, { io: "input" }) as JsonNode & {
    $defs?: Record<string, JsonNode>;
  };
  const resolve = (node: JsonNode): JsonNode => {
    if (!node.$ref) return node;
    const name = node.$ref.replace("#/$defs/", "");
    return resolve(root.$defs?.[name] ?? {});
  };
  const variants = (root.anyOf ?? []).flatMap((variant) => {
    const resolved = resolve(variant);
    return resolved.anyOf ? resolved.anyOf.map(resolve) : [resolved];
  });
  return variants
    .flatMap((variant) => (variant.required ?? []).filter((key) => !SHARED.has(key)))
    .toSorted();
}

describe("action primitives are known everywhere", () => {
  const discriminators = schemaDiscriminators();

  it("finds the schema's primitives", () => {
    expect(discriminators).toContain("set_subject");
    expect(discriminators).toContain("action");
    expect(new Set(discriminators).size).toBe(discriminators.length);
  });

  it("the editor lists exactly the schema's primitives, each with a label and a summary path", () => {
    const sortedKinds: string[] = [...ACTION_KINDS].toSorted();
    expect(sortedKinds).toEqual(discriminators);
    for (const kind of ACTION_KINDS) {
      expect(ACTION_KIND_META[kind]?.label.length).toBeGreaterThan(0);
      const empty = makeEmptyAction(kind);
      expect(actionKindOf(empty)).toBe(kind);
      // Must not throw for any kind.
      summarizeAction(empty);
    }
  });

  it("the engine recognises every primitive", () => {
    for (const kind of ACTION_KINDS) {
      expect(detectActionKind(makeEmptyAction(kind) as never)).toBe(kind);
    }
  });
});
