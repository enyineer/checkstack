import { beforeAll, describe, expect, it } from "bun:test";
import { loadAjv } from "../DynamicForm/ajv-loader";
import type { JsonSchema } from "../DynamicForm/types";
import { mergeSectionValue, schemaFieldAnchor, schemaSectionIssues, schemaSectionSummary, splitSchemaSections } from "./schema-sections.logic";

// Ajv / the XML parser load lazily in the app; the app primes them on mount.
beforeAll(async () => {
  await loadAjv();
});

const schema = {
  type: "object",
  "x-sections": [
    { id: "repository", title: "Repository", description: "Where to read" },
    { id: "access", title: "Access" },
    { id: "sync", title: "Sync" },
  ],
  properties: {
    target: { type: "string", title: "Target", minLength: 1, "x-section": "repository" },
    pathPattern: { type: "string", title: "Path pattern", minLength: 1, "x-section": "repository" },
    baseUrl: { type: "string", title: "Base URL", "x-section": "repository", "x-advanced": true },
    authToken: { type: "string", title: "Access token", "x-secret": true, "x-section": "access" },
    syncInterval: {
      type: "number",
      title: "Sync every",
      minimum: 60,
      "x-duration": true,
      "x-section": "sync",
    },
    mode: {
      type: "string",
      title: "Mode",
      enum: ["a", "b"],
      "x-enum-labels": { a: { label: "Mode A" }, b: { label: "Mode B" } },
      "x-section": "sync",
    },
  },
  required: ["target", "pathPattern", "syncInterval"],
} as unknown as JsonSchema;

describe("splitSchemaSections", () => {
  it("cuts the form into declared sections in order, each with its own fields and required keys", () => {
    const sections = splitSchemaSections({ schema });
    expect(sections.map((section) => [section.id, section.title, section.keys])).toEqual([
      ["repository", "Repository", ["target", "pathPattern", "baseUrl"]],
      ["access", "Access", ["authToken"]],
      ["sync", "Sync", ["syncInterval", "mode"]],
    ]);
    const repository = sections[0]!;
    expect(repository.description).toBe("Where to read");
    expect(repository.schema.required).toEqual(["target", "pathPattern"]);
    expect(repository.schema["x-sections"]).toBeUndefined();
    expect(Object.keys(repository.schema.properties ?? {})).toEqual(["target", "pathPattern", "baseUrl"]);
  });

  it("returns ONE Settings section for a schema without x-sections", () => {
    const flat = {
      type: "object",
      properties: { url: { type: "string", title: "URL" }, token: { type: "string" } },
      required: ["url"],
    } as unknown as JsonSchema;
    const sections = splitSchemaSections({ schema: flat });
    expect(sections.map((section) => [section.id, section.title, section.keys])).toEqual([
      ["settings", "Settings", ["url", "token"]],
    ]);
    expect(sections[0]!.schema.required).toEqual(["url"]);
  });

  it("puts fields without a section, or naming an unknown one, in a leading Settings section", () => {
    const mixed = {
      type: "object",
      "x-sections": [{ id: "advanced", title: "Advanced" }],
      properties: {
        name: { type: "string" },
        stray: { type: "string", "x-section": "gone" },
        tweak: { type: "string", "x-section": "advanced" },
      },
    } as unknown as JsonSchema;
    expect(splitSchemaSections({ schema: mixed }).map((section) => [section.id, section.keys])).toEqual([
      ["settings", ["name", "stray"]],
      ["advanced", ["tweak"]],
    ]);
  });

  it("does not collide with a declared section named settings", () => {
    const clash = {
      type: "object",
      "x-sections": [{ id: "settings", title: "Declared" }],
      properties: { a: { type: "string" }, b: { type: "string", "x-section": "settings" } },
    } as unknown as JsonSchema;
    const sections = splitSchemaSections({ schema: clash });
    expect(sections.map((section) => [section.id, section.keys])).toEqual([
      ["general", ["a"]],
      ["settings", ["b"]],
    ]);
  });

  it("drops empty sections and sections that hold only hidden fields", () => {
    const hidden = {
      type: "object",
      "x-sections": [
        { id: "empty", title: "Empty" },
        { id: "internal", title: "Internal" },
      ],
      properties: {
        a: { type: "string", "x-section": "internal", "x-hidden": true },
        b: { type: "string" },
      },
    } as unknown as JsonSchema;
    expect(splitSchemaSections({ schema: hidden }).map((section) => section.id)).toEqual(["settings"]);
  });

  it("keeps advanced fields in their section, for its form's More options", () => {
    const sections = splitSchemaSections({ schema });
    expect(sections[0]!.schema.properties?.baseUrl?.["x-advanced"]).toBe(true);
  });

  it("keeps a section's hidden fields beside its visible ones", () => {
    const withHidden = {
      type: "object",
      properties: { a: { type: "string" }, id: { type: "string", "x-hidden": true } },
    } as unknown as JsonSchema;
    expect(splitSchemaSections({ schema: withHidden })[0]!.keys).toEqual(["a", "id"]);
  });

  it("returns no sections for a schema without properties", () => {
    expect(splitSchemaSections({ schema: { type: "object" } as unknown as JsonSchema })).toEqual([]);
  });
});

describe("mergeSectionValue", () => {
  it("takes only the section's own keys, so two section forms never overwrite each other", () => {
    expect(
      mergeSectionValue({
        previous: { target: "acme", syncInterval: 300, baseUrl: "https://x" },
        next: { target: "acme/infra", syncInterval: 999, pathPattern: "*.yaml" },
        keys: ["target", "pathPattern", "baseUrl"],
      }),
    ).toEqual({ target: "acme/infra", syncInterval: 300, pathPattern: "*.yaml" });
  });

  it("removes a key the section form dropped", () => {
    expect(mergeSectionValue({ previous: { a: 1, b: 2 }, next: { b: 3 }, keys: ["a", "b"] })).toEqual({ b: 3 });
  });
});

describe("schemaSectionSummary", () => {
  const [repository, access, sync] = splitSchemaSections({ schema });

  it("names the set values, enum labels and durations in field order", () => {
    const value = { target: "acme/infra", pathPattern: "*.yaml", syncInterval: 600, mode: "b" };
    expect(schemaSectionSummary({ section: repository!, value })).toBe("acme/infra, *.yaml");
    expect(schemaSectionSummary({ section: sync!, value })).toBe("Every 10 minutes, Mode B");
  });

  it("never shows a secret, only whether it is set or stored", () => {
    expect(schemaSectionSummary({ section: access!, value: {} })).toBe("No access token");
    expect(schemaSectionSummary({ section: access!, value: {}, keptSecrets: ["authToken"] })).toBe(
      "Access token stored",
    );
    expect(schemaSectionSummary({ section: access!, value: { authToken: "ghp_x" } })).toBe("Access token set");
  });

  it("counts the entries of a list and names a time that is not a rhythm", () => {
    const section = splitSchemaSections({
      schema: {
        type: "object",
        properties: {
          namespaces: { type: "array", title: "Namespaces", items: { type: "string" } },
          timeoutMs: { type: "number", title: "Timeout", "x-duration": { storedAs: "ms" } },
        },
      } as unknown as JsonSchema,
    })[0]!;
    expect(schemaSectionSummary({ section, value: { namespaces: ["a"], timeoutMs: 30_000 } })).toBe(
      "1 namespace, Timeout 30 seconds",
    );
    expect(schemaSectionSummary({ section, value: { namespaces: ["a", "b"] } })).toBe("2 namespaces");
  });

  it("says what is missing instead of a default next to it (Vault before setup)", () => {
    const section = splitSchemaSections({
      schema: {
        type: "object",
        properties: {
          address: { type: "string", title: "Vault address" },
          role: { type: "string", title: "Role ID" },
          mount: { type: "string", title: "KV mount", default: "secret" },
        },
        required: ["address", "role", "mount"],
      } as unknown as JsonSchema,
    })[0]!;
    expect(schemaSectionSummary({ section, value: { mount: "secret" } })).toBe(
      "Not filled in yet: Vault address, role ID",
    );
    expect(schemaSectionSummary({ section, value: { address: " ", role: "r", mount: "secret" } })).toBe(
      "Not filled in yet: Vault address",
    );
    expect(schemaSectionSummary({ section, value: { address: "https://v", role: "r", mount: "secret" } })).toBe(
      "https://v, r, secret",
    );
  });

  it("says Not set yet when nothing is set and nothing is required", () => {
    const section = splitSchemaSections({
      schema: { type: "object", properties: { note: { type: "string", title: "Note" } } } as unknown as JsonSchema,
    })[0]!;
    expect(schemaSectionSummary({ section, value: {} })).toBe("Not set yet");
    expect(schemaSectionSummary({ section: repository!, value: {} })).toBe(
      "Not filled in yet: Target, path pattern",
    );
  });
});

describe("schemaSectionIssues", () => {
  const sections = splitSchemaSections({ schema });

  it("maps every invalid field to its own section, in section order, naming the field", () => {
    const issues = schemaSectionIssues({
      sections,
      idPrefix: "x-field",
      value: { target: "", pathPattern: "ok", syncInterval: 5, mode: "a" },
    });
    expect(issues.map((issue) => [issue.section, issue.anchor])).toEqual([
      ["repository", "x-field-target"],
      ["sync", "x-field-syncInterval"],
    ]);
    expect(issues[0]!.message).toBe("Enter a target");
    expect(issues[1]!.message).toBe("Sync every: enter 60 or more");
  });

  it("has nothing to fix for a valid config", () => {
    expect(
      schemaSectionIssues({
        sections,
        idPrefix: "x-field",
        value: { target: "a", pathPattern: "b", syncInterval: 600 },
      }),
    ).toEqual([]);
  });

  it("anchors a nested error on its own field", () => {
    const nested = {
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
    } as unknown as JsonSchema;
    const issues = schemaSectionIssues({
      sections: splitSchemaSections({ schema: nested }),
      idPrefix: "p",
      value: { allowList: [{ name: "ok" }, { name: "" }] },
    });
    expect(issues.map((issue) => issue.anchor)).toEqual(["p-allowList[1].name"]);
    expect(issues[0]!.message).toBe("Allow list 2: enter a name");
  });
});

describe("field anchors", () => {
  it("builds the form's DOM id from a validation path", () => {
    expect(schemaFieldAnchor({ idPrefix: "p", path: "target" })).toBe("p-target");
    expect(schemaFieldAnchor({ idPrefix: "p", path: "team.id" })).toBe("p-team.id");
    expect(schemaFieldAnchor({ idPrefix: "p", path: "list.0.name" })).toBe("p-list[0].name");
    expect(schemaFieldAnchor({ idPrefix: "p", path: "matrix.1.2" })).toBe("p-matrix[1][2]");
  });
});
