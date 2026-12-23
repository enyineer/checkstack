import { describe, expect, it } from "bun:test";
import {
  healthcheckScriptContext,
  _internals,
} from "./scriptContext";
import type { JsonSchemaProperty } from "../DynamicForm/types";

describe("healthcheckScriptContext", () => {
  it("emits the global helper + context types, but NOT a bare-name module block", () => {
    const ctx = healthcheckScriptContext({});
    // The bare-name `@checkstack/healthcheck` module block is REMOVED (plan
    // §6.2 / §6.4): the subpath module `@checkstack/sdk/healthcheck` is now
    // resolved from the injected @checkstack/sdk editor bundle, not from
    // scriptContext. scriptContext must NOT declare ANY package module block.
    expect(ctx.typeDefinitions).not.toContain('declare module "@checkstack/healthcheck"');
    expect(ctx.typeDefinitions).not.toContain('declare module "@checkstack/sdk/healthcheck"');
    expect(ctx.typeDefinitions).not.toContain("declare module");
    expect(ctx.typeDefinitions).toContain("HealthCheckScriptResult");
    // The global declaration stays — it makes Monaco autocomplete `defineHea…`
    // _without_ requiring the user to type the import first (Monaco 0.55
    // doesn't expose `includeCompletionsForModuleExports`).
    expect(ctx.typeDefinitions).toMatch(/declare function defineHealthCheck/);
  });

  it("typed `context.config` reflects the supplied collector schema", () => {
    const ctx = healthcheckScriptContext({
      collectorConfigSchema: {
        type: "object",
        properties: {
          host: { type: "string", description: "Target hostname" },
          port: { type: "integer" },
          enabled: { type: "boolean" },
        },
        required: ["host", "port"],
      },
    });

    // Property names + descriptions should land in the generated context block.
    expect(ctx.typeDefinitions).toContain("declare const context");
    expect(ctx.typeDefinitions).toContain("readonly host: string");
    expect(ctx.typeDefinitions).toContain("readonly port: number");
    expect(ctx.typeDefinitions).toContain("readonly enabled?: boolean");
    expect(ctx.typeDefinitions).toContain("Target hostname");
  });

  it("falls back to a generic `Record<string, unknown>` config when no schema is given", () => {
    const ctx = healthcheckScriptContext({});
    // We ALWAYS declare `context` so the function-arg form
    // `defineHealthCheck(ctx => …)` is properly typed too — without a
    // schema, both the global and the function param fall back to a
    // generic config shape.
    expect(ctx.typeDefinitions).toContain("declare const context");
    expect(ctx.typeDefinitions).toContain("Record<string, unknown>");
    expect(ctx.typeDefinitions).toContain("HealthCheckScriptResult");
    expect(ctx.typeDefinitions).toContain("HealthCheckScriptContext");
  });

  it("exposes `context.check` and `context.system` run-context metadata", () => {
    // The runner injects check/system metadata alongside config, so the
    // editor must type them or `context.system.name` would error.
    const ctx = healthcheckScriptContext({});
    expect(ctx.typeDefinitions).toContain("readonly check: {");
    expect(ctx.typeDefinitions).toContain("readonly system: {");
    expect(ctx.typeDefinitions).toContain("readonly intervalSeconds: number");
  });

  it("exposes the optional `context.environment` (id, name, free-form fields)", () => {
    // The runner injects the resolved environment alongside check/system,
    // so the editor must type it or `context.environment?.fields.baseUrl`
    // would error. It's optional (env-less runs) and `fields` is
    // `Record<string, unknown>` — the API/GitOps write path allows
    // arbitrary JSON values, so the user must narrow before use.
    const ctx = healthcheckScriptContext({});
    expect(ctx.typeDefinitions).toContain("readonly environment?: {");
    expect(ctx.typeDefinitions).toContain("readonly fields: Record<string, unknown>");
  });

  it("types the `defineHealthCheck` callback parameter from the schema (not `unknown`)", () => {
    // Regression guard: the previous version had `(ctx: unknown) => …`,
    // so `ctx.config.host` produced "'ctx' is of type 'unknown'". The
    // callback param must reference the shared HealthCheckScriptContext
    // type that's also used for the global `context`.
    const ctx = healthcheckScriptContext({
      collectorConfigSchema: {
        type: "object",
        properties: { host: { type: "string" } },
        required: ["host"],
      },
    });
    expect(ctx.typeDefinitions).toMatch(
      /\(ctx:\s*HealthCheckScriptContext\)/,
    );
    // The shared context type carries the schema-derived field.
    expect(ctx.typeDefinitions).toContain("readonly host: string");
  });

  it("exposes named inline TS + shell starters (first one seeds)", () => {
    const ctx = healthcheckScriptContext({});
    const { HEALTHCHECK_INLINE_STARTERS, HEALTHCHECK_SHELL_STARTERS } = _internals;
    expect(ctx.starterTemplates.typescript).toBe(HEALTHCHECK_INLINE_STARTERS);
    expect(ctx.starterTemplates.shell).toBe(HEALTHCHECK_SHELL_STARTERS);
    expect(HEALTHCHECK_INLINE_STARTERS.map((choice) => choice.label)).toEqual([
      "Return success",
      "Fetch a URL and check JSON",
      "Read a value",
    ]);
    // Every inline starter uses the typed helper.
    for (const choice of HEALTHCHECK_INLINE_STARTERS) {
      expect(choice.content).toContain("defineHealthCheck");
    }
    // Plain JS never gets the starter with a TS-only type annotation.
    const js = ctx.starterTemplates.javascript;
    expect(Array.isArray(js) && js.map((choice) => choice.id)).toEqual([
      "return-success",
      "read-value",
    ]);
    expect(_internals.HEALTHCHECK_INLINE_TS_STARTER).toContain(
      'import { loadavg } from "node:os"',
    );
    // Portable load-average read via `uptime` (works on Linux + macOS).
    const shell = _internals.HEALTHCHECK_SHELL_STARTER;
    expect(shell).toContain("uptime");
    expect(shell).toContain("load average");
    expect(shell).toContain("awk");
    // Guard against a Linux-only regression: /proc/loadavg doesn't
    // exist on macOS, so the starter must not depend on it.
    expect(shell).not.toContain("/proc/loadavg");
    // Shell starters describe the exit code as a graded result, never as
    // "anything else = unhealthy" hard-coded in the collector.
    for (const choice of HEALTHCHECK_SHELL_STARTERS) {
      expect(choice.content).not.toContain("anything else = unhealthy");
    }
  });

  it("types declared secret env names on process.env and offers them after `$`", () => {
    const ctx = healthcheckScriptContext({
      secretEnv: { API_TOKEN: "${{ secrets.token }}", "bad-name": "x" },
    });
    expect(ctx.typeDefinitions).toContain("interface ProcessEnv");
    expect(ctx.typeDefinitions).toContain('readonly "API_TOKEN": string;');
    expect(ctx.typeDefinitions).not.toContain("bad-name");
    expect(ctx.shellEnvVars.map((v) => v.name)).toContain("API_TOKEN");
    expect(ctx.shellEnvVars.map((v) => v.name)).not.toContain("bad-name");
  });

  it("declares no process.env augmentation without secrets", () => {
    expect(healthcheckScriptContext({}).typeDefinitions).not.toContain(
      "ProcessEnv",
    );
  });

  it("exposes the safe-env-vars whitelist for shell completion", () => {
    const ctx = healthcheckScriptContext({});
    const names = ctx.shellEnvVars.map((v) => v.name);
    // Sanity-check a few entries from the whitelist that scripts will
    // most often actually reference.
    expect(names).toContain("PATH");
    expect(names).toContain("HOME");
    expect(names).toContain("TZ");
    // Run-context vars the shell collector injects are suggested too.
    expect(names).toContain("CHECKSTACK_CHECK_NAME");
    expect(names).toContain("CHECKSTACK_SYSTEM_NAME");
    expect(names).toContain("CHECKSTACK_CHECK_INTERVAL_SECONDS");
    // Environment run-context vars (present when the run resolved an env).
    expect(names).toContain("CHECKSTACK_ENV_ID");
    expect(names).toContain("CHECKSTACK_ENV_NAME");
    // Integration-only vars must NOT leak into the healthcheck context.
    expect(names).not.toContain("EVENT_ID");
    expect(names).not.toContain("PAYLOAD_TITLE");
  });

  it("surfaces the user's custom Env (JSON) keys as shell completions", () => {
    const ctx = healthcheckScriptContext({
      customEnv: { API_TOKEN: "secret", "not-an-ident": "x" },
    });
    const names = ctx.shellEnvVars.map((v) => v.name);
    // Valid shell identifier from the user's env is suggested...
    expect(names).toContain("API_TOKEN");
    // ...alongside the whitelist + reserved run-context vars.
    expect(names).toContain("PATH");
    expect(names).toContain("CHECKSTACK_SYSTEM_NAME");
    // Keys that aren't valid `$NAME` identifiers are dropped.
    expect(names).not.toContain("not-an-ident");
    // The user's own var must be ordered ahead of the whitelist + run-context
    // vars so it's not buried at the bottom of the suggest list.
    expect(names.indexOf("API_TOKEN")).toBeLessThan(names.indexOf("PATH"));
    expect(names.indexOf("API_TOKEN")).toBeLessThan(
      names.indexOf("CHECKSTACK_SYSTEM_NAME"),
    );
  });

  it("ignores a non-object customEnv without throwing", () => {
    const names = healthcheckScriptContext({
      customEnv: "not an object",
    }).shellEnvVars.map((v) => v.name);
    expect(names).toContain("PATH");
    expect(names).toContain("CHECKSTACK_CHECK_ID");
  });
});

describe("the SDK's automation script types", () => {
  it("describe the context the run_script action passes, not a delivered event", () => {
    const types = _internals.buildIntegrationTypes();
    for (const field of ["trigger", "artifacts", "var", "repeat?", "automation"]) {
      expect(types).toContain(`readonly ${field}: `);
    }
    expect(types).not.toContain("subscription");
    expect(types).not.toContain("deliveryId");
  });
});
