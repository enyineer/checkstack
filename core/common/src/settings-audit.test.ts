import { describe, expect, it } from "bun:test";
import { defineResource } from "./access-utils";
import type { ProcedureWithMeta } from "./procedure-gate";
import {
  auditSettingsCapabilities,
  auditSettingsChangeGates,
  defineSettingsSection,
  defineSettingsPage,
  isSettingsPageDescriptor,
  type SettingsGate,
} from "./settings";

const secretAccess = defineResource({ pluginId: "secrets" }, "secret", { label: "Secret", levels: { read: { description: "read" }, manage: { description: "manage" } } }).rules;
const SECRET_TYPE = defineResource({ pluginId: "secrets" }, "secret", { label: "Secret", levels: { read: { description: "read" }, manage: { description: "manage" } } }).type;
const teamScopable = new Set(["secrets.secret"]);

const manageProcedure: ProcedureWithMeta = {
  "~orpc": {
    meta: {
      userType: "authenticated",
      operationType: "query",
      access: [secretAccess.manage],
    },
  },
};

function page(gate: SettingsGate) {
  return defineSettingsPage({
    pluginId: "secrets",
    id: "secrets",
    group: "organization",
    label: "Secrets",
    description: "d",
    iconName: "KeyRound",
    sections: [{ id: "list", label: "List", gate }],
  });
}

describe("auditSettingsCapabilities", () => {
  it("flags a manage gate on a team-scopable type without a team capability", () => {
    const gaps = auditSettingsCapabilities({
      pages: [page({ accessRule: secretAccess.manage })],
      teamScopableTypes: teamScopable,
    });
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ kind: "missing", sectionId: "list" });
  });

  it("accepts a matching manageCapability or a procedure gate", () => {
    expect(
      auditSettingsCapabilities({
        pages: [
          page({
            accessRule: secretAccess.manage,
            manageCapability: { objectType: SECRET_TYPE },
          }),
          page({ accessRule: secretAccess.manage, procedure: manageProcedure }),
        ],
        teamScopableTypes: teamScopable,
      }),
    ).toEqual([]);
  });

  it("flags a manageCapability naming another type", () => {
    const gaps = auditSettingsCapabilities({
      pages: [
        page({
          accessRule: secretAccess.manage,
          manageCapability: {
            objectType: defineResource({ pluginId: "other" }, "thing", { label: "Thing", levels: { read: { description: "read" }, manage: { description: "manage" } } }).type,
          },
        }),
      ],
      teamScopableTypes: teamScopable,
    });
    expect(gaps.map((g) => g.kind)).toEqual(["mismatch"]);
  });

  it("ignores read rules and types the backend does not team-scope", () => {
    expect(
      auditSettingsCapabilities({
        pages: [page({ accessRule: secretAccess.read })],
        teamScopableTypes: teamScopable,
      }),
    ).toEqual([]);
    expect(
      auditSettingsCapabilities({
        pages: [page({ accessRule: secretAccess.manage })],
        teamScopableTypes: new Set(),
      }),
    ).toEqual([]);
  });

  it("recognises descriptor exports", () => {
    expect(isSettingsPageDescriptor(page({ requiresAuth: true }))).toBe(true);
    expect(isSettingsPageDescriptor({ id: "x" })).toBe(false);
  });
});


describe("auditSettingsChangeGates", () => {
  const readProcedure: ProcedureWithMeta = {
    "~orpc": {
      meta: {
        userType: "authenticated",
        operationType: "query",
        access: [secretAccess.read],
      },
    },
  };
  const openProcedure: ProcedureWithMeta = {
    "~orpc": {
      meta: { userType: "authenticated", operationType: "query", access: [] },
    },
  };

  function pageIn(group: "personal" | "organization" | "platform", gate: SettingsGate) {
    return defineSettingsPage({
      pluginId: "secrets",
      id: "secrets",
      group,
      label: "Secrets",
      description: "d",
      iconName: "KeyRound",
      sections: [{ id: "list", label: "List", gate }],
    });
  }

  it("flags read-level, member-level and open gates on Organization and Platform pages", () => {
    for (const gate of [
      { accessRule: secretAccess.read },
      { anyAccessRule: [secretAccess.read, secretAccess.manage] },
      { procedure: readProcedure },
      { procedure: openProcedure },
      { inAnyTeam: true },
      { requiresAuth: true },
      { anonymous: true },
    ] satisfies SettingsGate[]) {
      expect(
        auditSettingsChangeGates({ pages: [pageIn("organization", gate)] }),
      ).not.toHaveLength(0);
      expect(
        auditSettingsChangeGates({ pages: [pageIn("platform", gate)] }),
      ).not.toHaveLength(0);
    }
  });

  it("accepts manage-level rules, write procedures and team capabilities", () => {
    for (const gate of [
      { accessRule: secretAccess.manage },
      { accessRule: secretAccess.manage, manageCapability: { objectType: SECRET_TYPE } },
      { procedure: manageProcedure },
      { managesAnyTeam: true },
    ] satisfies SettingsGate[]) {
      expect(
        auditSettingsChangeGates({ pages: [pageIn("organization", gate)] }),
      ).toEqual([]);
    }
  });

  it("leaves Personal pages alone (they are reference or self-service)", () => {
    expect(
      auditSettingsChangeGates({
        pages: [pageIn("personal", { requiresAuth: true })],
      }),
    ).toEqual([]);
  });

  it("audits a contributed section against the group of its target page", () => {
    const contribution = defineSettingsSection({
      pageId: "secrets",
      pluginId: "cache",
      section: { id: "cache", label: "Cache", gate: { accessRule: secretAccess.read } },
    });
    expect(
      auditSettingsChangeGates({
        pages: [pageIn("platform", { accessRule: secretAccess.manage })],
        contributions: [contribution],
      }),
    ).toHaveLength(1);
    expect(
      auditSettingsChangeGates({
        pages: [pageIn("personal", { requiresAuth: true })],
        contributions: [contribution],
      }),
    ).toEqual([]);
  });
});
