import { describe, expect, test } from "bun:test";
import { SDK_EDITOR_BUNDLE_DTS } from "@checkstack/sdk/editor-bundle";
import { resolveScriptContext } from "@checkstack/ai-backend-api";
import {
  AUTOMATION_SCRIPT_CONTEXTS,
  AUTOMATION_SHELL_ENV,
} from "./automation-script-tools";

const byId = (id: string) => {
  const definition = AUTOMATION_SCRIPT_CONTEXTS.find((c) => c.id === id);
  if (!definition) throw new Error(`no context ${id}`);
  return definition;
};

describe("automation script contexts (contributed to the AI platform)", () => {
  test("automation-action-script extracts the integration SDK module and helper", () => {
    const resolved = resolveScriptContext({
      definition: byId("automation-action-script"),
      bundle: SDK_EDITOR_BUNDLE_DTS,
    });
    expect(resolved.sdkModule).toBe("@checkstack/sdk/integration");
    expect(resolved.helper).toBe("defineIntegration");
    expect(resolved.declarations).toContain("IntegrationScriptContext");
    expect(resolved.declarations).not.toContain("defineHealthCheck");
  });

  test("automation-action-shell returns the automation env table", () => {
    const resolved = resolveScriptContext({
      definition: byId("automation-action-shell"),
      bundle: SDK_EDITOR_BUNDLE_DTS,
    });
    expect(resolved.language).toBe("shell");
    expect(resolved.shellEnv).toBe(AUTOMATION_SHELL_ENV);
    expect(resolved.declarations).toContain("CHECKSTACK_EVENT_ID");
  });
});
