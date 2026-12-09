import { describe, expect, it } from "bun:test";
import { accessPair, resourceType } from "./access-utils";
import type { InstanceAccessConfig } from "./access-utils";
import type { ProcedureWithMeta } from "./procedure-gate";
import {
  describeAccessRuleAction,
  describeWhoCanChange,
  describeWhoCanChangeRoute,
} from "./settings-gate-text";
import type { ProcedureMetadata } from "./types";

const secretAccess = accessPair(
  "secret",
  { read: { description: "read" }, manage: { description: "manage" } },
  { pluginId: "secrets", label: "Secret" },
);
const queueAccess = accessPair(
  "settings",
  { read: { description: "read" }, manage: { description: "manage" } },
  { pluginId: "queue" },
);
const SECRET_TYPE = resourceType({ pluginId: "secrets" }, "secret");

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
      "Only people who can manage settings or manage secrets can change this. Ask an admin.",
    );
  });

  it("describes a team-manager gate", () => {
    expect(describeWhoCanChange({ gates: [{ managesAnyTeam: true }] })).toBe(
      "Only people who can manage a team can change this. Ask an admin or the team that owns it.",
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
