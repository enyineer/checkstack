import { describe, expect, it, test } from "bun:test";
import {
  buildReplayArtifacts,
  buildReplayContext,
  redactReplayContext,
} from "./script-test-replay";
import { resolveExampleScope } from "./example-scope-source";
import { bindArtifact } from "./dispatch/find-artifact";
import { buildInitialScope, extendVariables, withRepeatContext } from "./dispatch/scope";
import { createArtifactTypeRegistry } from "./artifact-type-registry";
import { Versioned } from "@checkstack/common";
import { z } from "zod";
import { defineArtifactType } from "@checkstack/automation-backend-api";
import { makeDispatchDeps } from "./dispatch/test-fixtures";

const registries = {
  ...makeDispatchDeps().deps.registries,
  artifactTypes: createArtifactTypeRegistry(),
};
registries.artifactTypes.register(
  defineArtifactType({
    id: "issue",
    label: "Issue",
    schema: new Versioned({ version: 1, schema: z.object({ key: z.string() }) }),
  }),
  { pluginId: "jira", title: "Jira" },
);
const deps = { registries };
const issue = (actionId: string | null, key: string) => ({
  artifactType: "jira.issue",
  actionId,
  schemaVersion: 1,
  data: { key },
});

describe("buildReplayArtifacts", () => {
  test("has the shape of a real run: action id, then local name", async () => {
    const scope = { artifacts: {} };
    bindArtifact({ scope, actionId: "create_issue", localName: "issue", data: { key: "P-1" } });
    const out = await buildReplayArtifacts({ rows: [issue("create_issue", "P-1")], deps });
    expect(out).toEqual(scope.artifacts);
    expect(out).toEqual({ create_issue: { issue: { key: "P-1" } } });
  });

  test("leaves out a row without an action id", async () => {
    expect(await buildReplayArtifacts({ rows: [issue(null, "P-1")], deps })).toEqual({});
  });

  test("later artifacts of the same key win", async () => {
    const out = await buildReplayArtifacts({
      rows: [issue("a", "OLD"), issue("a", "NEW")],
      deps,
    });
    expect(out).toEqual({ a: { issue: { key: "NEW" } } });
  });
});

describe("buildReplayContext", () => {
  const run = {
    triggerEventId: "incident.incident.created",
    triggerPayload: { id: "INC-7", severity: "high" },
  };

  test("builds trigger + artifacts; empty var/no repeat without a snapshot", async () => {
    const ctx = await buildReplayContext({ run, deps, artifacts: [issue("j", "P-9")] });
    expect(ctx.trigger).toEqual({
      event: "incident.incident.created",
      payload: { id: "INC-7", severity: "high" },
    });
    expect(ctx.artifacts).toEqual({ j: { issue: { key: "P-9" } } });
    expect(ctx.var).toEqual({});
    expect("repeat" in ctx).toBe(false);
  });

  test("pulls var and repeat from the engine's own scope", async () => {
    // Built the way the engine builds the scope it stores.
    const scope = extendVariables(
      buildInitialScope({
        triggerId: "t",
        triggerEventId: run.triggerEventId,
        payload: run.triggerPayload,
        startedAt: new Date(),
      }),
      { attempts: 2 },
    );
    const ctx = await buildReplayContext({
      run,
      deps,
      artifacts: [],
      scopeSnapshot: withRepeatContext(scope, { index: 1, item: { name: "b" } }),
    });
    expect(ctx.var).toEqual({ attempts: 2 });
    expect(ctx.repeat).toEqual({ index: 1, item: { name: "b" } });
  });

  test("ignores a malformed repeat in the snapshot", async () => {
    const ctx = await buildReplayContext({
      run,
      deps,
      artifacts: [],
      scopeSnapshot: { repeat: { item: "no-index" } },
    });
    expect("repeat" in ctx).toBe(false);
  });

  test("ignores a non-object variables snapshot", async () => {
    const ctx = await buildReplayContext({
      run,
      deps,
      artifacts: [],
      scopeSnapshot: { variables: "nope" },
    });
    expect(ctx.var).toEqual({});
  });
});

describe("redactReplayContext", () => {
  it("masks sensitive keys with the same function getExampleScope uses", async () => {
    const payload = { id: "INC-1", Authorization: "Bearer x" };
    const artifactRows = [
      { artifactType: "t", actionId: "a", schemaVersion: 1, data: { apiKey: "k", ok: 1 } },
    ];
    const replay = redactReplayContext({
      context: await buildReplayContext({
        deps,
        run: { triggerEventId: "e", triggerPayload: payload },
        artifacts: artifactRows,
        scopeSnapshot: { variables: { password: "p" }, repeat: { index: 0, item: { token: "t" } } },
      }),
    });
    const example = resolveExampleScope({
      requestedRunId: "r",
      run: {
        id: "r",
        triggerEventId: "e",
        triggerPayload: payload,
        startedAt: new Date(),
        status: "success",
      },
      artifacts: await buildReplayArtifacts({ rows: artifactRows, deps }),
      sample: { event: undefined, payload: undefined },
    });
    expect(replay.trigger?.payload).toEqual({ id: "INC-1", Authorization: "[redacted]" });
    expect(replay.trigger?.payload).toEqual(example.trigger.payload);
    expect(replay.artifacts).toEqual(example.artifacts);
    expect(replay.var).toEqual({ password: "[redacted]" });
    expect(replay.repeat).toEqual({ index: 0, item: { token: "[redacted]" } });
  });

  it("keeps a context without a trigger or repeat as is", () => {
    expect(redactReplayContext({ context: { artifacts: {}, var: {} } })).toEqual({
      artifacts: {},
      var: {},
    });
  });
});
