import { afterEach, describe, expect, it } from "bun:test";
import { defineResource, defineSettingsPage, defineSettingsSection, type GatePrincipal } from "@checkstack/common";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api";
import {
  clearSettingsRegistry,
  collectGateResourceTypes,
  findVisibleSettings,
  getResolvedSettingsPages,
  registerSettings,
  settingsSearchResults,
  visibleSettingsKeywords,
} from "./settings-registry";

const secretAccess = defineResource({ pluginId: "secrets" }, "secret", { label: "Secret", levels: { read: { description: "r" }, manage: { description: "m" } } }).rules;
const SECRET_TYPE = defineResource({ pluginId: "secrets" }, "secret", { label: "Secret", levels: { read: { description: "read" }, manage: { description: "manage" } } }).type;

const secretsPage = defineSettingsPage({
  pluginId: "secrets",
  id: "secrets",
  group: "organization",
  label: "Secrets",
  description: "Credentials used by checks and automations",
  icon: "KeyRound",
  keywords: ["vault"],
  sections: [
    {
      id: "list",
      label: "Secrets",
      gate: {
        procedure: {
          "~orpc": {
            meta: {
              userType: "authenticated",
              operationType: "mutation",
              access: [secretAccess.manage],
              instanceAccess: { by: "type" },
            },
          },
        },
      },
      fields: [{ id: "rotate-every-days", label: "Rotation interval" }],
      aiTools: ["secrets.listSecrets", "secrets.getSecretUsage"],
    },
    {
      id: "storage",
      label: "Storage",
      gate: { anyRule: [secretAccess.manage] },
      aiTools: ["secrets.getBackendConfig"],
    },
  ],
});

const tokensPage = defineSettingsPage({
  pluginId: "auth",
  id: "api-tokens",
  group: "personal",
  label: "API tokens",
  description: "Personal access tokens",
  icon: "KeySquare",
  sections: [{ id: "tokens", label: "Tokens", gate: { signedIn: true } }],
});

function principal(
  overrides: Partial<GatePrincipal> = {},
): GatePrincipal {
  return {
    isAuthenticated: true,
    accessRules: [],
    isInAnyTeam: false,
    managesAnyTeam: false,
    manageableTypes: new Set(),
    ...overrides,
  };
}

afterEach(() => clearSettingsRegistry());

describe("settings registry", () => {
  it("rejects a page registered by a different plugin", () => {
    expect(() =>
      registerSettings({ pluginId: "gitops", pages: [secretsPage] }),
    ).toThrow(/may not register/);
  });

  it("throws when a plugin registers the same page twice", () => {
    registerSettings({ pluginId: "secrets", pages: [secretsPage] });
    expect(() =>
      registerSettings({ pluginId: "secrets", pages: [secretsPage] }),
    ).toThrow(/Duplicate command.settingsPage/);
  });

  it("drops an uninstalled plugin's pages, sections and keywords", () => {
    registerSettings({
      pluginId: "secrets",
      pages: [secretsPage],
      keywords: () => [],
    });
    expect(getResolvedSettingsPages()).toHaveLength(1);
    unregisterAllRegistriesByOwner({ pluginId: "secrets" });
    expect(getResolvedSettingsPages()).toHaveLength(0);
  });

  it("merges contributed sections into the target page", () => {
    registerSettings({ pluginId: "secrets", pages: [secretsPage] });
    registerSettings({
      pluginId: "gitops",
      sections: [
        defineSettingsSection({
          pageId: "secrets",
          pluginId: "gitops",
          section: {
            id: "gitops-usage",
            label: "Used by GitOps",
            gate: { signedIn: true },
          },
        }),
      ],
    });
    const [page] = getResolvedSettingsPages();
    // ordered by `order`, then label
    expect(page.sections.map((s) => s.id)).toEqual([
      "list",
      "storage",
      "gitops-usage",
    ]);
  });

  it("collects the team-scopable types the gates depend on", () => {
    expect(collectGateResourceTypes({ pages: [{ ...secretsPage }] })).toEqual(
      new Set([SECRET_TYPE]),
    );
  });
});

describe("findVisibleSettings", () => {
  const pages = [
    { ...tokensPage },
    { ...secretsPage },
  ];

  it("global secrets manager sees both sections with tools and deep links", () => {
    const found = findVisibleSettings({
      pages,
      principal: principal({ accessRules: ["secrets.secret.manage"] }),
      query: "vault",
    });
    expect(found.map((p) => p.id)).toEqual(["secrets"]);
    expect(found[0].path).toBe("/settings/secrets");
    expect(found[0].breadcrumb).toBe("Settings > Organization > Secrets");
    expect(found[0].sections.map((s) => [s.id, s.path, s.tools])).toEqual([
      [
        "list",
        "/settings/secrets/list",
        ["secrets.listSecrets", "secrets.getSecretUsage"],
      ],
      ["storage", "/settings/secrets/storage", ["secrets.getBackendConfig"]],
    ]);
  });

  it("team-scoped secret manager sees only the team-scopable section", () => {
    const found = findVisibleSettings({
      pages,
      principal: principal({ manageableTypes: new Set([SECRET_TYPE]) }),
      group: "organization",
    });
    expect(found.map((p) => p.id)).toEqual(["secrets"]);
    expect(found[0].sections.map((s) => s.id)).toEqual(["list"]);
  });

  it("a read-only caller does not find the page they cannot change", () => {
    const found = findVisibleSettings({
      pages,
      principal: principal({
        accessRules: ["secrets.secret.read"],
        isInAnyTeam: true,
      }),
      query: "vault",
    });
    expect(found).toEqual([]);
  });

  it("a team manager finds a managesAnyTeam page; a plain member does not", () => {
    const accessPage = defineSettingsPage({
      pluginId: "auth",
      id: "access",
      group: "organization",
      label: "Teams and access",
      description: "Teams and what they own",
      icon: "Users",
      sections: [
        { id: "teams", label: "Teams", gate: { managesAnyTeam: true } },
      ],
    });
    const manager = findVisibleSettings({
      pages: [accessPage],
      principal: principal({ isInAnyTeam: true, managesAnyTeam: true }),
    });
    expect(manager.map((p) => p.id)).toEqual(["access"]);
    expect(
      findVisibleSettings({
        pages: [accessPage],
        principal: principal({ isInAnyTeam: true }),
      }),
    ).toEqual([]);
  });

  it("plain user sees personal pages only; unknown query finds nothing", () => {
    expect(
      findVisibleSettings({ pages, principal: principal() }).map((p) => p.id),
    ).toEqual(["api-tokens"]);
    expect(
      findVisibleSettings({ pages, principal: principal(), query: "zzz" }),
    ).toEqual([]);
  });

  it("anonymous caller sees nothing", () => {
    expect(
      findVisibleSettings({
        pages,
        principal: principal({ isAuthenticated: false }),
      }),
    ).toEqual([]);
  });
});

describe("runtime settings keywords", () => {
  const manager = principal({ accessRules: ["secrets.secret.manage"] });

  it("finds a section by a keyword its plugin derives at runtime", () => {
    const backends = [{ id: "local", label: "Local encrypted store" }];
    registerSettings({
      pluginId: "secrets",
      pages: [secretsPage],
      keywords: () => [
        {
          pageId: "secrets",
          sectionId: "storage",
          keywords: backends.flatMap((b) => [b.id, b.label]),
        },
      ],
    });
    const search = (query: string) =>
      settingsSearchResults({ pages: getResolvedSettingsPages(), principal: manager, query });
    expect(search("hashicorp")).toEqual([]);
    // Read on every lookup: a backend registered later is found too.
    backends.push({ id: "vault", label: "HashiCorp Vault" });
    expect(search("hashicorp")[0]?.route).toBe("/settings/secrets/storage");
    expect(search("encrypted store")[0]?.route).toBe("/settings/secrets/storage");
    expect(
      findVisibleSettings({ pages: getResolvedSettingsPages(), principal: manager, query: "hashicorp" }).map(
        (p) => p.id,
      ),
    ).toEqual(["secrets"]);
  });

  it("ignores keywords a plugin adds to a page it does not own", () => {
    registerSettings({ pluginId: "auth", pages: [tokensPage] });
    registerSettings({
      pluginId: "secrets",
      pages: [secretsPage],
      keywords: () => [
        { pageId: "api-tokens", keywords: ["hijack"] },
        { pageId: "secrets", sectionId: "storage", keywords: ["vault"] },
      ],
    });
    const tokens = getResolvedSettingsPages().find((p) => p.id === "api-tokens");
    expect(tokens?.keywords).toBeUndefined();
    const storage = getResolvedSettingsPages()
      .find((p) => p.id === "secrets")
      ?.sections.find((s) => s.id === "storage");
    expect(storage?.keywords).toEqual(["vault"]);
  });

  it("lets a plugin add keywords to the section it contributes", () => {
    registerSettings({ pluginId: "secrets", pages: [secretsPage] });
    registerSettings({
      pluginId: "gitops",
      sections: [
        defineSettingsSection({
          pageId: "secrets",
          pluginId: "gitops",
          section: { id: "gitops-usage", label: "Used by GitOps", gate: { signedIn: true } },
        }),
      ],
      keywords: () => [
        { pageId: "secrets", sectionId: "gitops-usage", keywords: ["repository"] },
        { pageId: "secrets", sectionId: "storage", keywords: ["not mine"] },
      ],
    });
    const page = getResolvedSettingsPages().find((p) => p.id === "secrets");
    expect(page?.sections.find((s) => s.id === "gitops-usage")?.keywords).toEqual(["repository"]);
    expect(page?.sections.find((s) => s.id === "storage")?.keywords).toBeUndefined();
  });

  it("serves the client only the keywords of pages and sections the caller may open", () => {
    const contributions = [
      { pageId: "secrets", sectionId: "storage", keywords: ["vault"] },
      { pageId: "secrets", sectionId: "list", keywords: ["kv"] },
      { pageId: "secrets", keywords: ["store"] },
    ];
    const pages = [{ ...secretsPage }];
    expect(visibleSettingsKeywords({ pages, principal: manager, contributions })).toEqual(contributions);
    // A team-scoped manager sees only the list section (storage is global-only).
    expect(
      visibleSettingsKeywords({
        pages,
        principal: principal({ manageableTypes: new Set([SECRET_TYPE]) }),
        contributions,
      }),
    ).toEqual([contributions[1], contributions[2]]);
    expect(visibleSettingsKeywords({ pages, principal: principal(), contributions })).toEqual([]);
  });
});

describe("settingsSearchResults", () => {
  it("returns setting-typed palette results with breadcrumb subtitles", () => {
    const results = settingsSearchResults({
      pages: [{ ...secretsPage }],
      principal: principal({ accessRules: ["*"] }),
      query: "rotation",
    });
    expect(results[0]).toMatchObject({
      id: "settings.secrets.list.rotate-every-days",
      type: "setting",
      category: "Settings",
      route: "/settings/secrets/list#field-rotate-every-days",
      subtitle: "Settings > Organization > Secrets > Rotation interval",
    });
  });
});
