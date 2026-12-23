import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { defineResource } from "./access-utils";
import type { InstanceAccess } from "./access-utils";
import type { ProcedureWithMeta } from "./procedure-gate";
import type { ProcedureMetadata } from "./types";
import {
  applySettingsKeywords,
  buildSettingsRegistry,
  buildSettingsSearchIndex,
  defineSettingsPage,
  defineSettingsSection,
  filterVisibleSettings,
  resolveSettingsPath,
  searchSettings,
  settingsPageTrail,
  settingsFieldsFromSchema,
} from "./settings";
import {
  evaluateGate,
  type Gate,
  type GatePrincipal,
  NO_TEAM_GRANTS,
  teamGrantTypes,
} from "./gate";

const secretAccess = defineResource({ plugin: { pluginId: "secrets" }, id: "secret", label: "Secret", labelPlural: "Secrets", levels: { read: { description: "read" }, manage: { description: "manage" } } }).rules;
const SECRET_TYPE = defineResource({ plugin: { pluginId: "secrets" }, id: "secret", label: "Secret", labelPlural: "Secrets", levels: { read: { description: "read" }, manage: { description: "manage" } } }).type;

function procedure({
  access,
  instanceAccess,
}: {
  access: ProcedureMetadata["access"];
  instanceAccess?: InstanceAccess;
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

function principal(overrides: Partial<GatePrincipal> = {}): GatePrincipal {
  return {
    isAuthenticated: true,
    accessRules: [],
    isInAnyTeam: false,
    managesAnyTeam: false,
    teamGrants: NO_TEAM_GRANTS,
    ...overrides,
  };
}

const ANONYMOUS = principal({ isAuthenticated: false });

const SIGNED_IN: Gate = { signedIn: true };

const listSection = {
  id: "list",
  label: "Secrets",
  gate: SIGNED_IN,
};

describe("defineSettingsPage", () => {
  const base = {
    pluginId: "x",
    id: "x",
    group: "personal" as const,
    label: "x",
    description: "x",
    icon: "Cog" as const,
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
        sections: [{ id: "a", label: "a", gate: { any: [] } }],
      }),
    ).toThrow(/empty/);
    expect(() =>
      defineSettingsPage({
        ...base,
        sections: [listSection],
        subRoutes: [{ path: "list/:id", label: "x", key: "listItem" }],
      }),
    ).toThrow(/sub-route "list\/:id".*section "list"/);
    // A lone parameter matches every section's address (AI-47): the message
    // names both.
    expect(() =>
      defineSettingsPage({
        ...base,
        sections: [listSection],
        subRoutes: [{ path: ":name", label: "x", key: "item" }],
      }),
    ).toThrow(/sub-route ":name".*section "list"/);
    // A fixed word in front settles it, whatever the item is called.
    expect(() =>
      defineSettingsPage({
        ...base,
        sections: [listSection],
        subRoutes: [{ path: "item/:name", label: "x", key: "item" }],
      }),
    ).not.toThrow();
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
        subRoute: { path: "provider/:providerId", params: { providerId: "jira x" } },
      }),
    ).toBe("/settings/integrations/provider/jira%20x");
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

describe("evaluateGate", () => {
  it("global rule holder passes an anyRule gate; others do not", () => {
    const gate: Gate = { anyRule: [secretAccess.manage] };
    expect(
      evaluateGate({
        gate,
        principal: principal({ accessRules: ["secrets.secret.manage"] }),
      }),
    ).toBe(true);
    expect(
      evaluateGate({ gate, principal: principal({ accessRules: ["*"] }) }),
    ).toBe(true);
    expect(evaluateGate({ gate, principal: principal() })).toBe(false);
  });

  it("team manager passes via a team-scoped procedure, never while anonymous", () => {
    const gate: Gate = {
      procedure: procedure({
        access: [secretAccess.manage],
        instanceAccess: { by: "type" },
      }),
    };
    expect(
      evaluateGate({
        gate,
        principal: principal({ teamGrants: teamGrantTypes({ manage: [SECRET_TYPE], create: [SECRET_TYPE] }) }),
      }),
    ).toBe(true);
    expect(
      evaluateGate({
        gate,
        principal: { ...ANONYMOUS, teamGrants: teamGrantTypes({ manage: [SECRET_TYPE], create: [SECRET_TYPE] }) },
      }),
    ).toBe(false);
  });

  it("team member passes inAnyTeam; anonymous only passes public gates", () => {
    expect(
      evaluateGate({
        gate: { inAnyTeam: true },
        principal: principal({ isInAnyTeam: true }),
      }),
    ).toBe(true);
    expect(
      evaluateGate({ gate: { inAnyTeam: true }, principal: principal() }),
    ).toBe(false);
    expect(evaluateGate({ gate: SIGNED_IN, principal: ANONYMOUS })).toBe(false);
    expect(evaluateGate({ gate: { public: true }, principal: ANONYMOUS })).toBe(
      true,
    );
  });

  it("managesAnyTeam passes a team manager, not a plain member or a guest", () => {
    const gate: Gate = { managesAnyTeam: true };
    expect(
      evaluateGate({
        gate,
        principal: principal({ isInAnyTeam: true, managesAnyTeam: true }),
      }),
    ).toBe(true);
    // A plain member is in a team but cannot change it.
    expect(
      evaluateGate({
        gate,
        principal: principal({ isInAnyTeam: true }),
      }),
    ).toBe(false);
    expect(
      evaluateGate({
        gate,
        principal: { ...ANONYMOUS, managesAnyTeam: true },
      }),
    ).toBe(false);
  });

  it("derives a procedure gate per ProcedureGateKind", () => {
    const global = procedure({ access: [secretAccess.manage] });
    const typeScoped = procedure({
      access: [secretAccess.manage],
      instanceAccess: { by: "type" },
    });
    const create = procedure({
      access: [secretAccess.manage],
      instanceAccess: { by: "create", teamIdParam: "teamId", idField: "name" },
    });
    const open = procedure({
      access: [secretAccess.read],
      instanceAccess: { by: "listFilter" },
    });
    const teamManager = principal({ teamGrants: teamGrantTypes({ manage: [SECRET_TYPE], create: [SECRET_TYPE] }) });
    const ruleHolder = principal({ accessRules: ["secrets.secret.manage"] });

    expect(
      evaluateGate({ gate: { procedure: global }, principal: ruleHolder }),
    ).toBe(true);
    expect(
      evaluateGate({ gate: { procedure: global }, principal: teamManager }),
    ).toBe(false);
    for (const proc of [typeScoped, create, open]) {
      expect(
        evaluateGate({ gate: { procedure: proc }, principal: teamManager }),
      ).toBe(true);
      expect(
        evaluateGate({ gate: { procedure: proc }, principal: principal() }),
      ).toBe(false);
    }
    // manage implies read
    expect(
      evaluateGate({ gate: { procedure: open }, principal: ruleHolder }),
    ).toBe(true);
    // a rule-less authenticated procedure is open to any signed-in caller
    const selfService = procedure({ access: [] });
    expect(
      evaluateGate({
        gate: { procedure: selfService },
        principal: principal(),
      }),
    ).toBe(true);
    expect(
      evaluateGate({ gate: { procedure: selfService }, principal: ANONYMOUS }),
    ).toBe(false);
  });

  it("combines gates with all (AND) and any (OR)", () => {
    const rule: Gate = { anyRule: [secretAccess.manage] };
    const holder = principal({ accessRules: ["secrets.secret.manage"] });
    expect(
      evaluateGate({ gate: { all: [rule, SIGNED_IN] }, principal: holder }),
    ).toBe(true);
    expect(
      evaluateGate({
        gate: { all: [rule, SIGNED_IN] },
        principal: { ...holder, isAuthenticated: false },
      }),
    ).toBe(false);
    expect(
      evaluateGate({
        gate: { any: [rule, { managesAnyTeam: true }] },
        principal: principal({ managesAnyTeam: true }),
      }),
    ).toBe(true);
  });
});

const secretsPage = defineSettingsPage({
  pluginId: "secrets",
  id: "secrets",
  group: "organization",
  label: "Secrets",
  description: "One list for every credential",
  icon: "KeyRound",
  keywords: ["vault", "credentials"],
  sections: [
    {
      id: "list",
      label: "Secrets",
      gate: { anyRule: [secretAccess.read] },
      fields: [{ id: "rotate-every-days", label: "Rotation interval" }],
    },
    {
      id: "storage",
      label: "Storage",
      description: "Where secret values are kept",
      gate: { anyRule: [secretAccess.manage] },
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
  icon: "User",
  sections: [{ id: "account", label: "Account", gate: SIGNED_IN }],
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
            gate: SIGNED_IN,
            order: 5,
          },
        }),
        defineSettingsSection({
          pageId: "missing",
          pluginId: "x",
          section: { id: "y", label: "y", gate: SIGNED_IN },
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
      "Settings > Organization > Secrets > Rotation interval",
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

describe("applySettingsKeywords", () => {
  const page = defineSettingsPage({
    pluginId: "secrets",
    id: "secrets",
    group: "organization",
    label: "Secrets",
    description: "Credentials",
    icon: "KeyRound",
    keywords: ["credentials"],
    sections: [
      { id: "list", label: "Secrets", gate: { signedIn: true } },
      { id: "storage", label: "Storage", keywords: ["backend"], gate: { signedIn: true } },
    ],
  });
  const [resolved] = buildSettingsRegistry({ pages: [page] }).pages;

  it("merges page and section keywords without duplicates and leaves the input alone", () => {
    const [merged] = applySettingsKeywords({
      pages: [resolved],
      contributions: [
        { pageId: "secrets", keywords: ["Credentials", "store"] },
        { pageId: "secrets", sectionId: "storage", keywords: ["vault", " Vault ", "HashiCorp Vault", ""] },
        { pageId: "unknown", keywords: ["x"] },
        { pageId: "secrets", sectionId: "unknown", keywords: ["y"] },
      ],
    });
    expect(merged.keywords).toEqual(["credentials", "store"]);
    expect(merged.sections.find((s) => s.id === "storage")?.keywords).toEqual([
      "backend",
      "vault",
      "HashiCorp Vault",
    ]);
    expect(merged.sections.find((s) => s.id === "list")).toBe(resolved.sections[0]);
    expect(resolved.sections[1].keywords).toEqual(["backend"]);
  });

  it("makes the section findable by a runtime keyword", () => {
    const query = (pages: typeof resolved[]) =>
      searchSettings({ index: buildSettingsSearchIndex({ pages }), query: "vault" }).map((h) => h.entry.path);
    expect(query([resolved])).toEqual([]);
    expect(
      query(
        applySettingsKeywords({
          pages: [resolved],
          contributions: [{ pageId: "secrets", sectionId: "storage", keywords: ["HashiCorp Vault"] }],
        }),
      )[0],
    ).toBe("/settings/secrets/storage");
  });
});

describe("settingsPageTrail", () => {
  it("names the group as a step when the breadcrumb has one", () => {
    expect(settingsPageTrail({ page: { group: "organization", label: "Secrets" } })).toBe(
      "Settings > Organization > Secrets",
    );
  });

  it("leaves out a group that is only a heading of the menu", () => {
    expect(
      settingsPageTrail({ page: { group: "installation", label: "About this installation" } }),
    ).toBe("Settings > About this installation");
  });
});
