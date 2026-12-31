import { describe, expect, it } from "bun:test";
import type { IntegrationScriptContext } from "@checkstack/sdk/integration";
import type { ScriptContext } from "./automations";

/** Compiles only when each type is assignable to the other. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

describe("the context type of @checkstack/sdk/integration", () => {
  it("is what the run_script action passes to a script", () => {
    // A mismatch fails the typecheck: the SDK, the editor and the assistant
    // would teach fields that are undefined at run time.
    const same: Same<ScriptContext, IntegrationScriptContext> = true;
    expect(same).toBe(true);
  });
});
