import { describe, expect, it } from "bun:test";
import { githubProviderForm } from "@checkstack/gitops-common";
import type { JsonSchema } from "@checkstack/ui";
import {
  prepareProviderConfig,
  providerInitialConfig,
  providerKeptSecrets,
  providerSaveErrors,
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
