import { describe, expect, it } from "bun:test";
import { defineAccessRule, defineResource } from "./access-utils";
import type { InstanceAccessConfig } from "./access-utils";
import type { ProcedureWithMeta } from "./procedure-gate";
import {
  describeAccessRuleAction,
  describeWhoCanChange,
  describeWhoCanChangeRoute,
} from "./settings-gate-text";
import type { ProcedureMetadata } from "./types";

const secretAccess = defineResource({ pluginId: "secrets" }, "secret", { label: "Secret", levels: { read: { description: "read" }, manage: { description: "manage" } } }).rules;
const queueAccess = {
  read: defineAccessRule({ pluginId: "queue" }, { resource: "settings", level: "read", description: "read" }),
  manage: defineAccessRule({ pluginId: "queue" }, { resource: "settings", level: "manage", description: "manage" }),
};
const SECRET_TYPE = defineResource({ pluginId: "secrets" }, "secret", { label: "Secret", levels: { read: { description: "read" }, manage: { description: "manage" } } }).type;

function procedure({
  access,
  instanceAccess,
}: {
  access: ProcedureMetadata["access"];
  instanceAccess?: InstanceAccessConfig;
}): ProcedureWithMeta {
  return {
    "~orpc": {
      meta: { userType: "authenticated", operationType: "mutation", access, instanceAccess },
    },
  };
}

describe("describeWhoCanChange", () => {
  it("names the manage rule for a global-rule gate and points at an admin", () => {
    expect(
      describeWhoCanChange({ gates: [{ accessRule: queueAccess.manage }] }),
    ).toBe("Only people who can manage settings can change this. Ask an admin.");
  });

  it("adds the owning team when a team capability also admits someone", () => {
    expect(
      describeWhoCanChange({
        gates: [
          {
            accessRule: secretAccess.manage,
            manageCapability: { objectType: SECRET_TYPE },
          },
        ],
      }),
    ).toBe(
      "Only people who can manage secrets can change this. Ask an admin or the team that owns it.",
    );
  });

  it("derives a procedure gate: global mode asks an admin, team-scoped mode names the team", () => {
    expect(
      describeWhoCanChange({
        gates: [
          {
            procedure: procedure({
              access: [secretAccess.manage],
              instanceAccess: { global: true },
            }),
          },
        ],
      }),
    ).toBe("Only people who can manage secrets can change this. Ask an admin.");
    expect(
      describeWhoCanChange({
        gates: [
          {
            procedure: procedure({
              access: [secretAccess.manage],
              instanceAccess: { idParam: "id" },
            }),
          },
        ],
      }),
    ).toBe(
      "Only people who can manage secrets can change this. Ask an admin or the team that owns it.",
    );
  });

  it("merges distinct actions across sections and de-duplicates", () => {
    expect(
      describeWhoCanChange({
        gates: [
          { accessRule: queueAccess.manage },
          { accessRule: queueAccess.manage },
          { accessRule: secretAccess.manage },
        ],
      }),
    ).toBe(
      "Only people who can manage settings or secrets can change this. Ask an admin.",
    );
  });

  it("describes a team-manager gate", () => {
    expect(describeWhoCanChange({ gates: [{ managesAnyTeam: true }] })).toBe(
      "Only team managers can change this. Ask an admin or the team that owns it.",
    );
  });

  it("falls back to administrators when no rule is derivable", () => {
    expect(describeWhoCanChange({ gates: [{ requiresAuth: true }] })).toBe(
      "Only administrators can change this. Ask an admin.",
    );
  });
});

describe("describeWhoCanChangeRoute", () => {
  it("reads a route guard's rule and capability", () => {
    expect(
      describeWhoCanChangeRoute({
        accessRule: secretAccess.manage,
        manageCapability: { objectType: SECRET_TYPE },
      }),
    ).toContain("the team that owns it");
    expect(
      describeWhoCanChangeRoute({ accessRule: secretAccess.manage }),
    ).toBe("Only people who can manage secrets can change this. Ask an admin.");
  });
});

describe("describeAccessRuleAction", () => {
  it("uses the declared plural label, else the humanized resource", () => {
    expect(describeAccessRuleAction({ rule: secretAccess.manage })).toBe("manage secrets");
    expect(describeAccessRuleAction({ rule: queueAccess.read })).toBe("view settings");
  });
});

describe("describeWhoCanChange wording", () => {
  const rule = (resource: string, level: "read" | "operate" | "manage") =>
    defineAccessRule({ pluginId: "auth" }, { resource: resource, level: level, description: resource });

  it("groups several nouns under one verb", () => {
    expect(
      describeWhoCanChange({
        gates: [
          {
            anyAccessRule: [
              rule("team", "manage"),
              rule("user", "manage"),
              rule("role", "manage"),
              rule("application", "manage"),
            ],
          },
        ],
      }),
    ).toBe(
      "Only people who can manage teams, users, roles or applications can change this. Ask an admin.",
    );
  });

  it("keeps only the lower level when a noun is admitted at two levels", () => {
    expect(
      describeWhoCanChange({
        gates: [
          { accessRule: rule("provider", "operate") },
          { accessRule: rule("provider", "manage") },
        ],
      }),
    ).toBe("Only people who can operate providers can change this. Ask an admin.");
  });

  it("adds team managers as a separate clause", () => {
    expect(
      describeWhoCanChange({
        gates: [{ accessRule: rule("team", "manage"), managesAnyTeam: true }],
      }),
    ).toBe(
      "Only people who can manage teams, or who manage a team, can change this. Ask an admin or the team that owns it.",
    );
  });
});
