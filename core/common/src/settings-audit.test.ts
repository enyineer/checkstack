import { describe, expect, it } from "bun:test";
import { defineResource } from "./access-utils";
import type { Gate } from "./gate";
import { auditGateCapabilities } from "./gate-audit";
import type { ProcedureWithMeta } from "./procedure-gate";
import {
  auditSettingsCapabilities,
  auditSettingsChangeGates,
  defineSettingsSection,
  defineSettingsPage,
  isSettingsPageDescriptor,
} from "./settings";

const secretAccess = defineResource({ plugin: { pluginId: "secrets" }, id: "secret", label: "Secret", labelPlural: "Secrets", levels: { read: { description: "read" }, manage: { description: "manage" } } }).rules;
const teamScopable = new Set(["secrets.secret"]);

/** A write procedure the backend scopes by team (a `type` mode). */
const teamManageProcedure: ProcedureWithMeta = {
  "~orpc": {
    meta: {
      userType: "authenticated",
      operationType: "mutation",
      access: [secretAccess.manage],
      instanceAccess: { by: "type" },
    },
  },
};

/** A write procedure with no instance scoping: global rule holders only. */
const globalManageProcedure: ProcedureWithMeta = {
  "~orpc": {
    meta: {
      userType: "authenticated",
      operationType: "mutation",
      access: [secretAccess.manage],
    },
  },
};

function page(gate: Gate) {
  return defineSettingsPage({
    pluginId: "secrets",
    id: "secrets",
    group: "organization",
    label: "Secrets",
    description: "d",
    icon: "KeyRound",
    sections: [{ id: "list", label: "List", gate }],
  });
}

describe("auditSettingsCapabilities", () => {
  it("flags a manage rule gate on a team-scopable type without a team capability", () => {
    const gaps = auditSettingsCapabilities({
      pages: [page({ anyRule: [secretAccess.manage] })],
      teamScopableTypes: teamScopable,
    });
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ kind: "missing", sectionId: "list" });
  });

  it("accepts a team-scoped procedure gate, alone or beside the rule", () => {
    expect(
      auditSettingsCapabilities({
        pages: [
          page({ procedure: teamManageProcedure }),
          page({
            any: [
              { anyRule: [secretAccess.manage] },
              { procedure: teamManageProcedure },
            ],
          }),
        ],
        teamScopableTypes: teamScopable,
      }),
    ).toEqual([]);
  });

  it("does not count a global-mode procedure as a team capability", () => {
    const gaps = auditSettingsCapabilities({
      pages: [
        page({
          any: [
            { anyRule: [secretAccess.manage] },
            { procedure: globalManageProcedure },
          ],
        }),
      ],
      teamScopableTypes: teamScopable,
    });
    expect(gaps.map((g) => g.kind)).toEqual(["missing"]);
  });

  it("ignores read rules and types the backend does not team-scope", () => {
    expect(
      auditSettingsCapabilities({
        pages: [page({ anyRule: [secretAccess.read] })],
        teamScopableTypes: teamScopable,
      }),
    ).toEqual([]);
    expect(
      auditSettingsCapabilities({
        pages: [page({ anyRule: [secretAccess.manage] })],
        teamScopableTypes: new Set(),
      }),
    ).toEqual([]);
  });

  it("recognizes descriptor exports", () => {
    expect(isSettingsPageDescriptor(page({ signedIn: true }))).toBe(true);
    expect(isSettingsPageDescriptor({ id: "x" })).toBe(false);
  });
});

describe("auditGateCapabilities", () => {
  it("reports the rule and its type for a route gate too", () => {
    const gaps = auditGateCapabilities({
      gate: { anyRule: [secretAccess.manage] },
      teamScopableTypes: teamScopable,
      where: 'route "secrets.home"',
    });
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({
      rule: "secrets.secret.manage",
      type: "secrets.secret",
    });
    expect(gaps[0].message).toContain('route "secrets.home"');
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

  function pageIn(group: "personal" | "organization" | "platform", gate: Gate) {
    return defineSettingsPage({
      pluginId: "secrets",
      id: "secrets",
      group,
      label: "Secrets",
      description: "d",
      icon: "KeyRound",
      sections: [{ id: "list", label: "List", gate }],
    });
  }

  it("flags read-level, member-level and open gates on Organization and Platform pages", () => {
    for (const gate of [
      { anyRule: [secretAccess.read] },
      { anyRule: [secretAccess.read, secretAccess.manage] },
      { procedure: readProcedure },
      { procedure: openProcedure },
      { inAnyTeam: true },
      { signedIn: true },
      { public: true },
    ] satisfies Gate[]) {
      expect(
        auditSettingsChangeGates({ pages: [pageIn("organization", gate)] }),
      ).not.toHaveLength(0);
      expect(
        auditSettingsChangeGates({ pages: [pageIn("platform", gate)] }),
      ).not.toHaveLength(0);
    }
  });

  it("accepts manage-level rules, write procedures and team managers", () => {
    for (const gate of [
      { anyRule: [secretAccess.manage] },
      { procedure: teamManageProcedure },
      { managesAnyTeam: true },
    ] satisfies Gate[]) {
      expect(
        auditSettingsChangeGates({ pages: [pageIn("organization", gate)] }),
      ).toEqual([]);
    }
  });

  it("judges the gate by its structure: any needs every alternative, all needs one", () => {
    const flagged: Gate[] = [
      // One read alternative admits readers.
      { any: [{ anyRule: [secretAccess.read] }, { procedure: teamManageProcedure }] },
      { any: [{ signedIn: true }, { anyRule: [secretAccess.manage] }] },
      // No change-level clause in the conjunction.
      { all: [{ signedIn: true }, { anyRule: [secretAccess.read] }] },
    ];
    for (const gate of flagged) {
      expect(
        auditSettingsChangeGates({ pages: [pageIn("platform", gate)] }),
      ).not.toHaveLength(0);
    }
    const accepted: Gate[] = [
      // A change-level clause makes the conjunction change-level.
      { all: [{ signedIn: true }, { anyRule: [secretAccess.manage] }] },
      { all: [{ inAnyTeam: true }, { procedure: teamManageProcedure }] },
      { any: [{ anyRule: [secretAccess.manage] }, { managesAnyTeam: true }] },
    ];
    for (const gate of accepted) {
      expect(
        auditSettingsChangeGates({ pages: [pageIn("platform", gate)] }),
      ).toEqual([]);
    }
  });

  it("accepts a mutation or a query on an operate/manage rule, flags a read-only query", () => {
    const readMutation: ProcedureWithMeta = {
      "~orpc": {
        meta: {
          userType: "authenticated",
          operationType: "mutation",
          access: [secretAccess.read],
        },
      },
    };
    const manageQuery: ProcedureWithMeta = {
      "~orpc": {
        meta: {
          userType: "authenticated",
          operationType: "query",
          access: [secretAccess.manage],
        },
      },
    };
    expect(
      auditSettingsChangeGates({
        pages: [
          pageIn("organization", { procedure: readMutation }),
          pageIn("organization", { procedure: manageQuery }),
        ],
      }),
    ).toEqual([]);
    const gaps = auditSettingsChangeGates({
      pages: [pageIn("organization", { procedure: readProcedure })],
    });
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.message).toContain("read-only query procedure");
  });

  it("audits a sub-route that declares its own gate", () => {
    const withSubRoute = (gate: Gate) =>
      defineSettingsPage({
        pluginId: "secrets",
        id: "secrets",
        group: "organization",
        label: "Secrets",
        description: "d",
        icon: "KeyRound",
        sections: [
          { id: "list", label: "List", gate: { procedure: teamManageProcedure } },
        ],
        subRoutes: [{ path: "/secret/:secretId", key: "detail", label: "Secret", gate }],
      });
    const gaps = auditSettingsChangeGates({
      pages: [withSubRoute({ anyRule: [secretAccess.read] })],
    });
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.message).toContain('sub-route "secrets/secret/:secretId"');
    expect(
      auditSettingsChangeGates({
        pages: [withSubRoute({ procedure: teamManageProcedure })],
      }),
    ).toEqual([]);
  });

  it("leaves Personal pages alone (they are reference or self-service)", () => {
    expect(
      auditSettingsChangeGates({
        pages: [pageIn("personal", { signedIn: true })],
      }),
    ).toEqual([]);
  });

  it("audits a contributed section against the group of its target page", () => {
    const contribution = defineSettingsSection({
      pageId: "secrets",
      pluginId: "cache",
      section: {
        id: "cache",
        label: "Cache",
        gate: { anyRule: [secretAccess.read] },
      },
    });
    expect(
      auditSettingsChangeGates({
        pages: [pageIn("platform", { anyRule: [secretAccess.manage] })],
        contributions: [contribution],
      }),
    ).toHaveLength(1);
    expect(
      auditSettingsChangeGates({
        pages: [pageIn("personal", { signedIn: true })],
        contributions: [contribution],
      }),
    ).toEqual([]);
  });
});
