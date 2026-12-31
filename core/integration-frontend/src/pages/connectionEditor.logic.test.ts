import { beforeAll, describe, expect, it } from "bun:test";
import { loadAjv } from "@checkstack/ui";
import type { JsonSchema } from "@checkstack/ui";
import {
  connectionEditorDirty,
  connectionEditorIssues,
  connectionKeptSecrets,
  connectionSaveSummary,
  connectionSettingsSummary,
  connectionTestPlan,
} from "./connectionEditor.logic";

// Ajv loads lazily in the app (forms prime it on mount); prime it for sync calls.
beforeAll(async () => {
  await loadAjv();
});

const schema: JsonSchema = {
  type: "object",
  properties: {
    baseUrl: { type: "string", title: "Base URL", minLength: 1 },
    apiToken: { type: "string", title: "API token", "x-secret": true },
    verifyTls: { type: "boolean", title: "Verify TLS" },
  },
  required: ["baseUrl", "apiToken"],
};

describe("connectionEditorIssues", () => {
  it("asks for a name and every missing setting, anchored on the field", () => {
    const issues = connectionEditorIssues({ name: " ", schema, value: {}, keepExistingSecretFields: [] });
    expect(issues.map((issue) => [issue.section, issue.anchor])).toEqual([
      ["connection", "ic-name"],
      ["settings", "ic-field-baseUrl"],
      ["settings", "ic-field-apiToken"],
    ]);
    expect(issues[0]!.message).toBe("Enter a connection name.");
    expect(issues[1]!.message).toContain("Base URL");
  });

  it("accepts a blank stored secret when editing", () => {
    expect(
      connectionEditorIssues({
        name: "Prod Jira",
        schema,
        value: { baseUrl: "https://jira" },
        keepExistingSecretFields: ["apiToken"],
      }),
    ).toEqual([]);
  });
});

describe("connectionSettingsSummary", () => {
  it("names set values and never shows a secret", () => {
    expect(
      connectionSettingsSummary({
        schema,
        value: { baseUrl: "https://jira", apiToken: "abc", verifyTls: true },
        keepExistingSecretFields: [],
      }),
    ).toBe("https://jira, API token set, Verify TLS");
    expect(
      connectionSettingsSummary({ schema, value: { baseUrl: "https://jira" }, keepExistingSecretFields: ["apiToken"] }),
    ).toBe("https://jira, API token stored");
    expect(connectionSettingsSummary({ schema, value: {}, keepExistingSecretFields: [] })).toBe("Nothing set yet");
  });
});

describe("connectionSaveSummary", () => {
  it("says what can use it, as the provider tells (DEF-54)", () => {
    expect(
      connectionSaveSummary({ mode: "create", providerName: "GoAlert", usedBy: "On-call schedules", name: "" }),
    ).toBe("Adds the GoAlert connection. On-call schedules can use it right away.");
  });

  it("says what saving does", () => {
    expect(connectionSaveSummary({ mode: "create", providerName: "Jira", usedBy: "Automations", name: "Prod Jira" })).toBe(
      'Adds the Jira connection "Prod Jira". Automations can use it right away.',
    );
    expect(connectionSaveSummary({ mode: "edit", providerName: "Jira", usedBy: "Automations", name: "" })).toBe(
      "Saves the Jira connection. Whatever uses it picks up the change.",
    );
  });
});

describe("connectionEditorDirty", () => {
  const initial = { name: "Prod", config: { baseUrl: "https://jira" } };
  it("treats a blank secret like a missing one and reports real changes", () => {
    expect(connectionEditorDirty({ initial, value: { name: "Prod ", config: { baseUrl: "https://jira", apiToken: "" } } })).toBe(false);
    expect(connectionEditorDirty({ initial, value: { name: "Prod 2", config: initial.config } })).toBe(true);
    expect(connectionEditorDirty({ initial, value: { name: "Prod", config: { baseUrl: "https://x" } } })).toBe(true);
  });
});

describe("connectionTestPlan", () => {
  it("tests a new connection as drafted", () => {
    expect(connectionTestPlan({ mode: "create", value: {}, keepExistingSecretFields: [], configDirty: true })).toEqual({
      kind: "draft",
    });
  });

  it("tests the saved connection while a stored secret is kept, and flags unsaved changes", () => {
    expect(
      connectionTestPlan({ mode: "edit", value: {}, keepExistingSecretFields: ["apiToken"], configDirty: false }),
    ).toEqual({ kind: "saved", stale: false });
    expect(
      connectionTestPlan({ mode: "edit", value: {}, keepExistingSecretFields: ["apiToken"], configDirty: true }),
    ).toEqual({ kind: "saved", stale: true });
  });

  it("tests an edited draft that re-enters every secret as drafted", () => {
    expect(
      connectionTestPlan({
        mode: "edit",
        value: { apiToken: "new" },
        keepExistingSecretFields: ["apiToken"],
        configDirty: true,
      }),
    ).toEqual({ kind: "draft" });
  });
});

describe("connectionKeptSecrets", () => {
  it("keeps only the secrets the connection stores", () => {
    expect(
      connectionKeptSecrets({ mode: "edit", connection: { storedSecretFields: ["apiToken"] } }),
    ).toEqual(["apiToken"]);
  });
  it("leaves an optional secret that was never saved empty", () => {
    expect(
      connectionKeptSecrets({ mode: "edit", connection: { storedSecretFields: [] } }),
    ).toEqual([]);
  });
  it("keeps nothing on create", () => {
    expect(
      connectionKeptSecrets({ mode: "create", connection: { storedSecretFields: ["apiToken"] } }),
    ).toEqual([]);
  });
});
