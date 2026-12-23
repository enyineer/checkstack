import { describe, expect, it } from "bun:test";
import { defineAccessRule, defineResource } from "./access-utils";
import type { InstanceAccess } from "./access-utils";
import type { ProcedureWithMeta } from "./procedure-gate";
import {
  describeAccessRuleAction,
  describeWhoCanOpen,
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

describe("describeWhoCanOpen", () => {
  it("names the manage rule for a global-rule gate and points at an admin", () => {
    expect(
      describeWhoCanOpen({ gate: { anyRule: [queueAccess.manage] } }),
    ).toEqual({
      reason: "You need the right to manage settings to open this page.",
      ask: "Ask an administrator.",
    });
  });

  it("adds the owning team when a team capability also admits someone", () => {
    expect(
      describeWhoCanOpen({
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
    ).toEqual(
      {
      reason: "You need the right to manage secrets to open this page.",
      ask: "Ask an administrator or the team that owns it.",
    },
    );
  });

  it("derives a procedure gate: global mode asks an admin, team-scoped mode names the team", () => {
    expect(
      describeWhoCanOpen({
        gate: {
          procedure: procedure({
            access: [secretAccess.manage],
            instanceAccess: { by: "global" },
          }),
        },
      }),
    ).toEqual({
      reason: "You need the right to manage secrets to open this page.",
      ask: "Ask an administrator.",
    });
    expect(
      describeWhoCanOpen({
        gate: {
          procedure: procedure({
            access: [secretAccess.manage],
            instanceAccess: { by: "id", idParam: "id" },
          }),
        },
      }),
    ).toEqual(
      {
      reason: "You need the right to manage secrets to open this page.",
      ask: "Ask an administrator or the team that owns it.",
    },
    );
  });

  it("merges distinct actions across sections and de-duplicates", () => {
    expect(
      describeWhoCanOpen({
        gate: {
          any: [
            { anyRule: [queueAccess.manage] },
            { anyRule: [queueAccess.manage] },
            { anyRule: [secretAccess.manage] },
          ],
        },
      }),
    ).toEqual(
      {
      reason: "You need the right to manage settings or secrets to open this page.",
      ask: "Ask an administrator.",
    },
    );
  });

  it("describes a team-manager gate", () => {
    expect(describeWhoCanOpen({ gate: { managesAnyTeam: true } })).toEqual(
      {
      reason: "You need to manage a team to open this page.",
      ask: "Ask an administrator or the team that owns it.",
    },
    );
  });

  it("asks a visitor to sign in when that is all the page needs", () => {
    expect(describeWhoCanOpen({ gate: { signedIn: true } })).toEqual(
      {
      reason: "You need to sign in to open this page.",
      ask: "Ask an administrator.",
    },
    );
  });
});

describe("describeWhoCanOpen without a right to name", () => {
  it("names a team for a page every team member may open", () => {
    expect(describeWhoCanOpen({ gate: { inAnyTeam: true } }).reason).toBe(
      "You need to be in a team to open this page.",
    );
  });

  it("falls back to administrators", () => {
    expect(describeWhoCanOpen({ gate: { any: [] } }).reason).toBe(
      "Only administrators can open this page.",
    );
  });
});

describe("describeAccessRuleAction", () => {
  it("uses the declared plural label, else the humanized resource", () => {
    expect(describeAccessRuleAction({ rule: secretAccess.manage })).toBe("manage secrets");
    expect(describeAccessRuleAction({ rule: queueAccess.read })).toBe("view settings");
  });
});

describe("describeWhoCanOpen wording", () => {
  const rule = (resource: string, level: "read" | "operate" | "manage") =>
    defineAccessRule({ plugin: { pluginId: "auth" }, label: resource, labelPlural: `${resource}s`, resource: resource, level: level, description: resource });

  it("groups several nouns under one verb", () => {
    expect(
      describeWhoCanOpen({
        gate: {
          anyRule: [
            rule("team", "manage"),
            rule("user", "manage"),
            rule("role", "manage"),
            rule("application", "manage"),
          ],
        },
      }),
    ).toEqual(
      {
      reason: "You need the right to manage teams, users, roles or applications to open this page.",
      ask: "Ask an administrator.",
    },
    );
  });

  it("keeps only the lower level when a noun is admitted at two levels", () => {
    expect(
      describeWhoCanOpen({
        gate: {
          anyRule: [rule("provider", "operate"), rule("provider", "manage")],
        },
      }),
    ).toEqual({
      reason: "You need the right to operate providers to open this page.",
      ask: "Ask an administrator.",
    });
  });

  it("adds team managers as a separate clause", () => {
    expect(
      describeWhoCanOpen({
        gate: {
          any: [{ anyRule: [rule("team", "manage")] }, { managesAnyTeam: true }],
        },
      }),
    ).toEqual(
      {
      reason: "You need the right to manage teams, or manage a team, to open this page.",
      ask: "Ask an administrator or the team that owns it.",
    },
    );
  });
});
