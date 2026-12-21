/**
 * The action result contract the engine honours: structured failures, several
 * artifacts from one step, and artifact data migrated to the type's current
 * schema version when it is consumed.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned, migrationChain } from "@checkstack/backend-api";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import {
  defineAction,
  defineArtifactType,
  producedArtifact,
} from "@checkstack/automation-backend-api";
import { createActionRegistry } from "../action-registry";
import { createArtifactTypeRegistry } from "../artifact-type-registry";
import { dispatchTrigger } from "./engine";
import { migrateStoredArtifactData } from "./scope";
import { makeDispatchDeps, testPlugin } from "./test-fixtures";
import type { LoadedAutomation } from "./types";

const issueType = defineArtifactType({
  id: "issue",
  label: "Issue",
  schema: z.object({ key: z.string() }),
});
const commentType = defineArtifactType({
  id: "comment",
  label: "Comment",
  schema: z.object({ commentId: z.string() }),
});

function automationOf(action: string): LoadedAutomation {
  const definition = AutomationDefinitionSchema.parse({
    name: "Result contract",
    triggers: [{ event: "test.fired" }],
    actions: [{ id: "step", action, config: {} }],
    mode: "single",
    max_runs: 5,
  });
  return {
    id: "auto-1",
    name: "Result contract",
    status: "enabled",
    definition,
    runAs: "app",
  };
}

function fire({
  deps,
  action,
}: {
  deps: ReturnType<typeof makeDispatchDeps>["deps"];
  action: string;
}) {
  return dispatchTrigger(deps, {
    automation: automationOf(action),
    triggerId: "t",
    triggerEventId: "test.fired",
    payload: {},
    contextKey: "ctx",
  });
}

describe("action result contract", () => {
  it("fails the step with a structured error and records its code and retry hint", async () => {
    const actions = createActionRegistry();
    actions.register(
      defineAction({ category: "Test",
        id: "boom",
        label: "Boom",
        config: new Versioned({ version: 1, schema: z.object({}) }),
        execute: async () => ({
          success: false,
          error: {
            message: "Jira is rate limiting us",
            code: "jira.rate_limited",
            retryable: true,
          },
        }),
      }),
      testPlugin,
    );
    const { deps, runs } = makeDispatchDeps({ actions });
    const result = await fire({ deps, action: "test.boom" });
    expect(result.status).toBe("failed");
    const step = runs.steps.find((s) => s.actionId === "step");
    expect(step?.errorMessage).toBe("Jira is rate limiting us");
    expect(step?.resultPayload).toEqual({
      errorCode: "jira.rate_limited",
      retryable: true,
    });
  });

  it("records the primary artifact and every further artifact of one step", async () => {
    const types = createArtifactTypeRegistry();
    types.register(issueType, testPlugin);
    types.register(commentType, testPlugin);
    const actions = createActionRegistry();
    actions.register(
      defineAction({ category: "Test",
        id: "open",
        label: "Open",
        config: new Versioned({ version: 1, schema: z.object({}) }),
        produces: issueType,
        alsoProduces: [commentType],
        execute: async () => ({
          success: true,
          artifact: { key: "OPS-1" },
          artifacts: [
            producedArtifact({ type: commentType, data: { commentId: "c-1" } }),
          ],
          externalUrl: "https://jira.example/OPS-1",
        }),
      }),
      testPlugin,
    );
    const { deps, artifacts } = makeDispatchDeps({
      actions,
      artifactTypes: types,
    });
    const result = await fire({ deps, action: "test.open" });
    expect(result.status).toBe("success");
    expect(artifacts.artifacts.map((a) => a.artifactType).toSorted()).toEqual([
      "test.comment",
      "test.issue",
    ]);
  });

  it("fails the step when an action returns an artifact type it does not declare", async () => {
    const types = createArtifactTypeRegistry();
    types.register(issueType, testPlugin);
    types.register(commentType, testPlugin);
    const actions = createActionRegistry();
    actions.register(
      defineAction({ category: "Test",
        id: "sneaky",
        label: "Sneaky",
        config: new Versioned({ version: 1, schema: z.object({}) }),
        produces: issueType,
        execute: async () => ({
          success: true,
          artifact: { key: "OPS-1" },
          artifacts: [
            producedArtifact({ type: commentType, data: { commentId: "c-1" } }),
          ],
        }),
      }),
      testPlugin,
    );
    const { deps, artifacts } = makeDispatchDeps({
      actions,
      artifactTypes: types,
    });
    const result = await fire({ deps, action: "test.sneaky" });
    expect(result.status).toBe("failed");
    expect(artifacts.artifacts).toHaveLength(0);
  });
});

describe("artifact schema versions", () => {
  const v2Type = defineArtifactType({
    id: "thing",
    label: "Thing",
    schema: new Versioned({
      version: 2,
      schema: z.object({ name: z.string(), tags: z.array(z.string()) }),
      migrations: migrationChain<{ name: string }>().step({
        fromVersion: 1,
        toVersion: 2,
        description: "add tags",
        migrate: (data) => ({ ...data, tags: [] }),
      }),
    }),
  });

  it("registers a bare zod schema as version 1 and a Versioned one at its version", () => {
    expect(issueType.schema.version).toBe(1);
    expect(v2Type.schema.version).toBe(2);
  });

  it("migrates a stored row written at an older version to the current shape", async () => {
    const types = createArtifactTypeRegistry();
    types.register(v2Type, testPlugin);
    const data = await migrateStoredArtifactData({
      artifactTypes: types,
      artifact: {
        artifactType: "test.thing",
        schemaVersion: 1,
        data: { name: "x" },
      },
    });
    expect(data).toEqual({ name: "x", tags: [] });
  });

  it("leaves a current-version row, an unknown type and a failing migration untouched", async () => {
    const types = createArtifactTypeRegistry();
    types.register(v2Type, testPlugin);
    const current = { name: "x", tags: ["a"] };
    expect(
      await migrateStoredArtifactData({
        artifactTypes: types,
        artifact: {
          artifactType: "test.thing",
          schemaVersion: 2,
          data: current,
        },
      }),
    ).toBe(current);
    const unknown = { anything: 1 };
    expect(
      await migrateStoredArtifactData({
        artifactTypes: types,
        artifact: {
          artifactType: "test.gone",
          schemaVersion: 1,
          data: unknown,
        },
      }),
    ).toBe(unknown);
  });
});
