import { z } from "zod";
import {
  defineForm,
  field,
  filesystemPolicySchema,
  networkPolicySchema,
  privilegePolicySchema,
  resourceLimitsSchema,
  sandboxPolicySchema,
  type SandboxPolicy,
  type SandboxPolicyInput,
} from "@checkstack/common";

/**
 * The global script-sandbox editor as a flat form over the canonical
 * `sandboxPolicySchema` (in `@checkstack/common`). Enum and toggle fields reuse
 * the canonical fields, so their labels are written once; byte caps are edited
 * in MB (stored in bytes) and the allow list as one entry per line.
 */

const BYTES_PER_MB = 1024 * 1024;

const policyShape = sandboxPolicySchema.shape;
const resources = resourceLimitsSchema.shape;

/** Re-home a canonical field into a section of this form (a clone: the canonical schema is untouched). */
function inSection<T extends z.ZodTypeAny>(
  schema: T,
  ui: { label: string; section: string; hiddenWhen?: Record<string, string[]> },
): T {
  return field.ui(schema, ui);
}

const mbField = (label: string, description: string) =>
  field
    .number({ label, description, unit: "MB", min: 0, section: "resources" })
    .positive()
    .optional();

export const sandboxPolicyForm = defineForm(
  z.object({
    enabled: inSection(policyShape.enabled, { label: "Sandbox enabled", section: "policy" }),
    onUnavailable: inSection(policyShape.onUnavailable, {
      label: "When a layer can't be enforced",
      section: "policy",
    }),
    networkMode: inSection(networkPolicySchema.shape.mode, {
      label: "Mode",
      section: "network",
    }),
    allowText: field
      .textarea({
        label: "Allowed destinations",
        description: "One IPv4 or IPv6 address or CIDR block per line.",
        placeholder: "203.0.113.0/24",
        section: "network",
        hiddenWhen: { networkMode: ["unrestricted", "deny"] },
      })
      .optional(),
    denyLinkLocalAndMetadata: inSection(networkPolicySchema.shape.denyLinkLocalAndMetadata, {
      label: "Always block link-local and cloud metadata addresses",
      section: "network",
    }),
    filesystemMode: inSection(filesystemPolicySchema.shape.mode, {
      label: "Filesystem confinement",
      section: "filesystem",
    }),
    privilegeMode: inSection(privilegePolicySchema.shape.mode, {
      label: "Privilege",
      section: "filesystem",
    }),
    cpuSeconds: inSection(resources.cpuSeconds, { label: "CPU time", section: "resources" }),
    memoryMb: mbField("Memory", "The most memory a script may use."),
    maxOpenFiles: inSection(resources.maxOpenFiles, {
      label: "Max open files",
      section: "resources",
    }),
    maxProcesses: inSection(resources.maxProcesses, {
      label: "Max processes",
      section: "resources",
    }),
    maxOutputMb: mbField("Max output", "The most text a script may print. Longer output is cut off."),
    maxFileSizeMb: mbField("Max file size", "The largest single file a script may write."),
  }),
  {
    sections: [
      {
        id: "policy",
        title: "Global policy",
        description:
          "This single policy hardens every user-authored script and shell run (health checks and automation actions) on every Checkstack server and satellite.",
      },
      { id: "network", title: "Network egress" },
      { id: "filesystem", title: "Filesystem and privilege" },
      {
        id: "resources",
        title: "Resource caps",
        description: "Leave a field empty to not cap that dimension.",
      },
    ],
  },
);

export type SandboxPolicyFormValue = z.input<typeof sandboxPolicyForm.schema>;

const bytesToMb = (bytes: number | undefined) =>
  bytes === undefined ? undefined : bytes / BYTES_PER_MB;
const mbToBytes = (mb: number | undefined) =>
  mb === undefined ? undefined : Math.round(mb * BYTES_PER_MB);

/** The form value of a stored policy. */
export function sandboxPolicyToFormValue(policy: SandboxPolicy): SandboxPolicyFormValue {
  return {
    enabled: policy.enabled,
    onUnavailable: policy.onUnavailable,
    networkMode: policy.network.mode,
    allowText: policy.network.allow.join("\n"),
    denyLinkLocalAndMetadata: policy.network.denyLinkLocalAndMetadata,
    filesystemMode: policy.filesystem.mode,
    privilegeMode: policy.privilege.mode,
    cpuSeconds: policy.resources.cpuSeconds,
    memoryMb: bytesToMb(policy.resources.memoryBytes),
    maxOpenFiles: policy.resources.maxOpenFiles,
    maxProcesses: policy.resources.maxProcesses,
    maxOutputMb: bytesToMb(policy.resources.maxOutputBytes),
    maxFileSizeMb: bytesToMb(policy.resources.maxFileSizeBytes),
  };
}

/** Parse a multiline allow list into trimmed, non-empty entries. */
export function parseSandboxAllowList(allowText: string | undefined): string[] {
  return (allowText ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * The full policy input of a form value. Every layer is explicit; an empty
 * resource cap is left out ("not capped by this layer").
 */
export function sandboxFormValueToPolicyInput(
  value: z.output<typeof sandboxPolicyForm.schema>,
): SandboxPolicyInput {
  const caps = {
    cpuSeconds: value.cpuSeconds,
    memoryBytes: mbToBytes(value.memoryMb),
    maxOpenFiles: value.maxOpenFiles,
    maxProcesses: value.maxProcesses,
    maxOutputBytes: mbToBytes(value.maxOutputMb),
    maxFileSizeBytes: mbToBytes(value.maxFileSizeMb),
  };
  // Drop the empty caps: an explicit `undefined` key is still "set" to zod's
  // strict object checks and to a stored JSON row.
  const resourcesInput = Object.fromEntries(
    Object.entries(caps).filter(([, cap]) => cap !== undefined),
  );
  return {
    enabled: value.enabled,
    onUnavailable: value.onUnavailable,
    resources: resourcesInput,
    filesystem: { mode: value.filesystemMode },
    network: {
      mode: value.networkMode,
      allow: parseSandboxAllowList(value.allowText),
      denyLinkLocalAndMetadata: value.denyLinkLocalAndMetadata,
    },
    privilege: { mode: value.privilegeMode },
  };
}
