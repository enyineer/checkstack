import { describe, expect, it } from "bun:test";
import { defineAccessRule, type Gate } from "@checkstack/common";
import { createSlot, type CarriesBareAccessRule } from "./slots";

/**
 * Guard (H1 of the final architecture critique): slot metadata gates with a
 * serializable `Gate`, never a bare `AccessRule`. A bare rule was checked
 * against global rules only (`useAccess`), so a team-scoped caller the target
 * route admits saw a dead link or a missing section. `createSlot` rejects such
 * metadata at compile time; these cases prove it (`bun run typecheck`).
 */
const rule = defineAccessRule(
  { pluginId: "widgets" },
  { label: "Widget", labelPlural: "Widgets", resource: "widget", level: "read", description: "View widgets" },
);

interface GoodMetadata {
  id: string;
  gate?: Gate;
  link?: (input: { systemId: string }) => { href: string; gate?: Gate };
}

interface BareRuleMetadata {
  id: string;
  accessRule?: typeof rule;
}

interface NestedRuleMetadata {
  id: string;
  access: { accessRule: typeof rule; objectType: string };
}

interface ReturnedRuleMetadata {
  id: string;
  link: (input: { systemId: string }) => { href: string; rule: typeof rule };
}

interface ListedRuleMetadata {
  id: string;
  rules: readonly (typeof rule)[];
}

// A gate is fine, even one that names rules (`anyRule`).
const good = createSlot<undefined, GoodMetadata>("test.good");
const gateWithRules = createSlot<undefined, { gate: Gate }>("test.gate-rules");

// @ts-expect-error a bare AccessRule property
const bare = createSlot<undefined, BareRuleMetadata>("test.bare");
// @ts-expect-error an AccessRule nested in an object property
const nested = createSlot<undefined, NestedRuleMetadata>("test.nested");
// @ts-expect-error an AccessRule returned by a function property
const returned = createSlot<undefined, ReturnedRuleMetadata>("test.returned");
// @ts-expect-error an array of AccessRules
const listed = createSlot<undefined, ListedRuleMetadata>("test.listed");

// A context field named `key` or `ref` would be swallowed by React (the context
// is spread into the filler's props).
// @ts-expect-error `key` is reserved by React
const keyedContext = createSlot<{ key: string }>("test.keyed-context");
// @ts-expect-error `ref` is reserved by React
const refContext = createSlot<{ ref: string }>("test.ref-context");
const fineContext = createSlot<{ systemKey: string; children: string }>("test.fine-context");

describe("slot context guard", () => {
  it("keeps the slots declared above as plain definitions at runtime", () => {
    expect([keyedContext.id, refContext.id, fineContext.id]).toEqual([
      "test.keyed-context",
      "test.ref-context",
      "test.fine-context",
    ]);
  });
});

describe("slot metadata guard", () => {
  it("accepts gates and rejects bare access rules (type level)", () => {
    const verdicts: {
      good: CarriesBareAccessRule<GoodMetadata>;
      gate: CarriesBareAccessRule<{ gate: Gate }>;
      bare: CarriesBareAccessRule<BareRuleMetadata>;
      nested: CarriesBareAccessRule<NestedRuleMetadata>;
      returned: CarriesBareAccessRule<ReturnedRuleMetadata>;
      listed: CarriesBareAccessRule<ListedRuleMetadata>;
    } = {
      good: false,
      gate: false,
      bare: true,
      nested: true,
      returned: true,
      listed: true,
    };
    expect(verdicts.good).toBe(false);
    expect([good, gateWithRules, bare, nested, returned, listed].map((slot) => slot.id)).toEqual([
      "test.good",
      "test.gate-rules",
      "test.bare",
      "test.nested",
      "test.returned",
      "test.listed",
    ]);
  });
});
