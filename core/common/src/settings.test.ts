import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { defineResource } from "./access-utils";
import type { InstanceAccessConfig } from "./access-utils";
import type { ProcedureWithMeta } from "./procedure-gate";
import type { ProcedureMetadata } from "./types";
import {
  buildSettingsRegistry,
  buildSettingsSearchIndex,
  defineSettingsPage,
  defineSettingsSection,
  evaluateSettingsGate,
  filterVisibleSettings,
  resolveSettingsPath,
  searchSettings,
  settingsFieldsFromSchema,
  type SettingsPrincipal,
} from "./settings";

const secretAccess = defineResource({ pluginId: "secrets" }, "secret", { label: "Secret", levels: { read: { description: "read" }, manage: { description: "manage" } } }).rules;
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
      meta: {
        userType: "authenticated",
        operationType: "query",
        access,
        instanceAccess,
      },
    },
  };
}

function principal(
  overrides: Partial<SettingsPrincipal> = {},
): SettingsPrincipal {
  return {
    isAuthenticated: true,
    accessRules: [],
    isInAnyTeam: false,
    managesAnyTeam: false,
    manageableTypes: new Set(),
    ...overrides,
  };
}

const ANONYMOUS = principal({ isAuthenticated: false });

const listSection = {
  id: "list",
  label: "Secrets",
  gate: { requiresAuth: true },
};

describe("defineSettingsPage", () => {
  const base = {
    pluginId: "x",
    id: "x",
    group: "personal" as const,
    label: "x",
    description: "x",
    iconName: "Cog" as const,
  };

  it("accepts a valid page", () => {
    expect(defineSettingsPage({ ...base, sections: [listSection] }).id).toBe(
      "x",
    );
  });

  it("rejects a non-kebab page id", () => {
    expect(() =>
      defineSettingsPage({ ...base, id: "Bad_Id", sections: [listSection] }),
    ).toThrow(/kebab/);
  });

  it("rejects duplicate sections, empty gates and section/sub-route collisions", () => {
    expect(() =>
      defineSettingsPage({ ...base, sections: [listSection, listSection] }),
    ).toThrow(/twice/);
    expect(() =>
      defineSettingsPage({
        ...base,
        sections: [{ id: "a", label: "a", gate: {} }],
      }),
    ).toThrow(/empty gate/);
    expect(() =>
      defineSettingsPage({
        ...base,
        sections: [listSection],
        subRoutes: [{ path: "list/:id", label: "x" }],
      }),
    ).toThrow(/collides/);
  });

  it("rejects malformed AI tool names", () => {
    expect(() =>
      defineSettingsSection({
        pageId: "x",
        pluginId: "y",
        section: { ...listSection, aiTools: ["listSecrets"] },
      }),
    ).toThrow(/AI tool/);
  });
});

describe("resolveSettingsPath", () => {
  const page = { id: "integrations" };

  it("builds page, section, sub-route and field links (no group in the URL)", () => {
    expect(resolveSettingsPath({ page })).toBe("/settings/integrations");
    expect(resolveSettingsPath({ page, section: "providers" })).toBe(
      "/settings/integrations/providers",
    );
    expect(
      resolveSettingsPath({
        page,
        subRoute: { path: ":providerId", params: { providerId: "jira x" } },
      }),
    ).toBe("/settings/integrations/jira%20x");
    expect(
      resolveSettingsPath({ page, section: "providers", field: "url" }),
    ).toBe("/settings/integrations/providers#field-url");
  });

  it("throws on a missing sub-route param", () => {
    expect(() =>
      resolveSettingsPath({ page, subRoute: { path: ":providerId" } }),
    ).toThrow(/providerId/);
  });
});

describe("evaluateSettingsGate", () => {
  it("global rule holder passes an accessRule gate; others do not", () => {
    const gate = { accessRule: secretAccess.manage };
    expect(
      evaluateSettingsGate({
        gate,
        principal: principal({ accessRules: ["secrets.secret.manage"] }),
      }),
    ).toBe(true);
    expect(
      evaluateSettingsGate({ gate, principal: principal({ accessRules: ["*"] }) }),
    ).toBe(true);
    expect(evaluateSettingsGate({ gate, principal: principal() })).toBe(false);
  });

  it("team manager passes via manageCapability, never while anonymous", () => {
    const gate = {
      accessRule: secretAccess.manage,
      manageCapability: { objectType: SECRET_TYPE },
    };
    expect(
      evaluateSettingsGate({
        gate,
        principal: principal({ manageableTypes: new Set([SECRET_TYPE]) }),
      }),
    ).toBe(true);
    expect(
      evaluateSettingsGate({
        gate,
        principal: { ...ANONYMOUS, manageableTypes: new Set([SECRET_TYPE]) },
      }),
    ).toBe(false);
  });

  it("team member passes inAnyTeam; anonymous only passes anonymous gates", () => {
    expect(
      evaluateSettingsGate({
        gate: { inAnyTeam: true },
        principal: principal({ isInAnyTeam: true }),
      }),
    ).toBe(true);
    expect(
      evaluateSettingsGate({ gate: { inAnyTeam: true }, principal: principal() }),
    ).toBe(false);
    expect(
      evaluateSettingsGate({ gate: { requiresAuth: true }, principal: ANONYMOUS }),
    ).toBe(false);
    expect(
      evaluateSettingsGate({ gate: { anonymous: true }, principal: ANONYMOUS }),
    ).toBe(true);
  });

  it("managesAnyTeam passes a team manager, not a plain member or a guest", () => {
    const gate = { managesAnyTeam: true };
    expect(
      evaluateSettingsGate({
        gate,
        principal: principal({ isInAnyTeam: true, managesAnyTeam: true }),
      }),
    ).toBe(true);
    // A plain member is in a team but cannot change it.
    expect(
      evaluateSettingsGate({
        gate,
        principal: principal({ isInAnyTeam: true }),
      }),
    ).toBe(false);
    expect(
      evaluateSettingsGate({
        gate,
        principal: { ...ANONYMOUS, managesAnyTeam: true },
      }),
    ).toBe(false);
  });

  it("derives a procedure gate per ProcedureGateKind", () => {
    const global = procedure({ access: [secretAccess.manage] });
    const typeScoped = procedure({
      access: [secretAccess.manage],
      instanceAccess: { typeScoped: {} },
    });
    const create = procedure({
      access: [secretAccess.manage],
      instanceAccess: { create: { teamIdParam: "teamId", idField: "name" } },
    });
    const open = procedure({
      access: [secretAccess.read],
      instanceAccess: { listKey: "secrets" },
    });
    const teamManager = principal({ manageableTypes: new Set([SECRET_TYPE]) });
    const ruleHolder = principal({ accessRules: ["secrets.secret.manage"] });

    expect(
      evaluateSettingsGate({ gate: { procedure: global }, principal: ruleHolder }),
    ).toBe(true);
    expect(
      evaluateSettingsGate({ gate: { procedure: global }, principal: teamManager }),
    ).toBe(false);
    for (const proc of [typeScoped, create, open]) {
      expect(
        evaluateSettingsGate({ gate: { procedure: proc }, principal: teamManager }),
      ).toBe(true);
      expect(
        evaluateSettingsGate({ gate: { procedure: proc }, principal: principal() }),
      ).toBe(false);
    }
    // manage implies read
    expect(
      evaluateSettingsGate({ gate: { procedure: open }, principal: ruleHolder }),
    ).toBe(true);
    // a rule-less authenticated procedure is open to any signed-in caller
    const selfService = procedure({ access: [] });
    expect(
      evaluateSettingsGate({
        gate: { procedure: selfService },
        principal: principal(),
      }),
    ).toBe(true);
    expect(
      evaluateSettingsGate({ gate: { procedure: selfService }, principal: ANONYMOUS }),
    ).toBe(false);
  });
});

const secretsPage = defineSettingsPage({
  pluginId: "secrets",
  id: "secrets",
  group: "organization",
  label: "Secrets",
  description: "One list for every credential",
  iconName: "KeyRound",
  keywords: ["vault", "credentials"],
  sections: [
    {
      id: "list",
      label: "Secrets",
      gate: { accessRule: secretAccess.read },
      fields: [{ id: "rotate-every-days", label: "Rotation interval" }],
    },
    {
      id: "storage",
      label: "Storage",
      description: "Where secret values are kept",
      gate: { accessRule: secretAccess.manage },
      order: 1,
    },
  ],
});

const profilePage = defineSettingsPage({
  pluginId: "auth",
  id: "profile",
  group: "personal",
  label: "Profile",
  description: "Your name and email",
  iconName: "User",
  sections: [{ id: "account", label: "Account", gate: { requiresAuth: true } }],
});

describe("buildSettingsRegistry", () => {
  it("orders pages by group and merges contributed sections", () => {
    const { pages, orphans } = buildSettingsRegistry({
      pages: [secretsPage, profilePage],
      sections: [
        defineSettingsSection({
          pageId: "secrets",
          pluginId: "gitops",
          section: {
            id: "gitops",
            label: "GitOps",
            gate: { requiresAuth: true },
            order: 5,
          },
        }),
        defineSettingsSection({
          pageId: "missing",
          pluginId: "x",
          section: { id: "y", label: "y", gate: { requiresAuth: true } },
        }),
      ],
    });
    expect(pages.map((p) => p.id)).toEqual(["profile", "secrets"]);
    expect(pages[1].sections.map((s) => s.id)).toEqual([
      "list",
      "storage",
      "gitops",
    ]);
    expect(orphans.map((o) => o.pageId)).toEqual(["missing"]);
  });

  it("throws on duplicate page ids and section collisions", () => {
    expect(() =>
      buildSettingsRegistry({ pages: [secretsPage, secretsPage] }),
    ).toThrow(/declared by both/);
    expect(() =>
      buildSettingsRegistry({
        pages: [secretsPage],
        sections: [
          {
            pageId: "secrets",
            pluginId: "x",
            section: secretsPage.sections[0],
          },
        ],
      }),
    ).toThrow(/collides/);
  });

  it("filterVisibleSettings drops hidden sections and empty pages", () => {
    const { pages } = buildSettingsRegistry({
      pages: [secretsPage, profilePage],
    });
    const reader = filterVisibleSettings({
      pages,
      principal: principal({ accessRules: ["secrets.secret.read"] }),
    });
    expect(reader.map((p) => p.id)).toEqual(["profile", "secrets"]);
    expect(reader[1].sections.map((s) => s.id)).toEqual(["list"]);
    expect(filterVisibleSettings({ pages, principal: ANONYMOUS })).toEqual([]);
  });
});

describe("searchSettings", () => {
  const { pages } = buildSettingsRegistry({
    pages: [secretsPage, profilePage],
  });
  const index = buildSettingsSearchIndex({ pages });

  it("ranks label > keyword > field > description", () => {
    const label = searchSettings({ index, query: "secrets" });
    expect(label[0].entry.pageId).toBe("secrets");
    expect(label[0].match).toBe("label");

    const keyword = searchSettings({ index, query: "vault" });
    expect(keyword[0].match).toBe("keyword");

    const field = searchSettings({ index, query: "rotation" });
    expect(field[0].entry.fieldId).toBe("rotate-every-days");
    expect(field[0].entry.path).toBe(
      "/settings/secrets/list#field-rotate-every-days",
    );
    expect(field[0].entry.breadcrumb).toBe(
      "Settings / Organization / Secrets / Secrets > Rotation interval",
    );

    const description = searchSettings({ index, query: "kept" });
    expect(description[0].match).toBe("description");
  });

  it("prefix-matches, ignores case and diacritics, requires every token", () => {
    expect(searchSettings({ index, query: "STOR" })[0].entry.sectionId).toBe(
      "storage",
    );
    expect(searchSettings({ index, query: "prófile" })[0].entry.pageId).toBe(
      "profile",
    );
    expect(searchSettings({ index, query: "storage vault zzz" })).toEqual([]);
  });

  it("returns pages for an empty query", () => {
    const hits = searchSettings({ index, query: "  " });
    expect(hits.map((h) => h.entry.pageId)).toEqual(["profile", "secrets"]);
  });
});

describe("settingsFieldsFromSchema", () => {
  it("uses titles, then humanized keys", () => {
    const fields = settingsFieldsFromSchema({
      schema: z.object({
        retentionDays: z.number().meta({ title: "Keep for (days)" }),
        maxRows: z.number().describe("Upper bound"),
      }),
      prefix: "retention",
    });
    expect(fields).toEqual([
      {
        id: "retention.retentionDays",
        label: "Keep for (days)",
        keywords: undefined,
      },
      { id: "retention.maxRows", label: "Max rows", keywords: ["Upper bound"] },
    ]);
  });
});
