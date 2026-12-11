import { describe, expect, it } from "bun:test";
import { sandboxPolicySchema } from "@checkstack/common";
import {
  sandboxFormValueToPolicyInput,
  sandboxPolicyForm,
} from "@checkstack/script-packages-common";
import { DEFAULT_SANDBOX_FORM } from "./sandbox-settings.logic";

describe("DEFAULT_SANDBOX_FORM (UI seed default)", () => {
  it("is FAIL-CLOSED by default (onUnavailable=fail, never silent degrade)", () => {
    // The editor opens on this seed for a fresh global policy; it must default
    // to refusing the run when a layer can't be enforced, matching the shipped
    // backend secure default.
    expect(DEFAULT_SANDBOX_FORM.onUnavailable).toBe("fail");
  });

  it("is a valid, secure-by-default policy input", () => {
    const input = sandboxFormValueToPolicyInput(sandboxPolicyForm.schema.parse(DEFAULT_SANDBOX_FORM));
    expect(sandboxPolicySchema.safeParse(input).success).toBe(true);
    // Secure-by-default: egress denied (empty allowlist), FS confined,
    // privilege dropped.
    expect(input.enabled).toBe(true);
    expect(input.network?.mode).toBe("allowlist");
    expect(input.network?.allow).toEqual([]);
    expect(input.filesystem?.mode).toBe("scratch-plus-ro");
    expect(input.privilege?.mode).toBe("drop-to-uid");
    expect(input.resources?.memoryBytes).toBe(512 * 1024 * 1024);
  });
});
