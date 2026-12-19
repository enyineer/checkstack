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
    "What happens when this host cannot enforce the layer: degrade to the portable subset, or refuse to run.",
  labels: {
    degrade: {
      label: "Degrade",
      description: "Drop to the portable subset and surface the gap per run.",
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
          description: "Max CPU time (RLIMIT_CPU). Distinct from the wall-clock timeout.",
        },
      )
      .optional(),
    memoryBytes: field
      .number({
        label: "Memory",
        description:
          "Max address space (RLIMIT_AS). On the ESM runner also derives " +
          "--smol / --max-old-space-size as the portable fallback.",
        unit: "bytes",
        integer: true,
      })
      .positive()
      .optional(),
    maxOpenFiles: field
      .number({
        label: "Max open files",
        description: "Max open file descriptors (RLIMIT_NOFILE).",
        unit: "files",
        integer: true,
        max: 1_048_576,
      })
      .positive()
      .optional(),
    maxProcesses: field
      .number({
        label: "Max processes",
        description: "Max processes/threads for the run's UID (RLIMIT_NPROC). Fork-bomb guard.",
        unit: "processes",
        integer: true,
        max: 65_536,
      })
      .positive()
      .optional(),
    maxOutputBytes: field
      .number({
        label: "Max output",
        description: "Hard cap on captured stdout+stderr; the runner truncates and flags overflow.",
        unit: "bytes",
        integer: true,
      })
      .positive()
      .optional(),
    maxFileSizeBytes: field
      .number({
        label: "Max file size",
        description: "Max single-file write size (RLIMIT_FSIZE). Disk-filler guard.",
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
          "off = current behavior (full host FS). " +
          "scratch-only = child sees only its per-run scratch dir (writable) + a minimal /usr,/bin,/lib read-only. " +
          "scratch-plus-ro = scratch-only PLUS a read-only bind of resolutionRoot/node_modules for managed packages.",
        labels: {
          off: { label: "Off", description: "Full host filesystem." },
          "scratch-only": {
            label: "Scratch only",
            description: "A per-run directory plus a minimal read-only base.",
          },
          "scratch-plus-ro": {
            label: "Scratch and read-only packages",
            description: "Scratch only, plus the managed packages read-only.",
          },
        },
      })
      .default("off"),
    scratchBytes: field
      .number({
        label: "Scratch size",
        description: "Optional tmpfs size cap for the scratch dir when the mechanism supports it.",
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
          "Which destinations scripts may reach: any, none (loopback only), or only the listed ones.",
        labels: {
          unrestricted: { label: "Unrestricted", description: "Scripts reach any destination." },
          deny: { label: "Deny", description: "No egress (loopback only)." },
          allowlist: { label: "Allowlist", description: "Only the listed destinations." },
        },
      })
      .default("unrestricted"),
    /** v1: IP / CIDR only. Domains are a v2 extension. */
    allow: z
      .array(z.string().max(100))
      .max(500)
      .default([])
      .describe(
        "IPv4/IPv6 addresses or CIDR blocks reachable when mode=allowlist.",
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
        "Extra IPv4/IPv6 addresses or CIDR blocks that are always blocked, even under unrestricted or allowlist.",
      ),
    denyLinkLocalAndMetadata: field
      .boolean({
        label: "Always block link-local and cloud metadata addresses",
        description:
          "Always block 169.254.0.0/16, fc00::/7 link-local, and cloud metadata IPs, even under unrestricted, when a network layer is active.",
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
          "inherit = run as the host process UID (current). drop-to-uid = run as the configured low-priv UID/GID.",
        labels: {
          inherit: { label: "Inherit", description: "Run as the host process UID." },
          "drop-to-uid": {
            label: "Drop to a low-privilege UID",
            description: "Run as the dedicated low-privilege UID and GID.",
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
