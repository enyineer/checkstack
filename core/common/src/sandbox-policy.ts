import { z } from "zod";
import { field } from "./field";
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
  label: "When a layer can't be enforced",
  description:
    "What happens when this server cannot enforce a protection: run with the protections it can enforce, or refuse to run the script.",
  labels: {
    degrade: {
      label: "Degrade",
      description: "Run with the protections available and show the gap on each run.",
    },
    fail: { label: "Fail", description: "Refuse to run the script (the secure default)." },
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
          label: "CPU time",
          description: "The most processor time a script may use. This is separate from the time limit of the check.",
        },
      )
      .optional(),
    memoryBytes: field
      .number({
        label: "Memory",
        description:
          "The most memory a script may use.",
        unit: "bytes",
        integer: true,
      })
      .positive()
      .optional(),
    maxOpenFiles: field
      .number({
        label: "Max open files",
        description: "The most files a script may have open at the same time.",
        unit: "files",
        integer: true,
        max: 1_048_576,
      })
      .positive()
      .optional(),
    maxProcesses: field
      .number({
        label: "Max processes",
        description: "The most programs a script may start at the same time. Stops a runaway script from flooding the server.",
        unit: "processes",
        integer: true,
        max: 65_536,
      })
      .positive()
      .optional(),
    maxOutputBytes: field
      .number({
        label: "Max output",
        description: "The most text a script may print. Longer output is cut off and marked as cut.",
        unit: "bytes",
        integer: true,
      })
      .positive()
      .optional(),
    maxFileSizeBytes: field
      .number({
        label: "Max file size",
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
        label: "Filesystem confinement",
        description:
          "Which files a script can see. Choose Off to let it see the whole server. " +
          "Choose Scratch only to give it its own temporary folder and nothing else. " +
          "Choose Scratch and read-only packages to also let it use the installed script packages.",
        labels: {
          off: { label: "Off", description: "The script sees the whole server." },
          "scratch-only": {
            label: "Scratch only",
            description: "The script sees only its own temporary folder and the basic system files.",
          },
          "scratch-plus-ro": {
            label: "Scratch and read-only packages",
            description: "The script also sees the installed packages, which it cannot change.",
          },
        },
      })
      .default("off"),
    scratchBytes: field
      .number({
        label: "Scratch size",
        description: "The size limit of a script's temporary folder. Leave empty for no limit.",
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
        label: "Network egress",
        description:
          "Which network addresses scripts may reach: any address, none (only the server itself), or only the ones you list.",
        labels: {
          unrestricted: { label: "Unrestricted", description: "Scripts reach any destination." },
          deny: { label: "Deny", description: "Scripts can only reach the server itself." },
          allowlist: { label: "Allowlist", description: "Scripts can only reach the addresses you list." },
        },
      })
      .default("unrestricted"),
    /** v1: IP / CIDR only. Domains are a v2 extension. */
    allow: z
      .array(z.string().max(100))
      .max(500)
      .default([])
      .describe(
        "IP addresses or ranges scripts may reach when the mode is Allowlist.",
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
        label: "Always block link-local and cloud metadata addresses",
        description:
          "Always block local network addresses and the addresses cloud providers use for instance metadata, even when scripts may reach any address.",
      })
      .default(true),
  })
  .strict();

export type NetworkPolicy = z.infer<typeof networkPolicySchema>;

export const privilegePolicySchema = z
  .object({
    mode: field
      .enum(["inherit", "drop-to-uid"], {
        label: "Privilege",
        description:
          "Which user a script runs as. Choose Inherit to run it as the same user as Checkstack. Choose Drop to a low-privilege user to run it as a user with fewer rights.",
        labels: {
          inherit: { label: "Inherit", description: "Run as the same user as Checkstack." },
          "drop-to-uid": {
            label: "Drop to a low-privilege user",
            description: "Run as a dedicated user with fewer rights.",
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
        label: "Sandbox enabled",
        description: "Turn off to run scripts unsandboxed (not recommended).",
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
