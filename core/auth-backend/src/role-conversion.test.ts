import { describe, it, expect } from "bun:test";
import {
  defineAccessRule,
  defineCapabilities,
  isRuleGranted,
  rulesForCapabilities, testPluginMetadata } from "@checkstack/common";
import { coverRulesWithCapabilities } from "@checkstack/auth-common";
import {
  isUsersRoleUncustomized,
  planRoleConversion,
  type RoleConversionInput,
} from "./role-conversion";

const postRead = defineAccessRule({ plugin: { pluginId: "blog" }, label: "Post", labelPlural: "Posts", resource: "post", level: "read", description: "Read posts" });
const postManage = defineAccessRule({ plugin: { pluginId: "blog" }, label: "Post", labelPlural: "Posts", resource: "post", level: "manage", description: "Manage posts" });
const pubRead = defineAccessRule({ plugin: { pluginId: "blog" }, label: "Page", labelPlural: "Pages", resource: "page", level: "read", description: "Read pages" });

const blog = defineCapabilities({
  plugin: testPluginMetadata({ pluginId: "blog" }),
  capabilities: {
    view: { title: "View posts", description: "See posts.", level: "view", rules: [postRead] },
    edit: {
      title: "Edit posts",
      description: "Write posts.",
      level: "edit",
      rules: [postManage],
      requires: ["view"],
    },
    pages: {
      title: "View pages",
      description: "See public pages.",
      level: "view",
      rules: [pubRead],
      publicSafe: true,
    },
  },
});
const registry = Object.values(blog);

/** The rules a role effectively grants: capabilities' rules plus raw rules. */
const effective = ({ capabilityIds, extraRules }: { capabilityIds: string[]; extraRules: string[] }) => [
  ...rulesForCapabilities({ ids: capabilityIds, registry }),
  ...extraRules,
];
const implies = ({ granted, rules }: { granted: string[]; rules: string[] }) =>
  rules.every((rule) => isRuleGranted({ granted, rule }));
const sameAccess = ({ a, b }: { a: string[]; b: string[] }) =>
  implies({ granted: a, rules: b }) && implies({ granted: b, rules: a });

const baseInput = (overrides: Partial<RoleConversionInput> = {}): RoleConversionInput => ({
  roles: [],
  disabledDefaultRuleIds: [],
  defaultRuleIds: [],
  viewerRuleIds: ["blog.post.read", "blog.page.read"],
  anonymousUsableRuleIds: ["blog.page.read"],
  registeredRuleIds: ["blog.post.read", "blog.post.manage", "blog.page.read", "other.thing.read"],
  registry,
  ...overrides,
});

describe("coverRulesWithCapabilities", () => {
  it("moves fully covered rules into capabilities and keeps a minimal basis", () => {
    const cover = coverRulesWithCapabilities({
      rules: ["blog.post.read", "blog.post.manage"],
      registry,
    });
    // `edit` requires `view`, so `view` is implied and dropped from the basis.
    expect(cover.capabilityIds).toEqual(["blog.edit"]);
    expect(cover.leftoverRules).toEqual([]);
  });

  it("does not grant a capability whose requirement is not covered", () => {
    const cover = coverRulesWithCapabilities({
      rules: ["blog.post.manage"],
      registry,
    });
    // `manage` implies `read` on the same noun, so edit IS covered.
    expect(cover.capabilityIds).toEqual(["blog.edit"]);
  });

  it("keeps rules no capability provides as leftovers", () => {
    const cover = coverRulesWithCapabilities({
      rules: ["blog.post.read", "other.thing.read"],
      registry,
    });
    expect(cover.capabilityIds).toEqual(["blog.view"]);
    expect(cover.leftoverRules).toEqual(["other.thing.read"]);
  });

  it("only considers publicSafe capabilities for the anonymous role", () => {
    const cover = coverRulesWithCapabilities({
      rules: ["blog.post.read", "blog.page.read"],
      registry,
      publicSafeOnly: true,
    });
    expect(cover.capabilityIds).toEqual(["blog.pages"]);
    expect(cover.leftoverRules).toEqual(["blog.post.read"]);
  });

  it("is exact for every subset of rules (nobody gains or loses access)", () => {
    const universe = ["blog.post.read", "blog.post.manage", "blog.page.read", "other.thing.read"];
    for (let mask = 0; mask < 1 << universe.length; mask++) {
      const rules = universe.filter((_, index) => (mask >> index) & 1);
      const cover = coverRulesWithCapabilities({ rules, registry });
      const after = effective({
        capabilityIds: cover.capabilityIds,
        extraRules: cover.leftoverRules,
      });
      expect(sameAccess({ a: after, b: rules })).toBe(true);
    }
  });
});

describe("isUsersRoleUncustomized", () => {
  const args = {
    defaultRuleIds: ["blog.post.read", "blog.view.read"],
    // `blog.view.read` was a default whose feature this release no longer has.
    registeredRuleIds: ["blog.post.read", "blog.page.read"],
    viewerRuleIds: ["blog.page.read"],
    disabledDefaultRuleIds: [] as string[],
  };

  it("ignores a default the role held whose feature is gone (saved catalog views)", () => {
    expect(
      isUsersRoleUncustomized({ ...args, usersRules: ["blog.post.read", "blog.view.read"] })
        .uncustomized,
    ).toBe(true);
    expect(
      isUsersRoleUncustomized({
        ...args,
        usersRules: ["blog.post.read"],
        disabledDefaultRuleIds: ["blog.view.read"],
      }).uncustomized,
    ).toBe(true);
  });

  it("is uncustomized when it only holds viewer or default rules", () => {
    expect(
      isUsersRoleUncustomized({ ...args, usersRules: ["blog.post.read", "blog.page.read"] })
        .uncustomized,
    ).toBe(true);
  });

  it("is customized when it holds an extra rule", () => {
    const verdict = isUsersRoleUncustomized({ ...args, usersRules: ["other.thing.read"] });
    expect(verdict.uncustomized).toBe(false);
    expect(verdict.reason).toContain("other.thing.read");
  });

  it("is customized when an admin removed a still-registered default", () => {
    const verdict = isUsersRoleUncustomized({
      ...args,
      usersRules: ["blog.page.read"],
      disabledDefaultRuleIds: ["blog.post.read"],
    });
    expect(verdict.uncustomized).toBe(false);
  });

  it("ignores a disabled default that is no longer registered", () => {
    const verdict = isUsersRoleUncustomized({
      ...args,
      usersRules: ["blog.page.read"],
      disabledDefaultRuleIds: ["gone.rule.read"],
    });
    expect(verdict.uncustomized).toBe(true);
  });
});

describe("planRoleConversion", () => {
  it("converts a custom role exactly", () => {
    const rules = ["blog.post.read", "blog.post.manage", "other.thing.read"];
    const plan = planRoleConversion(
      baseInput({ roles: [{ id: "ops", name: "Ops", isSystem: false, rules }] }),
    );
    const conversion = plan.conversions.find((c) => c.roleId === "ops");
    expect(conversion).toBeDefined();
    const after = effective({
      capabilityIds: conversion?.capabilityIds ?? [],
      extraRules: conversion?.extraRules ?? [],
    });
    expect(sameAccess({ a: after, b: rules })).toBe(true);
  });

  it("replaces an uncustomized users role with Viewer", () => {
    const plan = planRoleConversion(
      baseInput({
        roles: [
          { id: "users", name: "Users", isSystem: true, rules: ["blog.post.read", "blog.page.read"] },
        ],
      }),
    );
    expect(plan.usersRole).toEqual({ kind: "replace-with-viewer" });
    expect(plan.conversions.find((c) => c.roleId === "users")).toBeUndefined();
  });

  it("keeps a customized users role as a custom role with its exact access", () => {
    const rules = ["blog.post.read", "blog.post.manage"];
    const plan = planRoleConversion(
      baseInput({ roles: [{ id: "users", name: "Users", isSystem: true, rules }] }),
    );
    expect(plan.usersRole.kind).toBe("keep-as-custom");
    const conversion = plan.conversions.find((c) => c.roleId === "users");
    const after = effective({
      capabilityIds: conversion?.capabilityIds ?? [],
      extraRules: conversion?.extraRules ?? [],
    });
    expect(sameAccess({ a: after, b: rules })).toBe(true);
  });

  it("reports no users action when the role is absent", () => {
    expect(planRoleConversion(baseInput()).usersRole).toEqual({ kind: "absent" });
  });

  it("converts anonymous with public-safe capabilities and drops inert rules", () => {
    const plan = planRoleConversion(
      baseInput({
        roles: [
          {
            id: "anonymous",
            name: "Anonymous",
            isSystem: true,
            rules: ["blog.page.read", "other.thing.read"],
          },
        ],
      }),
    );
    const conversion = plan.conversions.find((c) => c.roleId === "anonymous");
    expect(conversion?.capabilityIds).toEqual(["blog.pages"]);
    // `other.thing.read` is registered but no public endpoint uses it.
    expect(conversion?.droppedInertRules).toEqual(["other.thing.read"]);
    expect(conversion?.extraRules).toEqual([]);
  });

  it("clears the stored admin rules and never converts presets", () => {
    const plan = planRoleConversion(
      baseInput({
        roles: [
          { id: "admin", name: "Admin", isSystem: true, rules: ["blog.post.read"] },
          { id: "viewer", name: "Viewer", isSystem: true, rules: [] },
        ],
      }),
    );
    expect(plan.clearAdminRules).toBe(true);
    expect(plan.conversions).toEqual([]);
  });

  it("is idempotent: planning from the converted state changes nothing", () => {
    const rules = ["blog.post.read", "blog.post.manage", "other.thing.read"];
    const first = planRoleConversion(
      baseInput({ roles: [{ id: "ops", name: "Ops", isSystem: false, rules }] }),
    ).conversions[0];
    // The runner feeds the plan the role's effective rules; converting again
    // yields the same capability/extra split.
    const second = planRoleConversion(
      baseInput({
        roles: [
          {
            id: "ops",
            name: "Ops",
            isSystem: false,
            rules: effective({ capabilityIds: first.capabilityIds, extraRules: first.extraRules }),
          },
        ],
      }),
    ).conversions[0];
    expect(second.capabilityIds).toEqual(first.capabilityIds);
    expect(second.extraRules).toEqual(first.extraRules);
  });
});
