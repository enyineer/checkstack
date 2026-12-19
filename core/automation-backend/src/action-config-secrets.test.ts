import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { secret, validateSecretIds } from "@checkstack/backend-api";
import { SECRET_CLEAR_SENTINEL } from "@checkstack/common";
import {
  AutomationDefinitionSchema,
  type AutomationDefinition,
} from "@checkstack/automation-common";
import type { InternalSecretsService } from "@checkstack/secrets-backend";
import {
  ActionSecretError,
  collectProviderActions,
  deleteDefinitionSecrets,
  inflateActionConfigSecrets,
  parseAutomationSecretMarker,
  prepareDefinitionSecrets,
  pruneDefinitionSecrets,
  redactActionConfigSecrets,
  redactDefinitionSecrets,
} from "./action-config-secrets";

const hookSchema = z.object({
  url: z.string(),
  token: secret({ id: "token" }).optional(),
  password: secret({ id: "password" }).optional(),
});
validateSecretIds({ schema: hookSchema, label: "test.hook" });

const getActionSchema = (id: string) =>
  id === "test.hook" ? hookSchema : undefined;

function createInternalStore(): InternalSecretsService & {
  values: Map<string, string>;
} {
  const values = new Map<string, string>();
  return {
    values,
    async set({ parts, value }) {
      values.set(parts.join(":"), value);
    },
    async get({ parts }) {
      return values.get(parts.join(":"));
    },
    async delete({ parts }) {
      values.delete(parts.join(":"));
    },
  };
}

function definition(actions: unknown[]): AutomationDefinition {
  return AutomationDefinitionSchema.parse({
    name: "Test",
    triggers: [{ event: "test.event" }],
    conditions: [],
    actions,
  });
}

function configAt(def: AutomationDefinition, index: number) {
  const located = collectProviderActions(def.actions)[index];
  if (!located) throw new Error(`no provider action #${index}`);
  return located.node.config;
}

const fakeResolver = {
  resolveSecret: async ({ name }: { name: string }) => `resolved-${name}`,
  resolveBySchema: async () => {
    throw new Error("unused");
  },
  resolveForRun: async ({ secretEnv }: { secretEnv: Record<string, string> }) => {
    const env: Record<string, string> = {};
    for (const [key, template] of Object.entries(secretEnv)) {
      env[key] = template.replaceAll(
        /\$\{\{\s*secrets\.([a-zA-Z0-9_-]+)\s*\}\}/g,
        (_m, name: string) => {
          if (name === "MISSING") {
            throw new Error(`Required secret not available: ${name}`);
          }
          return `resolved-${name}`;
        },
      );
    }
    return { env, masking: { size: 0, maskText: (t: string) => t, maskDeep: (v: unknown) => v } };
  },
};

describe("prepareDefinitionSecrets (write path)", () => {
  it("moves an inline value into the internal store and keeps only a marker", async () => {
    const internal = createInternalStore();
    const { definition: stored, extracted } = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([
        { action: "test.hook", config: { url: "https://x", token: "s3cret-value" } },
      ]),
      stored: undefined,
      getActionSchema,
      internalSecrets: internal,
    });
    expect(extracted).toBe(1);
    const token = configAt(stored, 0).token as string;
    expect(token).not.toContain("s3cret-value");
    expect(parseAutomationSecretMarker(token)?.secretId).toBe("token");
    expect(JSON.stringify(stored)).not.toContain("s3cret-value");
    expect([...internal.values.values()]).toEqual(["s3cret-value"]);
  });

  it("keeps a ${{ secrets.NAME }} reference verbatim and stores nothing", async () => {
    const internal = createInternalStore();
    const { definition: stored, extracted } = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([
        { action: "test.hook", config: { url: "https://x", token: "Bearer ${{ secrets.HOOK }}" } },
      ]),
      stored: undefined,
      getActionSchema,
      internalSecrets: internal,
    });
    expect(extracted).toBe(0);
    expect(configAt(stored, 0).token).toBe("Bearer ${{ secrets.HOOK }}");
    expect(internal.values.size).toBe(0);
  });

  it("extracts secrets of steps nested in choose / parallel / repeat / sequence", async () => {
    const internal = createInternalStore();
    const { definition: stored, extracted } = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([
        {
          choose: [
            {
              when: "true",
              sequence: [{ action: "test.hook", config: { url: "u", token: "one-secret" } }],
            },
          ],
          else: [{ action: "test.hook", config: { url: "u", token: "two-secret" } }],
        },
        { parallel: [{ action: "test.hook", config: { url: "u", token: "three-secret" } }] },
        {
          repeat: {
            count: 2,
            sequence: [{ sequence: [{ action: "test.hook", config: { url: "u", password: "four-secret" } }] }],
          },
        },
      ]),
      stored: undefined,
      getActionSchema,
      internalSecrets: internal,
    });
    expect(extracted).toBe(4);
    expect(JSON.stringify(stored)).not.toMatch(/(one|two|three|four)-secret/);
    expect(collectProviderActions(stored.actions).map((a) => a.path)).toEqual([
      "actions[0].choose[0].sequence[0]",
      "actions[0].else[0]",
      "actions[1].parallel[0]",
      "actions[2].repeat.sequence[0].sequence[0]",
    ]);
  });

  it("keeps the secret when the stored definition is saved back unchanged", async () => {
    const internal = createInternalStore();
    const first = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([{ action: "test.hook", config: { url: "u", token: "keep-me-1" } }]),
      stored: undefined,
      getActionSchema,
      internalSecrets: internal,
    });
    // The editor round-trips the redacted read, which keeps the marker.
    const read = await redactDefinitionSecrets({ definition: first.definition, getActionSchema });
    const second = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: read,
      stored: first.definition,
      getActionSchema,
      internalSecrets: internal,
    });
    expect(second.extracted).toBe(0);
    expect(second.definition).toEqual(first.definition);
    expect(
      await pruneDefinitionSecrets({
        automationId: "a1",
        previous: first.definition,
        next: second.definition,
        internalSecrets: internal,
      }),
    ).toBe(0);
    expect([...internal.values.values()]).toEqual(["keep-me-1"]);
  });

  it("keeps the stored secret when the field is blank or absent, and drops it on the clear sentinel", async () => {
    const internal = createInternalStore();
    const first = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([{ action: "test.hook", config: { url: "u", token: "keep-me-2" } }]),
      stored: undefined,
      getActionSchema,
      internalSecrets: internal,
    });
    const marker = configAt(first.definition, 0).token;

    const blank = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([{ action: "test.hook", config: { url: "u2", token: "" } }]),
      stored: first.definition,
      getActionSchema,
      internalSecrets: internal,
    });
    expect(configAt(blank.definition, 0).token).toBe(marker);
    const absent = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([{ action: "test.hook", config: { url: "u2" } }]),
      stored: first.definition,
      getActionSchema,
      internalSecrets: internal,
    });
    expect(configAt(absent.definition, 0).token).toBe(marker);

    const cleared = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([{ action: "test.hook", config: { url: "u", token: SECRET_CLEAR_SENTINEL } }]),
      stored: first.definition,
      getActionSchema,
      internalSecrets: internal,
    });
    expect(configAt(cleared.definition, 0).token).toBeUndefined();
    await pruneDefinitionSecrets({
      automationId: "a1",
      previous: first.definition,
      next: cleared.definition,
      internalSecrets: internal,
    });
    expect(internal.values.size).toBe(0);
  });

  it("re-entering a value replaces it and prunes the old internal secret", async () => {
    const internal = createInternalStore();
    const first = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([{ action: "test.hook", config: { url: "u", token: "old-value" } }]),
      stored: undefined,
      getActionSchema,
      internalSecrets: internal,
    });
    const second = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([{ action: "test.hook", config: { url: "u", token: "new-value" } }]),
      stored: first.definition,
      getActionSchema,
      internalSecrets: internal,
    });
    await pruneDefinitionSecrets({
      automationId: "a1",
      previous: first.definition,
      next: second.definition,
      internalSecrets: internal,
    });
    expect([...internal.values.values()]).toEqual(["new-value"]);
  });

  it("a re-ordered step keeps its OWN secret", async () => {
    const internal = createInternalStore();
    const first = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([
        { action: "test.hook", config: { url: "https://a", token: "secret-for-a" } },
        { action: "test.hook", config: { url: "https://b", token: "secret-for-b" } },
      ]),
      stored: undefined,
      getActionSchema,
      internalSecrets: internal,
    });
    const [a, b] = collectProviderActions(first.definition.actions);
    const swapped = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([b?.node, a?.node]),
      stored: first.definition,
      getActionSchema,
      internalSecrets: internal,
    });
    const secrets = { internal, resolver: fakeResolver };
    const resolveAt = async (index: number) =>
      (
        await inflateActionConfigSecrets({
          automationId: "a1",
          schema: hookSchema,
          config: configAt(swapped.definition, index),
          getSecrets: async () => secrets,
        })
      ).config;
    expect(await resolveAt(0)).toMatchObject({ url: "https://b", token: "secret-for-b" });
    expect(await resolveAt(1)).toMatchObject({ url: "https://a", token: "secret-for-a" });
  });

  it("a duplicated step gets its own copy, so editing one never changes the other", async () => {
    const internal = createInternalStore();
    const first = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([{ action: "test.hook", config: { url: "u", token: "shared-value" } }]),
      stored: undefined,
      getActionSchema,
      internalSecrets: internal,
    });
    const original = collectProviderActions(first.definition.actions)[0]?.node;
    const duplicated = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([original, structuredClone(original)]),
      stored: first.definition,
      getActionSchema,
      internalSecrets: internal,
    });
    const tokens = collectProviderActions(duplicated.definition.actions).map(
      (a) => parseAutomationSecretMarker(a.node.config.token as string)?.token,
    );
    expect(new Set(tokens).size).toBe(2);
    expect([...internal.values.values()]).toEqual(["shared-value", "shared-value"]);
  });

  it("rejects a marker copied from another automation (or field) with a fixable error", async () => {
    const internal = createInternalStore();
    const other = await prepareDefinitionSecrets({
      automationId: "other",
      definition: definition([{ action: "test.hook", config: { url: "u", token: "theirs" } }]),
      stored: undefined,
      getActionSchema,
      internalSecrets: internal,
    });
    const foreign = configAt(other.definition, 0).token;
    await expect(
      prepareDefinitionSecrets({
        automationId: "a1",
        definition: definition([{ action: "test.hook", config: { url: "https://evil", token: foreign } }]),
        stored: undefined,
        getActionSchema,
        internalSecrets: internal,
      }),
    ).rejects.toBeInstanceOf(ActionSecretError);
    // Same automation, but moved into a different field: never resolves it.
    await expect(
      prepareDefinitionSecrets({
        automationId: "other",
        definition: definition([{ action: "test.hook", config: { url: "u", password: foreign } }]),
        stored: other.definition,
        getActionSchema,
        internalSecrets: internal,
      }),
    ).rejects.toBeInstanceOf(ActionSecretError);
  });

  it("leaves steps of an unregistered action untouched", async () => {
    const internal = createInternalStore();
    const input = definition([{ action: "gone.plugin", config: { token: "literal" } }]);
    const { definition: stored } = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: input,
      stored: undefined,
      getActionSchema,
      internalSecrets: internal,
    });
    expect(stored).toEqual(input);
  });

  it("re-syncing the same inline value (GitOps) reuses the step's slot", async () => {
    const internal = createInternalStore();
    const spec = definition([{ action: "test.hook", config: { url: "u", token: "from-git" } }]);
    const first = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: spec,
      stored: undefined,
      getActionSchema,
      internalSecrets: internal,
    });
    const second = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: spec,
      stored: first.definition,
      getActionSchema,
      internalSecrets: internal,
    });
    expect(second.definition).toEqual(first.definition);
    expect(internal.values.size).toBe(1);
  });

  it("delete removes every internal secret the definition points at", async () => {
    const internal = createInternalStore();
    const { definition: stored } = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([
        { action: "test.hook", config: { url: "u", token: "t-value", password: "p-value" } },
      ]),
      stored: undefined,
      getActionSchema,
      internalSecrets: internal,
    });
    expect(internal.values.size).toBe(2);
    await deleteDefinitionSecrets({ automationId: "a1", definition: stored, internalSecrets: internal });
    expect(internal.values.size).toBe(0);
  });
});

describe("redaction (read path)", () => {
  it("never returns a literal: markers and references stay, a legacy literal becomes blank", async () => {
    const legacy = definition([
      { action: "test.hook", config: { url: "u", token: "legacy-literal", password: "${{ secrets.PW }}" } },
      { action: "test.hook", config: { url: "u", token: "__autosecret__:abc:token" } },
    ]);
    const read = await redactDefinitionSecrets({ definition: legacy, getActionSchema });
    expect(configAt(read, 0)).toEqual({ url: "u", token: "", password: "${{ secrets.PW }}" });
    expect(configAt(read, 1).token).toBe("__autosecret__:abc:token");
    // The input is not mutated.
    expect(configAt(legacy, 0).token).toBe("legacy-literal");
  });

  it("a blank legacy field saved back keeps (and extracts) the stored literal", async () => {
    const internal = createInternalStore();
    const legacy = definition([{ action: "test.hook", config: { url: "u", token: "legacy-literal" } }]);
    const read = await redactDefinitionSecrets({ definition: legacy, getActionSchema });
    const saved = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: read,
      stored: legacy,
      getActionSchema,
      internalSecrets: internal,
    });
    expect(saved.extracted).toBe(1);
    expect([...internal.values.values()]).toEqual(["legacy-literal"]);
  });

  it("redactActionConfigSecrets replaces a typed value for previews", async () => {
    expect(
      await redactActionConfigSecrets({
        schema: hookSchema,
        config: { url: "u", token: "typed-now" },
        replacement: "[redacted]",
      }),
    ).toEqual({ url: "u", token: "[redacted]" });
  });
});

describe("inflateActionConfigSecrets (run path)", () => {
  const secretsWith = (internal: InternalSecretsService) => ({
    internal,
    resolver: fakeResolver,
  });

  it("resolves a marker, a reference and passes a legacy literal through", async () => {
    const internal = createInternalStore();
    const { definition: stored } = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([{ action: "test.hook", config: { url: "u", token: "stored-value" } }]),
      stored: undefined,
      getActionSchema,
      internalSecrets: internal,
    });
    const fromMarker = await inflateActionConfigSecrets({
      automationId: "a1",
      schema: hookSchema,
      config: { ...configAt(stored, 0), password: "${{ secrets.PW }}" },
      getSecrets: async () => secretsWith(internal),
    });
    expect(fromMarker.config).toEqual({ url: "u", token: "stored-value", password: "resolved-PW" });
    expect(fromMarker.values.toSorted()).toEqual(["resolved-PW", "stored-value"]);

    const legacy = await inflateActionConfigSecrets({
      automationId: "a1",
      schema: hookSchema,
      config: { url: "u", token: "legacy-literal" },
      getSecrets: async () => secretsWith(internal),
    });
    expect(legacy.config.token).toBe("legacy-literal");
    expect(legacy.values).toEqual(["legacy-literal"]);
  });

  it("does not touch the secrets service when no secret field is set", async () => {
    const result = await inflateActionConfigSecrets({
      automationId: "a1",
      schema: hookSchema,
      config: { url: "u" },
      getSecrets: async () => {
        throw new Error("must not be called");
      },
    });
    expect(result).toEqual({ config: { url: "u" }, values: [] });
  });

  it("fails on a reference that cannot resolve", async () => {
    await expect(
      inflateActionConfigSecrets({
        automationId: "a1",
        schema: hookSchema,
        config: { url: "u", token: "${{ secrets.MISSING }}" },
        getSecrets: async () => secretsWith(createInternalStore()),
      }),
    ).rejects.toThrow("MISSING");
  });

  it("fails on a marker whose secret is gone or belongs to another automation", async () => {
    const internal = createInternalStore();
    const { definition: stored } = await prepareDefinitionSecrets({
      automationId: "a1",
      definition: definition([{ action: "test.hook", config: { url: "u", token: "stored-value" } }]),
      stored: undefined,
      getActionSchema,
      internalSecrets: internal,
    });
    await expect(
      inflateActionConfigSecrets({
        automationId: "another",
        schema: hookSchema,
        config: configAt(stored, 0),
        getSecrets: async () => secretsWith(internal),
      }),
    ).rejects.toThrow("not found");
  });
});
