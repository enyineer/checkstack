import { afterAll, beforeAll } from "bun:test";
import {
  registerSandboxPolicyProvider,
  resetSandboxPolicyProvider,
} from "@checkstack/backend-api/host";
import { resolveDefaultSandboxProfile } from "@checkstack/backend-api/sandbox";
import { sandboxPolicySchema } from "@checkstack/common";

/**
 * Lets the tests of this file run real scripts on any machine. Call it at the
 * top of the file or inside a `describe`.
 *
 * A script is refused while no sandbox policy is registered, which the platform
 * does at startup. This registers the shipped policy, but lets a machine
 * without the sandbox tools run scripts with the layers it has.
 */
export function useTestScriptSandbox(): void {
  beforeAll(() => {
    const policy = sandboxPolicySchema.parse({
      ...resolveDefaultSandboxProfile(),
      onUnavailable: "degrade",
    });
    registerSandboxPolicyProvider(async () => policy);
  });
  afterAll(() => {
    resetSandboxPolicyProvider();
  });
}
