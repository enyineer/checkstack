import { describe, it, expect } from "bun:test";
import { defineAccessRule, defineCapabilities, testPluginMetadata } from "@checkstack/common";
import {
  describeRuleAccess,
  diffRoleAccess,
  effectiveRulesForRole,
  grantSameAccess,
  holdsCapability,
  normalizeRoleCapabilityDraft,
  resolveRoleCapabilities,
  roleKindOf,
  validateRoleDraft,
} from "./role-model";
import { GUEST_ACCESS_PRESETS, validateGuestPresets } from "./guest-presets";

const read = defineAccessRule({ plugin: { pluginId: "blog" }, label: "Post", labelPlural: "Posts", resource: "post", level: "read", description: "Read" });
const operate = defineAccessRule({ plugin: { pluginId: "blog" }, label: "Post", labelPlural: "Posts", resource: "post", level: "operate", description: "Operate" });
const manage = defineAccessRule({ plugin: { pluginId: "blog" }, label: "Post", labelPlural: "Posts", resource: "post", level: "manage", description: "Manage" });
const pageRead = defineAccessRule({ plugin: { pluginId: "blog" }, label: "Page", labelPlural: "Pages", resource: "page", level: "read", description: "Pages" });

const caps = defineCapabilities({
  plugin: testPluginMetadata({ pluginId: "blog" }),
  capabilities: {
    view: { title: "View", description: "d", level: "view", rules: [read] },
    respond: { title: "Respond", description: "d", level: "operate", rules: [operate], requires: ["view"] },
    edit: { title: "Edit", description: "d", level: "edit", rules: [manage], requires: ["respond"] },
    pages: { title: "Pages", description: "d", level: "view", rules: [pageRead], publicSafe: true },
  },
});
const registry = Object.values(caps);
const known = new Set(["blog.post.read", "blog.post.operate", "blog.post.manage", "blog.page.read", "x.y.read"]);

const validate = (draft: Parameters<typeof validateRoleDraft>[0]["draft"], extra = {}) =>
  validateRoleDraft({ draft, registry, knownRuleIds: known, ...extra });

describe("roleKindOf", () => {
  it("classifies presets, anonymous and custom roles", () => {
    expect(roleKindOf({ roleId: "viewer" })).toBe("preset");
    expect(roleKindOf({ roleId: "admin" })).toBe("preset");
    expect(roleKindOf({ roleId: "anonymous" })).toBe("anonymous");
    expect(roleKindOf({ roleId: "anything-else" })).toBe("custom");
  });
});

describe("resolveRoleCapabilities", () => {
  it("applies the base preset, additions and removals, then the requires closure", () => {
    const resolved = resolveRoleCapabilities({
      draft: { basePreset: "viewer", added: ["blog.edit"], removed: [] },
      registry,
    });
    expect(resolved.effectiveCapabilityIds).toEqual(
      ["blog.edit", "blog.pages", "blog.respond", "blog.view"],
    );
  });

  it("keeps a removed capability that a kept one requires", () => {
    const resolved = resolveRoleCapabilities({
      draft: { basePreset: "none", added: ["blog.respond"], removed: ["blog.view"] },
      registry,
    });
    expect(resolved.effectiveCapabilityIds).toContain("blog.view");
    expect(resolved.forcedByRequires.map((f) => f.capabilityId)).toEqual(["blog.view"]);
  });
});

describe("effectiveRulesForRole", () => {
  it("unions capability rules with extra rules", () => {
    const rules = effectiveRulesForRole({
      draft: { basePreset: "none", added: ["blog.respond"], removed: [] },
      extraRules: ["x.y.read"],
      registry,
    });
    expect(rules).toEqual(["blog.post.operate", "blog.post.read", "x.y.read"]);
  });
});

describe("validateRoleDraft", () => {
  it("accepts a valid draft", () => {
    expect(validate({ kind: "custom", basePreset: "viewer", added: ["blog.respond"], removed: [], extraRules: ["x.y.read"] })).toEqual([]);
  });

  it("reports every issue at once with a path and a fix", () => {
    const issues = validate({
      kind: "custom",
      basePreset: "none",
      added: ["nope.cap", "blog.respond"],
      removed: ["blog.view", "blog.respond"],
      extraRules: ["unknown.rule.read"],
    });
    const codes = issues.map((issue) => issue.code);
    expect(codes).toContain("unknown-capability");
    expect(codes).toContain("capability-added-and-removed");
    expect(codes).toContain("unknown-rule");
    for (const issue of issues) {
      expect(issue.path).not.toBe("");
      expect(issue.fix).not.toBe("");
    }
  });

  it("reports a removal that a kept capability requires", () => {
    const issues = validate({ kind: "custom", basePreset: "none", added: ["blog.edit"], removed: ["blog.view"], extraRules: [] });
    expect(issues.map((issue) => issue.code)).toContain("removed-but-required");
  });

  it("rejects non-public-safe capabilities and a base preset on Anonymous", () => {
    const issues = validate({ kind: "anonymous", basePreset: "viewer", added: ["blog.view", "blog.pages"], removed: [], extraRules: [] });
    const codes = issues.map((issue) => issue.code);
    expect(codes).toContain("not-public-safe");
    expect(codes).toContain("anonymous-base-preset");
    expect(issues.some((i) => i.path.includes("blog.pages"))).toBe(false);
  });

  it("flags only NEW inert public rules on Anonymous", () => {
    const draft = { kind: "anonymous" as const, basePreset: "none" as const, added: [], removed: [], extraRules: ["x.y.read", "blog.page.read"] };
    const options = { anonymousUsableRuleIds: new Set(["blog.page.read"]) };
    expect(validate(draft, options).map((i) => i.code)).toContain("inert-public-rule");
    expect(validate(draft, { ...options, existingExtraRules: ["x.y.read"] })).toEqual([]);
  });
});

describe("grants of a plugin that is not loaded", () => {
  const draft = {
    kind: "custom" as const,
    basePreset: "viewer" as const,
    added: ["gone.edit", "blog.edit"],
    removed: ["gone.view"],
    extraRules: ["gone.thing.manage", "x.y.read"],
  };
  const stored = {
    existingExtraRules: ["gone.thing.manage"],
    existingCapabilities: { added: ["gone.edit"], removed: ["gone.view"] },
  };

  it("do not block another change to the role that holds them", () => {
    expect(validate(draft, stored)).toEqual([]);
  });

  it("cannot be added to a role that does not hold them", () => {
    expect(validate(draft).map((issue) => issue.path)).toEqual([
      "addedCapabilities.0",
      "removedCapabilities.0",
      "extraRules.0",
    ]);
    const other = { ...draft, extraRules: ["gone.thing.manage", "gone.other.manage"] };
    expect(validate(other, stored).map((issue) => issue.path)).toEqual(["extraRules.1"]);
  });

  it("cannot turn from taken away into given", () => {
    const flipped = { ...draft, added: ["gone.view"], removed: [] };
    expect(validate(flipped, stored).map((issue) => issue.path)).toEqual(["addedCapabilities.0"]);
  });
});

describe("normalizeRoleCapabilityDraft", () => {
  it("keeps unknown ids and drops base-preset duplicates and no-op removals", () => {
    const normalized = normalizeRoleCapabilityDraft({
      draft: { basePreset: "viewer", added: ["blog.view", "blog.edit", "gone.edit"], removed: ["blog.edit", "blog.view", "gone.view"] },
      registry,
    });
    expect(normalized.added).toEqual(["blog.edit", "gone.edit"]);
    expect(normalized.removed).toEqual(["blog.view", "gone.view"]);
  });
});

describe("diffRoleAccess and holdsCapability", () => {
  it("lists gained and lost capabilities and flags admin-level gains", () => {
    const diff = diffRoleAccess({
      before: { effectiveCapabilityIds: ["blog.view"], rules: ["blog.post.read"] },
      after: { effectiveCapabilityIds: ["blog.respond", "blog.view"], rules: ["blog.post.operate", "blog.post.read"] },
      registry,
    });
    expect(diff.gainedCapabilities).toEqual(["blog.respond"]);
    expect(diff.lostCapabilities).toEqual([]);
    expect(diff.gainedRules).toEqual(["blog.post.operate"]);
    expect(diff.adminLevelGained).toEqual([]);
  });

  it("holds a capability only with every rule of its closure", () => {
    expect(holdsCapability({ held: ["blog.post.read"], capabilityId: "blog.respond", registry })).toBe(false);
    expect(holdsCapability({ held: ["blog.post.operate"], capabilityId: "blog.respond", registry })).toBe(true);
    expect(holdsCapability({ held: ["*"], capabilityId: "blog.edit", registry })).toBe(true);
  });
});

describe("guest presets", () => {
  it("are unique and every one validates against a registry that has the ids", () => {
    const ids = GUEST_ACCESS_PRESETS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(GUEST_ACCESS_PRESETS.length).toBeGreaterThan(0);
  });

  it("reports unknown and non-public-safe capabilities", () => {
    const issues = validateGuestPresets({
      registry,
      presets: [{ id: "p", title: "P", description: "d", capabilityIds: ["blog.view", "nope.cap", "blog.pages"], extraRules: [] }],
    });
    expect(issues.length).toBe(2);
  });

  it("reports an extra rule that belongs to no public-safe capability", () => {
    const preset = { id: "p", title: "P", description: "d", capabilityIds: ["blog.pages"] };
    const issuesOf = (extraRules: string[]) =>
      validateGuestPresets({ registry, presets: [{ ...preset, extraRules }] });
    expect(issuesOf(["blog.page.read"])).toEqual([]);
    expect(issuesOf(["blog.post.read"])).toHaveLength(1);
    expect(issuesOf(["nope.rule.read"])).toHaveLength(1);
  });
});

describe("describeRuleAccess", () => {
  it("names a capability by its own rules, whatever else it requires", () => {
    const opened = describeRuleAccess({ rules: ["blog.page.read", "other.thing.read"], registry });
    expect(opened).toEqual({ capabilityIds: ["blog.pages"], otherRules: ["other.thing.read"] });
    expect(describeRuleAccess({ rules: [], registry })).toEqual({ capabilityIds: [], otherRules: [] });
  });

  it("counts a higher level as the lower one", () => {
    expect(describeRuleAccess({ rules: ["blog.post.operate"], registry }).capabilityIds).toEqual(
      expect.arrayContaining(["blog.view", "blog.respond"]),
    );
    expect(grantSameAccess({ a: ["blog.post.operate"], b: ["blog.post.operate", "blog.post.read"] })).toBe(true);
    expect(grantSameAccess({ a: ["blog.post.operate"], b: ["blog.post.read"] })).toBe(false);
  });
});
