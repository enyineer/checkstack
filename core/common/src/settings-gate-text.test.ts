import { describe, expect, it } from "bun:test";
import { defineAccessRule, defineResource } from "./access-utils";
import type { InstanceAccess } from "./access-utils";
import type { ProcedureWithMeta } from "./procedure-gate";
import {
  describeAccessRuleAction,
  describeWhoCanChange,
} from "./settings-gate-text";
import type { ProcedureMetadata } from "./types";

const secretAccess = defineResource({ plugin: { pluginId: "secrets" }, id: "secret", label: "Secret", labelPlural: "Secrets", levels: { read: { description: "read" }, manage: { description: "manage" } } }).rules;
const queueAccess = {
  read: defineAccessRule({ plugin: { pluginId: "queue" }, label: "Setting", labelPlural: "Settings", resource: "settings", level: "read", description: "read" }),
  manage: defineAccessRule({ plugin: { pluginId: "queue" }, label: "Setting", labelPlural: "Settings", resource: "settings", level: "manage", description: "manage" }),
};

function procedure({
  access,
  instanceAccess,
}: {
  access: ProcedureMetadata["access"];
  instanceAccess?: InstanceAccess;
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
      describeWhoCanChange({ gate: { anyRule: [queueAccess.manage] } }),
    ).toBe("Only people who can manage settings can change this. Ask an admin.");
  });

  it("adds the owning team when a team capability also admits someone", () => {
    expect(
      describeWhoCanChange({
        gate: {
          any: [
            { anyRule: [secretAccess.manage] },
            {
              procedure: procedure({
                access: [secretAccess.manage],
                instanceAccess: { by: "type" },
              }),
            },
          ],
        },
      }),
    ).toBe(
      "Only people who can manage secrets can change this. Ask an admin or the team that owns it.",
    );
  });

  it("derives a procedure gate: global mode asks an admin, team-scoped mode names the team", () => {
    expect(
      describeWhoCanChange({
        gate: {
          procedure: procedure({
            access: [secretAccess.manage],
            instanceAccess: { by: "global" },
          }),
        },
      }),
    ).toBe("Only people who can manage secrets can change this. Ask an admin.");
    expect(
      describeWhoCanChange({
        gate: {
          procedure: procedure({
            access: [secretAccess.manage],
            instanceAccess: { by: "id", idParam: "id" },
          }),
        },
      }),
    ).toBe(
      "Only people who can manage secrets can change this. Ask an admin or the team that owns it.",
    );
  });

  it("merges distinct actions across sections and de-duplicates", () => {
    expect(
      describeWhoCanChange({
        gate: {
          any: [
            { anyRule: [queueAccess.manage] },
            { anyRule: [queueAccess.manage] },
            { anyRule: [secretAccess.manage] },
          ],
        },
      }),
    ).toBe(
      "Only people who can manage settings or secrets can change this. Ask an admin.",
    );
  });

  it("describes a team-manager gate", () => {
    expect(describeWhoCanChange({ gate: { managesAnyTeam: true } })).toBe(
      "Only team managers can change this. Ask an admin or the team that owns it.",
    );
  });

  it("falls back to administrators when no rule is derivable", () => {
    expect(describeWhoCanChange({ gate: { signedIn: true } })).toBe(
      "Only administrators can change this. Ask an admin.",
    );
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
    defineAccessRule({ plugin: { pluginId: "auth" }, label: resource, labelPlural: `${resource}s`, resource: resource, level: level, description: resource });

  it("groups several nouns under one verb", () => {
    expect(
      describeWhoCanChange({
        gate: {
          anyRule: [
            rule("team", "manage"),
            rule("user", "manage"),
            rule("role", "manage"),
            rule("application", "manage"),
          ],
        },
      }),
    ).toBe(
      "Only people who can manage teams, users, roles or applications can change this. Ask an admin.",
    );
  });

  it("keeps only the lower level when a noun is admitted at two levels", () => {
    expect(
      describeWhoCanChange({
        gate: {
          anyRule: [rule("provider", "operate"), rule("provider", "manage")],
        },
      }),
    ).toBe("Only people who can operate providers can change this. Ask an admin.");
  });

  it("adds team managers as a separate clause", () => {
    expect(
      describeWhoCanChange({
        gate: {
          any: [{ anyRule: [rule("team", "manage")] }, { managesAnyTeam: true }],
        },
      }),
    ).toBe(
      "Only people who can manage teams, or who manage a team, can change this. Ask an admin or the team that owns it.",
    );
  });
});
