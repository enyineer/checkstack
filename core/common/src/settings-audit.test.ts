import { describe, expect, it } from "bun:test";
import { accessPair, resourceType } from "./access-utils";
import type { ProcedureWithMeta } from "./procedure-gate";
import {
  auditSettingsCapabilities,
  defineSettingsPage,
  isSettingsPageDescriptor,
  type SettingsGate,
} from "./settings";

const secretAccess = accessPair(
  "secret",
  { read: { description: "read" }, manage: { description: "manage" } },
  { pluginId: "secrets" },
);
const SECRET_TYPE = resourceType({ pluginId: "secrets" }, "secret");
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
            objectType: resourceType({ pluginId: "other" }, "thing"),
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
