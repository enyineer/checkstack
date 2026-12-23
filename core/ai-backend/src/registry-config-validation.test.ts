import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  field,
  defineAccessRule,
  defineConfigRegistry,
  proc as typedProc,
  registryConfig,
} from "@checkstack/common";
import {
  Versioned,
  migrationChain,
  type ConfigRegistryValidator,
} from "@checkstack/backend-api";
import type { AnyContractProcedure } from "@orpc/contract";
import { stubRpcClient } from "@checkstack/test-utils-backend";
import {
  collectRegistryConfigFields,
  validateRegistryConfigs,
  type RegistryConfigValidators,
} from "./registry-config-validation";
import { buildProjectedTool } from "./projection";
import { ToolValidationError } from "@checkstack/ai-backend-api";
import { OpenAiCompatibleConnectionSchema } from "./openai-provider";

const providers = defineConfigRegistry({
  plugin: { pluginId: "test" },
  id: "providers",
  label: "Test provider",
});

const jiraSchema = z.object({
  baseUrl: z.string().url(),
  email: z.string().min(1),
  apiToken: field.secret({ label: "API token" }).min(1),
  timeoutSeconds: z.number().int().min(1).max(60).default(10),
});

const CreateInput = z.object({
  providerId: z.string(),
  name: z.string(),
  config: registryConfig({ registry: providers, typeField: "providerId" }),
});

const PatchInput = z.object({
  id: z.string(),
  updates: z.object({
    config: registryConfig({
      registry: providers,
      objectIdField: "id",
      mode: "patch",
      secretsKept: true,
    }).optional(),
  }),
});

const ReplaceKeepingSecrets = z.object({
  id: z.string(),
  config: registryConfig({
    registry: providers,
    typeField: "id",
    secretsKept: true,
  }).optional(),
});

const validator: ConfigRegistryValidator = {
  registry: providers,
  schemaOf: ({ typeId }) => (typeId === "jira.jira" ? jiraSchema : undefined),
  typeIds: () => ["jira.jira"],
  typeOfObject: async ({ objectId }) =>
    objectId === "conn-1" ? "jira.jira" : undefined,
};

const validators: RegistryConfigValidators = {
  get: (id) => (id === providers.id ? validator : undefined),
};

const validConfig = {
  baseUrl: "https://example.atlassian.net",
  email: "ops@example.com",
  apiToken: "token",
};

async function issuesFor(schema: z.ZodType, input: unknown) {
  return validateRegistryConfigs({
    fields: collectRegistryConfigFields({ schema }),
    input,
    validators,
  });
}

describe("collectRegistryConfigFields", () => {
  test("finds top-level and nested markers with their hints", () => {
    expect(collectRegistryConfigFields({ schema: CreateInput })).toEqual([
      {
        path: ["config"],
        hint: { registry: "test.providers", mode: "replace", typeField: "providerId" },
      },
    ]);
    expect(collectRegistryConfigFields({ schema: PatchInput })).toEqual([
      {
        path: ["updates", "config"],
        hint: {
          registry: "test.providers",
          mode: "patch",
          secretsKept: true,
          objectIdField: "id",
        },
      },
    ]);
  });

  test("an input without markers has no fields", () => {
    expect(
      collectRegistryConfigFields({ schema: z.object({ id: z.string() }) }),
    ).toEqual([]);
    expect(collectRegistryConfigFields({ schema: undefined })).toEqual([]);
  });
});

describe("validateRegistryConfigs", () => {
  test("a valid config has no issues", async () => {
    expect(
      await issuesFor(CreateInput, {
        providerId: "jira.jira",
        name: "Jira",
        config: validConfig,
      }),
    ).toEqual([]);
  });

  test("an unknown part id is reported at the type field with the known ids", async () => {
    const issues = await issuesFor(CreateInput, {
      providerId: "jira.jria",
      name: "Jira",
      config: validConfig,
    });
    expect(issues).toEqual([
      {
        path: ["providerId"],
        message: 'Unknown test provider "jira.jria". Use one of: "jira.jira".',
      },
    ]);
  });

  test("reports every issue at once, each with a path and a fix", async () => {
    const issues = await issuesFor(CreateInput, {
      providerId: "jira.jira",
      name: "Jira",
      config: { baseUrl: "not a url", timeoutSeconds: 600, project: "OPS" },
    });
    const byPath = Object.fromEntries(
      issues.map((issue) => [issue.path.join("."), issue.message]),
    );
    expect(Object.keys(byPath).toSorted()).toEqual([
      "config.apiToken",
      "config.baseUrl",
      "config.email",
      "config.project",
      "config.timeoutSeconds",
    ]);
    expect(byPath["config.project"]).toContain('has no field "project". Remove it');
    expect(byPath["config.email"]).toContain("Set it to a value of type string");
    expect(byPath["config.timeoutSeconds"]).toContain("Change the value to fit the limit.");
    expect(byPath["config.baseUrl"]).toContain("Write it in the url format.");
  });

  test("a config that is not an object is reported", async () => {
    const issues = await validateRegistryConfigs({
      fields: collectRegistryConfigFields({ schema: CreateInput }),
      input: { providerId: "jira.jira", name: "Jira", config: "x" },
      validators,
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toEqual(["config"]);
  });

  test("a patch checks only the fields sent, the part comes from the object", async () => {
    expect(
      await issuesFor(PatchInput, {
        id: "conn-1",
        updates: { config: { email: "new@example.com" } },
      }),
    ).toEqual([]);
    const issues = await issuesFor(PatchInput, {
      id: "conn-1",
      updates: { config: { email: 5 } },
    });
    expect(issues.map((issue) => issue.path)).toEqual([
      ["updates", "config", "email"],
    ]);
  });

  test("a patch of a missing object is reported at the id", async () => {
    const issues = await issuesFor(PatchInput, {
      id: "conn-404",
      updates: { config: { email: "x@example.com" } },
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toEqual(["id"]);
  });

  test("an update keeping stored secrets accepts an omitted secret, nothing else", async () => {
    expect(
      await issuesFor(ReplaceKeepingSecrets, {
        id: "jira.jira",
        config: { baseUrl: "https://example.atlassian.net", email: "a@b.co" },
      }),
    ).toEqual([]);
    const issues = await issuesFor(ReplaceKeepingSecrets, {
      id: "jira.jira",
      config: { baseUrl: "https://example.atlassian.net" },
    });
    expect(issues.map((issue) => issue.path)).toEqual([["config", "email"]]);
  });

  test("an omitted config or an unregistered registry is not checked", async () => {
    expect(await issuesFor(ReplaceKeepingSecrets, { id: "jira.jira" })).toEqual([]);
    expect(
      await validateRegistryConfigs({
        fields: collectRegistryConfigFields({ schema: CreateInput }),
        input: { providerId: "jira.jira", name: "x", config: { nope: 1 } },
        validators: { get: () => undefined },
      }),
    ).toEqual([]);
  });
});

describe("configs inside array items (layout blocks)", () => {
  const LayoutInput = z.object({
    id: z.string(),
    draftLayout: z
      .array(
        z.object({
          id: z.string(),
          type: z.string(),
          config: registryConfig({ registry: providers, typeKey: "type" }).optional(),
        }),
      )
      .max(10)
      .optional(),
  });

  test("collects the marker with an array-items segment", () => {
    expect(collectRegistryConfigFields({ schema: LayoutInput })).toEqual([
      {
        path: ["draftLayout", "*", "config"],
        hint: { registry: "test.providers", mode: "replace", typeKey: "type" },
      },
    ]);
  });

  test("validates every item against the part its sibling type names", async () => {
    const issues = await issuesFor(LayoutInput, {
      id: "p1",
      draftLayout: [
        { id: "a", type: "jira.jira", config: validConfig },
        { id: "b", type: "jira.jira", config: { ...validConfig, email: 5 } },
        { id: "c", type: "jira.jria", config: {} },
        { id: "d", type: "jira.jira" },
      ],
    });
    expect(issues.map((issue) => issue.path.join("."))).toEqual([
      "draftLayout.1.config.email",
      "draftLayout.2.type",
    ]);
    expect(issues[1]?.message).toContain('Unknown test provider "jira.jria"');
  });

  test("an omitted layout has nothing to check", async () => {
    expect(await issuesFor(LayoutInput, { id: "p1" })).toEqual([]);
  });
});

describe("generated dry run", () => {
  const manage = defineAccessRule({ plugin: { pluginId: "test" }, label: "Connection", labelPlural: "Connections", resource: "connection", level: "manage", description: "Manage connections" });
  const createConnection = typedProc({
    operationType: "mutation",
    userType: "authenticated",
    docs: { summary: "Create a connection" },
    access: [manage],
    instanceAccess: { by: "global" },
    ai: { title: "Create connection", effect: "mutate", description: "Create a connection." },
  } as never).input(CreateInput) as unknown as AnyContractProcedure;

  const principal = { type: "user" as const, id: "u1", accessRules: [] };

  test("rejects an invalid config with every issue before the card", async () => {
    const tool = buildProjectedTool({
      procedure: createConnection,
      pluginId: "test",
      procedureKey: "createConnection",
      exposure: { title: "Test tool", effect: "mutate", description: "Create a connection." },
      registryValidators: validators,
    });
    const error = await Promise.resolve()
      .then(() =>
        tool.dryRun?.({
          input: { providerId: "jira.jira", name: "Jira", config: { baseUrl: "x" } },
          principal,
          rpcClient: stubRpcClient({ forPlugin: () => ({}) }),
        }),
      )
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ToolValidationError);
    const issues = (error as ToolValidationError).issues;
    expect(issues.map((issue) => issue.path.join("."))).toEqual([
      "config.baseUrl",
      "config.email",
      "config.apiToken",
    ]);
  });

  test("passes a valid config through to the preview", async () => {
    const tool = buildProjectedTool({
      procedure: createConnection,
      pluginId: "test",
      procedureKey: "createConnection",
      exposure: { title: "Test tool", effect: "mutate", description: "Create a connection." },
      registryValidators: validators,
    });
    const preview = await tool.dryRun?.({
      input: { providerId: "jira.jira", name: "Jira", config: validConfig },
      principal,
      rpcClient: stubRpcClient({ forPlugin: () => ({}) }),
    });
    expect(preview?.summary).toBe("Create a connection.");
  });
});

describe("integration dry run with the real OpenAI-compatible connection schema", () => {
  const aiProviders: RegistryConfigValidators = {
    get: (id) =>
      id === providers.id
        ? {
            registry: providers,
            schemaOf: ({ typeId }) =>
              typeId === "ai.openai-compatible" ? OpenAiCompatibleConnectionSchema : undefined,
            typeIds: () => ["ai.openai-compatible"],
            typeOfObject: async () => undefined,
          }
        : undefined,
  };
  const valid = {
    baseUrl: "https://api.openai.com/v1",
    apiKey: "sk-test",
    defaultModel: "gpt-4o-mini",
  };

  async function aiIssues(config: Record<string, unknown>) {
    return validateRegistryConfigs({
      fields: collectRegistryConfigFields({ schema: CreateInput }),
      input: { providerId: "ai.openai-compatible", name: "AI", config },
      validators: aiProviders,
    });
  }

  test("a labelled model family and a duration spend cap validate", async () => {
    expect(
      await aiIssues({
        ...valid,
        modelFamily: "anthropic",
        spendCap: { tokenBudget: 1000, windowMinutes: 60 },
      }),
    ).toEqual([]);
  });

  test("a model family outside the enum is rejected at its path", async () => {
    const issues = await aiIssues({ ...valid, modelFamily: "gpt" });
    expect(issues.map((issue) => issue.path.join("."))).toEqual(["config.modelFamily"]);
  });

  test("a spend cap window that is not a whole number of minutes is rejected", async () => {
    const issues = await aiIssues({
      ...valid,
      spendCap: { tokenBudget: 1000, windowMinutes: 1.5 },
    });
    expect(issues.map((issue) => issue.path.join("."))).toEqual([
      "config.spendCap.windowMinutes",
    ]);
  });
});

describe("validateRegistryConfigs: older stored shapes", () => {
  const V2 = z.object({ url: z.string().url() });
  const versioned = new Versioned<{ url: string }>({
    version: 2,
    schema: V2,
    migrations: migrationChain<{ baseUrl: string }>()
      .step({
        fromVersion: 1,
        toVersion: 2,
        description: "baseUrl -> url",
        migrate: (data: { baseUrl: string }) => ({ url: data.baseUrl }),
      }),
  });
  const migratingValidator: ConfigRegistryValidator = {
    registry: providers,
    schemaOf: ({ typeId }) => (typeId === "jira.jira" ? V2 : undefined),
    configOf: ({ typeId }) => (typeId === "jira.jira" ? versioned : undefined),
    typeIds: () => ["jira.jira"],
  };
  const migratingValidators: RegistryConfigValidators = {
    get: (id) => (id === providers.id ? migratingValidator : undefined),
  };
  const run = (config: Record<string, unknown>) =>
    validateRegistryConfigs({
      fields: collectRegistryConfigFields({ schema: CreateInput }),
      input: { providerId: "jira.jira", name: "x", config },
      validators: migratingValidators,
    });

  test("accepts a config written in an older version of the schema", async () => {
    expect(await run({ baseUrl: "https://example.test" })).toEqual([]);
  });

  test("still accepts the current shape", async () => {
    expect(await run({ url: "https://example.test" })).toEqual([]);
  });

  test("rejects a config no version of the schema accepts", async () => {
    expect((await run({ nonsense: 1 })).length).toBeGreaterThan(0);
    expect((await run({ baseUrl: "not a url" })).length).toBeGreaterThan(0);
  });
});
