import { beforeAll, describe, expect, it } from "bun:test";
import { loadAjv } from "@checkstack/ui";
import { githubProviderForm } from "../test-provider-forms";
import { splitSchemaSections, type JsonSchema } from "@checkstack/ui";
import {
  prepareProviderConfig,
  providerEditorDirty,
  providerEditorIssues,
  providerSaveSummary,
  providerInitialConfig,
  providerKeptSecrets,
  providerSaveErrors,
  withReportedProblems,
  type EditableProvider,
} from "./providerEditor.logic";

// Ajv loads lazily in the app (forms prime it on mount); prime it for sync calls.
beforeAll(async () => {
  await loadAjv();
});

const schema: JsonSchema = githubProviderForm.toJsonSchema();

const provider: EditableProvider = {
  id: "p-1",
  type: "github",
  target: "acme/infra",
  pathPattern: ".checkstack/**/*.yaml",
  baseUrl: null,
  hasAuthToken: true,
  syncInterval: 600,
  deletionPolicy: "auto",
};

describe("providerInitialConfig", () => {
  it("starts a new provider empty and an existing one from its stored fields", () => {
    expect(providerInitialConfig({})).toEqual({});
    expect(providerInitialConfig({ provider })).toEqual({
      target: "acme/infra",
      pathPattern: ".checkstack/**/*.yaml",
      syncInterval: 600,
      deletionPolicy: "auto",
    });
  });

  it("keeps the stored token only when one exists", () => {
    expect(providerKeptSecrets({ provider })).toEqual(["authToken"]);
    expect(providerKeptSecrets({ provider: { ...provider, hasAuthToken: false } })).toEqual([]);
    expect(providerKeptSecrets({})).toEqual([]);
  });
});

describe("prepareProviderConfig", () => {
  it("reports every invalid field instead of silently doing nothing", () => {
    const result = prepareProviderConfig({
      schema,
      value: { target: "", pathPattern: "x", syncInterval: 5, deletionPolicy: "orphan" },
      keepExistingSecretFields: [],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors).toSorted()).toEqual(["syncInterval", "target"]);
  });

  it("leaves a blank kept token out, so the server keeps it", () => {
    const result = prepareProviderConfig({
      schema,
      value: { ...providerInitialConfig({ provider }), authToken: "" },
      keepExistingSecretFields: ["authToken"],
    });
    expect(result).toEqual({ ok: true, config: providerInitialConfig({ provider }) });
  });
});

describe("providerSaveErrors", () => {
  it("maps server field issues inline and keeps the rest as the form message", () => {
    const error = Object.assign(new Error("Invalid"), {
      data: {
        code: "CONFIG_VALIDATION",
        issues: [
          { path: ["target"], message: "Too short" },
          { path: [], message: "Repository not reachable" },
        ],
      },
    });
    expect(providerSaveErrors({ schema, error })).toEqual({
      fieldErrors: { target: "Too short" },
      message: "Repository not reachable",
    });
  });

  it("shows any other failure as the form message", () => {
    expect(providerSaveErrors({ schema, error: new Error("Unknown provider type") })).toEqual({
      fieldErrors: {},
      message: "Unknown provider type",
    });
  });
});

describe("providerEditorIssues", () => {
  const sections = splitSchemaSections({ schema });

  it("asks for a type first", () => {
    expect(providerEditorIssues({ typeId: undefined, sections: [], value: {}, keepExistingSecretFields: [] })).toEqual([
      { section: "source", anchor: "gp-type", message: "Choose a provider type." },
    ]);
  });

  it("anchors every invalid field on its input, naming the field", () => {
    const issues = providerEditorIssues({
      typeId: "github",
      sections,
      value: { target: "", pathPattern: "x", syncInterval: 5, deletionPolicy: "orphan" },
      keepExistingSecretFields: [],
    });
    expect(issues.map((issue) => [issue.section, issue.anchor])).toEqual([
      ["repository", "gp-field-target"],
      ["sync", "gp-field-syncInterval"],
    ]);
    expect(issues[0]!.message).toBe("Enter a target");
    expect(issues[1]!.message).toMatch(/sync every|time/i);
  });

  it("has nothing to fix for a valid config", () => {
    expect(
      providerEditorIssues({
        typeId: "github",
        sections,
        value: providerInitialConfig({ provider }),
        keepExistingSecretFields: ["authToken"],
      }),
    ).toEqual([]);
  });
});

describe("nested field issues", () => {
  it("anchors an issue on a nested field at that field, not its parent", () => {
    const nestedSchema = {
      type: "object",
      properties: {
        allowList: {
          type: "array",
          title: "Allow list",
          items: {
            type: "object",
            properties: { name: { type: "string", title: "Name", minLength: 1 } },
            required: ["name"],
          },
        },
      },
      required: ["allowList"],
    } as JsonSchema;
    const [section] = splitSchemaSections({ schema: nestedSchema });
    if (!section) throw new Error("no section");
    const issues = providerEditorIssues({
      typeId: "backstage",
      sections: [section],
      value: { allowList: [{ name: "ok" }, { name: "" }] },
      keepExistingSecretFields: [],
    });
    expect(issues.map((issue) => issue.anchor)).toEqual(["gp-field-allowList[1].name"]);
  });
});

describe("withReportedProblems", () => {
  const sections = [{ id: "teams", title: "Teams", schema, keys: [] }];
  const issue = { section: "teams", anchor: "a", message: "Schema says no." };

  it("adds what a field's own editor reports, once and with the place to jump to", () => {
    expect(
      withReportedProblems({
        issues: [issue],
        sections,
        reported: {
          teams: [
            { path: "groupTeamMap", message: "Choose a team.", kind: "other", fieldId: "gp-field-groupTeamMap-0" },
            { path: "a", message: "Schema says no.", kind: "other", fieldId: "a" },
          ],
          // A section of the type that was chosen before.
          gone: [{ path: "x", message: "Old.", kind: "other", fieldId: "x" }],
        },
      }),
    ).toEqual([
      issue,
      { section: "teams", anchor: "gp-field-groupTeamMap-0", message: "Choose a team." },
    ]);
  });
});

describe("providerSaveSummary", () => {
  it("names the provider, not its address", () => {
    expect(
      providerSaveSummary({
        mode: "create",
        typeLabel: "Backstage",
        value: { target: "http://127.0.0.1:7007/x", displayName: "Company catalog" },
      }),
    ).toContain("Company catalog");
  });

  it("says what the save does", () => {
    expect(
      providerSaveSummary({ mode: "create", typeLabel: "GitHub", value: { target: "acme/infra", syncInterval: 300 } }),
    ).toBe("Adds a GitHub provider that syncs acme/infra every 5 minutes.");
    expect(providerSaveSummary({ mode: "create", typeLabel: undefined, value: {} })).toBe("Adds a provider.");
    expect(providerSaveSummary({ mode: "edit", typeLabel: "GitLab", value: { target: "grp" } })).toBe(
      "Saves the GitLab provider for grp. The next sync uses the new settings.",
    );
  });
});

describe("providerEditorDirty", () => {
  it("ignores blank-vs-missing and reports real changes", () => {
    const initial = providerInitialConfig({ provider });
    expect(providerEditorDirty({ initial, value: { ...initial, authToken: "" } })).toBe(false);
    expect(providerEditorDirty({ initial, value: { ...initial, target: "acme/other" } })).toBe(true);
  });
});
