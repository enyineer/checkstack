import { describe, expect, it } from "bun:test";
import { githubProviderForm } from "@checkstack/gitops-common";
import type { JsonSchema } from "@checkstack/ui";
import {
  formatSeconds,
  mergeSectionValue,
  prepareProviderConfig,
  providerEditorDirty,
  providerAnchorChain,
  providerEditorIssues,
  providerFieldAnchor,
  providerSaveSummary,
  providerSectionSummary,
  splitProviderSchema,
  providerInitialConfig,
  providerKeptSecrets,
  providerSaveErrors,
  resolveProviderAnchor,
  type EditableProvider,
} from "./providerEditor.logic";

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

describe("splitProviderSchema", () => {
  it("cuts the form into its declared sections, in order, each with its own fields and required keys", () => {
    const sections = splitProviderSchema({ schema });
    expect(sections.map((section) => [section.id, section.title, section.keys])).toEqual([
      ["repository", "Repository", ["target", "pathPattern", "baseUrl"]],
      ["access", "Access", ["authToken"]],
      ["sync", "Sync", ["syncInterval", "deletionPolicy"]],
    ]);
    const repository = sections[0]!;
    expect(repository.schema.required).toEqual(["target", "pathPattern"]);
    expect(repository.schema["x-sections"]).toBeUndefined();
    expect(Object.keys(repository.schema.properties ?? {})).toEqual(["target", "pathPattern", "baseUrl"]);
  });

  it("puts fields of an unsectioned form into one Settings section", () => {
    const flat: JsonSchema = {
      type: "object",
      properties: { url: { type: "string", title: "URL" } },
      required: ["url"],
    };
    expect(splitProviderSchema({ schema: flat }).map((section) => [section.id, section.keys])).toEqual([
      ["settings", ["url"]],
    ]);
  });
});

describe("mergeSectionValue", () => {
  it("takes only the section's own keys, so two section forms never overwrite each other", () => {
    const previous = { target: "acme", syncInterval: 300, baseUrl: "https://x" };
    expect(
      mergeSectionValue({
        previous,
        next: { target: "acme/infra", syncInterval: 999, pathPattern: "*.yaml" },
        keys: ["target", "pathPattern", "baseUrl"],
      }),
    ).toEqual({ target: "acme/infra", syncInterval: 300, pathPattern: "*.yaml" });
  });
});

describe("providerSectionSummary", () => {
  const [repository, access, sync] = splitProviderSchema({ schema });

  it("names the set values, enum labels and durations in field order", () => {
    const value = { target: "acme/infra", pathPattern: "*.yaml", syncInterval: 600, deletionPolicy: "auto" };
    expect(providerSectionSummary({ section: repository!, value, keepExistingSecretFields: [] })).toBe(
      "acme/infra, *.yaml",
    );
    expect(providerSectionSummary({ section: sync!, value, keepExistingSecretFields: [] })).toBe(
      "every 10m, Delete the object",
    );
  });

  it("never shows a secret, only whether it is set or stored", () => {
    expect(providerSectionSummary({ section: access!, value: {}, keepExistingSecretFields: [] })).toBe(
      "No access token",
    );
    expect(providerSectionSummary({ section: access!, value: {}, keepExistingSecretFields: ["authToken"] })).toBe(
      "Access token stored",
    );
    expect(
      providerSectionSummary({ section: access!, value: { authToken: "ghp_x" }, keepExistingSecretFields: [] }),
    ).toBe("Access token set");
  });
});

describe("providerEditorIssues", () => {
  const sections = splitProviderSchema({ schema });

  it("asks for a type first", () => {
    expect(providerEditorIssues({ typeId: undefined, sections: [], value: {}, keepExistingSecretFields: [] })).toEqual([
      { section: "source", anchor: "gp-type", message: "Choose a provider type" },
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
    expect(issues[0]!.message).toContain("Target");
    expect(issues[1]!.message).toContain("Sync every");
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

describe("nested field anchors", () => {
  it("builds the form's DOM id from a validation path", () => {
    expect(providerFieldAnchor({ path: "target" })).toBe("gp-field-target");
    expect(providerFieldAnchor({ path: "teamDefaults.teamId" })).toBe("gp-field-teamDefaults.teamId");
    expect(providerFieldAnchor({ path: "allowList.0.name" })).toBe("gp-field-allowList[0].name");
    expect(providerFieldAnchor({ path: "matrix.1.2" })).toBe("gp-field-matrix[1][2]");
  });

  it("lists an anchor's ancestors deepest first, and leaves other anchors alone", () => {
    expect(providerAnchorChain({ anchor: "gp-field-allowList[0].name" })).toEqual([
      "gp-field-allowList[0].name",
      "gp-field-allowList[0]",
      "gp-field-allowList",
    ]);
    expect(providerAnchorChain({ anchor: "gp-field-target" })).toEqual(["gp-field-target"]);
    expect(providerAnchorChain({ anchor: "gp-type" })).toEqual(["gp-type"]);
  });

  it("jumps to the deepest field on the page, else the nearest ancestor that is", () => {
    const anchor = "gp-field-allowList[0].name";
    const on = (...ids: string[]) => (id: string) => ids.includes(id);
    expect(
      resolveProviderAnchor({ anchor, exists: on(anchor, "gp-field-allowList[0]", "gp-field-allowList") }),
    ).toBe(anchor);
    expect(resolveProviderAnchor({ anchor, exists: on("gp-field-allowList[0]", "gp-field-allowList") })).toBe(
      "gp-field-allowList[0]",
    );
    expect(resolveProviderAnchor({ anchor, exists: on("gp-field-allowList") })).toBe("gp-field-allowList");
    // Nothing rendered (yet): the top-level field, never a made-up id.
    expect(resolveProviderAnchor({ anchor, exists: on() })).toBe("gp-field-allowList");
    expect(resolveProviderAnchor({ anchor: "gp-type", exists: on() })).toBe("gp-type");
  });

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
    const [section] = splitProviderSchema({ schema: nestedSchema });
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

describe("providerSaveSummary", () => {
  it("says what the save does", () => {
    expect(
      providerSaveSummary({ mode: "create", typeLabel: "GitHub", value: { target: "acme/infra", syncInterval: 300 } }),
    ).toBe("Adds a GitHub provider that syncs acme/infra every 5m.");
    expect(providerSaveSummary({ mode: "create", typeLabel: undefined, value: {} })).toBe("Adds a provider.");
    expect(providerSaveSummary({ mode: "edit", typeLabel: "GitLab", value: { target: "grp" } })).toBe(
      "Saves the GitLab provider for grp. The next sync uses the new settings.",
    );
  });
});

describe("providerEditorDirty and formatSeconds", () => {
  it("ignores blank-vs-missing and reports real changes", () => {
    const initial = providerInitialConfig({ provider });
    expect(providerEditorDirty({ initial, value: { ...initial, authToken: "" } })).toBe(false);
    expect(providerEditorDirty({ initial, value: { ...initial, target: "acme/other" } })).toBe(true);
  });

  it("formats seconds as the largest whole unit", () => {
    expect(formatSeconds(30)).toBe("30s");
    expect(formatSeconds(300)).toBe("5m");
    expect(formatSeconds(7200)).toBe("2h");
  });
});
