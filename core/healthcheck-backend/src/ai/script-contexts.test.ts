import { describe, expect, test } from "bun:test";
import { SDK_EDITOR_BUNDLE_DTS } from "@checkstack/sdk/editor-bundle";
import { resolveScriptContext } from "@checkstack/ai-backend-api";
import {
  HEALTHCHECK_SCRIPT_CONTEXTS,
  HEALTHCHECK_SHELL_ENV,
} from "./healthcheck-script-tools";

const byId = (id: string) => {
  const definition = HEALTHCHECK_SCRIPT_CONTEXTS.find((c) => c.id === id);
  if (!definition) throw new Error(`no context ${id}`);
  return definition;
};

describe("health-check script contexts (contributed to the AI platform)", () => {
  test("healthcheck-script extracts the healthcheck SDK module and helper", () => {
    const resolved = resolveScriptContext({
      definition: byId("healthcheck-script"),
      bundle: SDK_EDITOR_BUNDLE_DTS,
    });
    expect(resolved.language).toBe("typescript");
    expect(resolved.sdkModule).toBe("@checkstack/sdk/healthcheck");
    expect(resolved.helper).toBe("defineHealthCheck");
    expect(resolved.declarations).toContain("HealthCheckScriptResult");
    expect(resolved.declarations).not.toContain("defineIntegration");
    expect(resolved.allowsManagedPackages).toBe(true);
    expect(resolved.starterExample).toContain("defineHealthCheck");
  });

  test("healthcheck-shell exposes the env table and no SDK module", () => {
    const resolved = resolveScriptContext({
      definition: byId("healthcheck-shell"),
      bundle: SDK_EDITOR_BUNDLE_DTS,
    });
    expect(resolved.language).toBe("shell");
    expect(resolved.sdkModule).toBeUndefined();
    expect(resolved.shellEnv).toBe(HEALTHCHECK_SHELL_ENV);
    expect(resolved.declarations).toContain("CHECKSTACK_CHECK_ID");
    expect(resolved.allowsManagedPackages).toBe(false);
  });
});
