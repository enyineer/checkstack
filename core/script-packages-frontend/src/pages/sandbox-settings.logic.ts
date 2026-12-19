import type { SandboxPolicyFormValue } from "@checkstack/script-packages-common";

/**
 * The seed value the admin sees for a FRESH global policy, before any row is
 * stored. It mirrors the shipped secure default profile and is FAIL-CLOSED
 * (`onUnavailable: "fail"`): when a layer cannot be enforced the run is refused
 * rather than silently degraded. The backend resolves the same secure default
 * for an empty settings table, so this constant only seeds the editor's initial
 * state (and keeps the UI deterministic before the loader query resolves); it
 * never overrides a stored policy.
 */
export const DEFAULT_SANDBOX_FORM: SandboxPolicyFormValue = {
  enabled: true,
  onUnavailable: "fail",
  networkMode: "allowlist",
  allowText: "",
  denyLinkLocalAndMetadata: true,
  filesystemMode: "scratch-plus-ro",
  privilegeMode: "drop-to-uid",
  cpuSeconds: 60,
  memoryMb: 512,
  maxOpenFiles: 1024,
  maxProcesses: 256,
  maxOutputMb: 5,
  maxFileSizeMb: 256,
};
