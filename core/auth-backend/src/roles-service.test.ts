import { describe, it, expect } from "bun:test";
import { defineAccessRule, defineCapabilities, testPluginMetadata } from "@checkstack/common";
import {
  assertCallerMayGrant,
  assertValidDraft,
  buildCapabilityCatalog,
  describeRole,
  previewRoleChange,
  validateDefinitionDraft,
} from "./roles-service";
import type { RoleRecord, RoleRepository } from "./role-repository";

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
    admin: { title: "Admin posts", description: "d", level: "admin", rules: [manage], requires: ["edit"] },
    pages: { title: "Pages", description: "d", level: "view", rules: [pageRead], publicSafe: true },
  },
});
const registry = Object.values(caps);
const accessRules = [
  { id: "blog.post.read" },
  { id: "blog.post.operate" },
  { id: "blog.post.manage" },
  { id: "blog.page.read", anonymousUsable: true },
];

const ops: RoleRecord = {
  id: "ops",
  name: "Ops",
  description: null,
  isSystem: false,
  basePreset: "viewer",
  added: ["blog.respond"],
  removed: [],
  extraRules: [],
};
const anonymous: RoleRecord = { ...ops, id: "anonymous", name: "Anonymous", isSystem: true, basePreset: "none", added: [] };

const repository = (roles: RoleRecord[]): RoleRepository => ({
  listRoles: async () => roles,
  getRole: async ({ roleId }) => roles.find((role) => role.id === roleId),
  countMembers: async () => ({ users: 3, applications: 1 }),
});

describe("buildCapabilityCatalog", () => {
  it("groups the registry by plugin and lists presets and guest presets", () => {
    const catalog = buildCapabilityCatalog({ registry });
    expect(catalog.groups.map((group) => group.title)).toEqual(["Test blog"]);
    expect(catalog.groups[0].capabilities).toHaveLength(5);
    expect(catalog.presets.map((preset) => preset.id)).toContain("viewer");
    expect(catalog.guestPresets.length).toBeGreaterThan(0);
  });

  it("titles a group with the plugin's display title, never a title-cased plugin id", () => {
    const catalog = buildCapabilityCatalog({
      registry: registry.map((c) => ({ ...c, pluginTitle: "Blog posts" })),
    });
    expect(catalog.groups[0].title).toBe("Blog posts");
  });

  it("lists capabilities of several plugins under the group they name", () => {
    const define = (pluginId: string) =>
      Object.values(
        defineCapabilities({
          plugin: testPluginMetadata({ pluginId }),
          capabilities: {
            manage: { title: "Manage it", description: "d", level: "admin", rules: [manage], group: "Platform" },
          },
        }),
      );
    const catalog = buildCapabilityCatalog({
      registry: [...registry, ...define("queue"), ...define("cache")],
    });
    const platform = catalog.groups.find((group) => group.title === "Platform");
    expect(platform?.capabilities.map((capability) => capability.id)).toEqual(["queue.manage", "cache.manage"]);
    expect(catalog.groups).toHaveLength(2);
  });
});

describe("describeRole", () => {
  it("computes a preset live from the registry", () => {
    const viewer = describeRole({
      record: { ...ops, id: "viewer", name: "x", isSystem: true, added: [] },
      registry,
      allRuleIds: accessRules.map((r) => r.id),
    });
    expect(viewer.kind).toBe("preset");
    expect(viewer.accessRules).toContain("blog.post.read");
    expect(viewer.accessRules).not.toContain("blog.post.manage");
  });

  it("exposes a custom role's definition and effective capabilities", () => {
    const dto = describeRole({ record: ops, registry, allRuleIds: [] });
    expect(dto.kind).toBe("custom");
    expect(dto.capabilities.added).toEqual(["blog.respond"]);
    expect(dto.capabilities.effective).toContain("blog.view");
    expect(dto.accessRules).toContain("blog.post.operate");
  });
});

describe("previewRoleChange", () => {
  it("returns every issue at once for an invalid draft", async () => {
    const result = await previewRoleChange({
      input: { name: "Bad", addedCapabilities: ["nope.cap"], extraRules: ["nope.rule.read"] },
      repository: repository([ops]),
      registry,
      accessRules,
    });
    expect(result.valid).toBe(false);
    expect(result.issues.map((issue) => issue.code).toSorted()).toEqual(["unknown-capability", "unknown-rule"]);
  });

  it("previews a change with a diff, affected principals and an admin warning", async () => {
    const result = await previewRoleChange({
      input: { roleId: "ops", addedCapabilities: ["blog.respond", "blog.admin"] },
      repository: repository([ops]),
      registry,
      accessRules,
    });
    expect(result.valid).toBe(true);
    expect(result.diff.gainedCapabilities).toContain("blog.admin");
    expect(result.diff.adminLevelGained).toEqual(["blog.admin"]);
    expect(result.affected).toEqual({ users: 3, applications: 1, guests: false });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/^This role can change settings for everyone: Test blog\.$/);
  });

  it("lets a role change that holds grants of a plugin that is not loaded", async () => {
    const holder: RoleRecord = {
      ...ops,
      added: ["gone.edit"],
      removed: ["gone.view"],
      extraRules: ["gone.thing.manage"],
    };
    const preview = (input: { addedCapabilities: string[]; extraRules?: string[] }) =>
      previewRoleChange({
        input: { roleId: "ops", ...input },
        repository: repository([holder]),
        registry,
        accessRules,
      });
    const kept = await preview({ addedCapabilities: ["gone.edit", "blog.respond"] });
    expect(kept.issues).toEqual([]);
    expect(kept.diff.gainedCapabilities).toEqual(["blog.respond"]);
    expect(kept.diff.lostRules).toEqual([]);

    const widened = await preview({
      addedCapabilities: ["gone.edit", "gone.admin"],
      extraRules: ["gone.thing.manage", "gone.other.manage"],
    });
    expect(widened.issues.map((issue) => issue.path)).toEqual([
      "addedCapabilities.1",
      "extraRules.1",
    ]);
  });

  it("rejects presets and unknown roles", async () => {
    const preset = await previewRoleChange({
      input: { roleId: "viewer" },
      repository: repository([{ ...ops, id: "viewer" }]),
      registry,
      accessRules,
    });
    expect(preset.issues[0].code).toBe("read-only-role");
    const missing = await previewRoleChange({
      input: { roleId: "ghost" },
      repository: repository([]),
      registry,
      accessRules,
    });
    expect(missing.issues[0].code).toBe("unknown-role");
  });

  it("names what raw rules open: a default taken away is lost, one kept is not gained", async () => {
    const preview = (input: { addedCapabilities?: string[]; extraRules?: string[] }) =>
      previewRoleChange({
        input: { roleId: "anonymous", ...input },
        repository: repository([{ ...anonymous, extraRules: ["blog.page.read"] }]),
        registry,
        accessRules,
      });
    const nothing = await preview({ addedCapabilities: [], extraRules: [] });
    expect(nothing.diff.lostCapabilities).toEqual(["blog.pages"]);
    expect(nothing.summary).toContain("loses 1 permission (Pages)");
    expect(nothing.valid).toBe(true);

    const same = await preview({ addedCapabilities: ["blog.pages"], extraRules: [] });
    expect(same.diff.gainedCapabilities).toEqual([]);
    expect(same.diff.lostRules).toEqual([]);
  });

  it("flags guests as affected and rejects non-public-safe capabilities for Anonymous", async () => {
    const result = await previewRoleChange({
      input: { roleId: "anonymous", addedCapabilities: ["blog.view"] },
      repository: repository([anonymous]),
      registry,
      accessRules,
    });
    expect(result.affected.guests).toBe(true);
    expect(result.issues.map((issue) => issue.code)).toContain("not-public-safe");
  });
});

describe("assertCallerMayGrant", () => {
  const empty = { basePreset: "none" as const, added: [], removed: [], extraRules: [] };
  const caller = (accessRulesHeld: string[]) =>
    ({ type: "user", id: "u", accessRules: accessRulesHeld, roles: [] }) as never;

  it("lets an admin and a service grant anything", () => {
    const after = { ...empty, added: ["blog.admin"] };
    expect(() => assertCallerMayGrant({ caller: caller(["*"]), before: empty, after, registry })).not.toThrow();
    expect(() => assertCallerMayGrant({ caller: { type: "service", pluginId: "x" } as never, before: empty, after, registry })).not.toThrow();
  });

  it("blocks granting a capability the caller does not hold", () => {
    expect(() =>
      assertCallerMayGrant({ caller: caller(["blog.post.read"]), before: empty, after: { ...empty, added: ["blog.respond"] }, registry }),
    ).toThrow("cannot grant");
  });

  it("allows granting what the caller holds and keeping existing access", () => {
    expect(() =>
      assertCallerMayGrant({ caller: caller(["blog.post.operate"]), before: empty, after: { ...empty, added: ["blog.respond"] }, registry }),
    ).not.toThrow();
    const current = { ...empty, added: ["blog.edit"] };
    expect(() => assertCallerMayGrant({ caller: caller([]), before: current, after: current, registry })).not.toThrow();
  });

  it("blocks granting a raw rule the caller lacks", () => {
    expect(() =>
      assertCallerMayGrant({ caller: caller(["blog.post.read"]), before: empty, after: { ...empty, extraRules: ["blog.post.manage"] }, registry }),
    ).toThrow("blog.post.manage");
  });
});

describe("assertValidDraft", () => {
  it("throws BAD_REQUEST listing all issues", () => {
    const issues = validateDefinitionDraft({
      kind: "custom",
      draft: { basePreset: "none", added: ["nope"], removed: [], extraRules: ["nope.rule"] },
      registry,
      accessRules,
      current: undefined,
    });
    expect(() => assertValidDraft({ issues })).toThrow("addedCapabilities.0");
    expect(() => assertValidDraft({ issues: [] })).not.toThrow();
  });
});
