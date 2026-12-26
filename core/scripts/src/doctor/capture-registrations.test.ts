import {
  FAIL_CLOSED_SANDBOX_PROFILE,
  resolveActiveSandboxPolicy,
} from "@checkstack/backend-api/sandbox";
import {
  registerSandboxPolicyProvider,
  resetSandboxPolicyProvider,
} from "@checkstack/backend-api/host";
import { afterEach, describe, expect, it } from "bun:test";
import path from "node:path";

import { captureRegistrations } from "./capture-registrations";

const SCRIPT_PACKAGES_DIR = path.join(
  import.meta.dir,
  "..",
  "..",
  "..",
  "script-packages-backend",
);

describe("captureRegistrations process-wide state", () => {
  afterEach(() => {
    resetSandboxPolicyProvider();
  });

  it("does not leave the sandbox policy provider (a recording proxy) behind", async () => {
    registerSandboxPolicyProvider(async () => FAIL_CLOSED_SANDBOX_PROFILE);
    await captureRegistrations({ dirs: [SCRIPT_PACKAGES_DIR] });
    // The capture ran script-packages' init (which registers a proxy-backed
    // provider); it must be gone, i.e. back to the no-provider baseline.
    expect((await resolveActiveSandboxPolicy()).failedClosed).toBe(true);
  });
});
