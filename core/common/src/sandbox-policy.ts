import { z } from "zod";
import { field } from "./field";
import { partialUpdate } from "./partial-update";
import { withConfigMeta } from "./zod-config";

/**
 * Canonical, transport-safe sandbox policy schema (the single source of truth
 * for the policy SHAPE).
 *
 * This lives in `@checkstack/common` - the neutral base every tier already
 * depends on - NOT in `@checkstack/backend-api` and NOT in a plugin's
 * `*-common` package, so it can be imported by:
 *
 *  - the script-packages RPC contract (`@checkstack/script-packages-common`),
 *    which exposes the admin read / write endpoints for the global policy;
 *  - the satellite WS protocol (`@checkstack/satellite-common`), which relays
 *    the resolved global policy to satellites on connect and on change;
 *  - `@checkstack/backend-api`, whose `script-sandbox/policy.ts` re-exports this
 *    schema and layers the runtime-only helpers (the shipped default profile,
 *    the env-seeded UID/GID resolution, and `mergeSandboxPolicy`) on top.
 *
 * Common packages cannot depend on `backend-api`, and putting the pure schema
 * in a single plugin's `*-common` forced backward dependencies from
 * `backend-api` and `satellite-common` onto that plugin. Hosting it in the
 * neutral base keeps it shareable across the contract + protocol + platform
 * without an inverted dependency or a duplicated definition (which would risk
 * drift).
 *
 * Phase 1 implemented: resource caps (rlimits + output truncation), privilege
 * dropping (uid/gid), and the env-key denylist. Filesystem and network
 * isolation are enforced in later phases; the schema scaffolds every layer.
 */

/** What to do when a requested layer cannot be enforced on this host. */
export const onUnavailableSchema = field.enum(["degrade", "fail"], {
  label: "If a protection is not available",
  description: "Not every server can offer every protection below.",
  labels: {
    degrade: {
      label: "Run the script anyway",
      description: "The run says which protection was missing.",
    },
    fail: { label: "Do not run the script", description: "The safe choice." },
  },
});

export type OnUnavailable = z.infer<typeof onUnavailableSchema>;

/** Per-run resource caps. All optional; unset = not capped by this layer. */
export const resourceLimitsSchema = z
  .object({
    // Stored in seconds (unchanged), edited as a duration. Built from the
    // original number schema plus the duration hint (not `field.duration`), so
    // the contract keeps its exact bounds: a positive whole number up to 1h.
    cpuSeconds: field
      .ui(
        withConfigMeta({
          schema: z.number().int().positive().max(3600),
          meta: {
            "x-duration": { storedAs: "s", presets: ["10s", "1m", "5m"], max: "1h" },
          },
        }),
        {
          label: "Processor time",
          description: "How long a script may keep the processor busy. Waiting does not count.",
        },
      )
      .optional(),
    memoryBytes: field
      .number({
        label: "Memory",
        description: "The most memory a script may use.",
        unit: "bytes",
        integer: true,
      })
      .positive()
      .optional(),
    maxOpenFiles: field
      .number({
        label: "Open files",
        description: "The most files a script may have open at the same time.",
        unit: "files",
        integer: true,
        max: 1_048_576,
      })
      .positive()
      .optional(),
    maxProcesses: field
      .number({
        label: "Programs at the same time",
        description: "Stops a script that starts itself again and again.",
        unit: "programs",
        integer: true,
        max: 65_536,
      })
      .positive()
      .optional(),
    maxOutputBytes: field
      .number({
        label: "Printed text",
        description: "The most text a script may print. Longer output is cut off and marked as cut.",
        unit: "bytes",
        integer: true,
      })
      .positive()
      .optional(),
    maxFileSizeBytes: field
      .number({
        label: "Size of a file",
        description: "The largest single file a script may write. Stops a script from filling the disk.",
        unit: "bytes",
        integer: true,
      })
      .positive()
      .optional(),
  })
  .strict();

export type ResourceLimits = z.infer<typeof resourceLimitsSchema>;

export const filesystemPolicySchema = z
  .object({
    mode: field
      .enum(["off", "scratch-only", "scratch-plus-ro"], {
        label: "Files a script can see",
        description: "Basic system files are always visible, but a script cannot change them.",
        labels: {
          off: {
            label: "All files on the server",
            description: "Also the files of Checkstack itself.",
          },
          "scratch-only": {
            label: "Its own temporary folder",
            description: "Installed packages cannot be imported.",
          },
          "scratch-plus-ro": {
            label: "Its own temporary folder and the installed packages",
            description: "The packages cannot be changed.",
          },
        },
      })
      .default("off"),
    scratchBytes: field
      .number({
        label: "Size of the temporary folder",
        description: "Leave empty for no limit.",
        unit: "bytes",
        integer: true,
      })
      .positive()
      .optional(),
  })
  .strict();

export type FilesystemPolicy = z.infer<typeof filesystemPolicySchema>;

export const networkPolicySchema = z
  .object({
    mode: field
      .enum(["unrestricted", "deny", "allowlist"], {
        label: "Network access",
        description: "Which addresses scripts may reach.",
        labels: {
          unrestricted: { label: "All addresses", description: "Your internal network too." },
          deny: { label: "No addresses", description: "Only the server itself." },
          allowlist: { label: "Only the addresses you list", description: "Everything else is blocked." },
        },
      })
      .default("unrestricted"),
    /** v1: IP / CIDR only. Domains are a v2 extension. */
    allow: z
      .array(z.string().max(100))
      .max(500)
      .default([])
      .describe(
        "IP addresses or ranges that scripts may reach when only listed addresses are allowed.",
      ),
    /**
     * Extra IPv4/IPv6 CIDRs that are always dropped when a network layer is
     * active, on top of link-local / metadata (the browser check passes the
     * check's blocked ranges here). Takes effect under `unrestricted` and
     * `allowlist` (a deny entry beats an allow entry).
     */
    denyCidrs: z
      .array(z.string().max(100))
      .max(500)
      .optional()
      .describe(
        "Extra IP addresses or ranges that are always blocked, even when scripts may otherwise reach any address.",
      ),
    denyLinkLocalAndMetadata: field
      .boolean({
        label: "Always block the internal addresses of the cloud provider",
        description:
          "A cloud provider hands out keys of the server at these addresses (link-local, such as 169.254.169.254). Keep this on.",
      })
      .default(true),
  })
  .strict();

export type NetworkPolicy = z.infer<typeof networkPolicySchema>;

export const privilegePolicySchema = z
  .object({
    mode: field
      .enum(["inherit", "drop-to-uid"], {
        label: "Run as",
        description: "Which user of the server a script runs as.",
        labels: {
          inherit: {
            label: "The same user as Checkstack",
            description: "The script can do what Checkstack can do.",
          },
          "drop-to-uid": {
            label: "A user with fewer rights",
            description: "The safe choice.",
          },
        },
      })
      .default("inherit"),
    uid: z.number().int().nonnegative().optional(),
    gid: z.number().int().nonnegative().optional(),
  })
  .strict();

export type PrivilegePolicy = z.infer<typeof privilegePolicySchema>;

export const sandboxPolicySchema = z
  .object({
    /**
     * Master switch. Schema default is TRUE (on-by-default with opt-out).
     * Set `enabled: false` to restore the pre-hardening behavior (the
     * documented opt-out). The GLOBAL default policy that the runner actually
     * parses against is the permissive DEFAULT PROFILE, not the bare per-field
     * zod defaults below - the field defaults stay conservative so an explicit
     * partial override (e.g. just `{ network: { mode: "deny" } }`) doesn't
     * accidentally widen the other layers.
     */
    enabled: field
      .boolean({
        label: "Protect the server from scripts",
        description:
          "When this is off, no rule below applies and every script can do what Checkstack can do on the server.",
      })
      .default(true),
    onUnavailable: onUnavailableSchema.default("degrade"),
    // `.prefault({})` runs the empty default THROUGH the nested schema so each
    // layer's own field defaults (e.g. `filesystem.mode = "off"`) are applied.
    // Plain `.default({})` would store a literal `{}` and skip nested defaults.
    resources: resourceLimitsSchema.prefault({}),
    filesystem: filesystemPolicySchema.prefault({}),
    network: networkPolicySchema.prefault({}),
    privilege: privilegePolicySchema.prefault({}),
  })
  .strict();

export type SandboxPolicy = z.infer<typeof sandboxPolicySchema>;
export type SandboxPolicyInput = z.input<typeof sandboxPolicySchema>;

const limits = resourceLimitsSchema.shape;

/**
 * A change of the global policy: a layer or field left out keeps its value, and
 * a limit set to `null` is removed.
 */
export const sandboxPolicyUpdateSchema = partialUpdate(sandboxPolicySchema).extend({
  resources: z
    .object({
      cpuSeconds: limits.cpuSeconds.nullable(),
      memoryBytes: limits.memoryBytes.nullable(),
      maxOpenFiles: limits.maxOpenFiles.nullable(),
      maxProcesses: limits.maxProcesses.nullable(),
      maxOutputBytes: limits.maxOutputBytes.nullable(),
      maxFileSizeBytes: limits.maxFileSizeBytes.nullable(),
    })
    .strict()
    .optional()
    .describe("Limits of one script run. Leave a limit out to keep it, set it to null to remove it."),
});

export type SandboxPolicyUpdate = z.input<typeof sandboxPolicyUpdateSchema>;
