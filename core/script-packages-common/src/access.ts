import { defineAccessRule } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the script-packages plugin.
 *
 * Installing npm packages is an install-time RCE / supply-chain vector
 * (postinstall scripts, transitive deps), so management gets its own
 * dedicated, grantable permission (`script-packages.manage`) rather than
 * riding a general role. Everything that only reads state (the allowlist,
 * install state and registry settings without any token, audit
 * findings, `getManifest`, `downloadBlob`, and the cacheable
 * package-type-closure HTTP route) is `script-packages.read`, so a viewer sees
 * the settings page read-only and editors and reconcilers can use the
 * manifest.
 */
export const scriptPackagesAccess = {
  /**
   * Read-only access: the allowlist and settings (no tokens), install state,
   * and for editor IntelliSense + runtime reconcilers the desired manifest,
   * blob download and package `.d.ts`.
   */
  read: defineAccessRule({ plugin: pluginMetadata, resource: "script-packages", label: "Script package", labelPlural: "Script packages", level: "read", description: "Read installed script packages, manifest, and types" }),

  /**
   * Management access: edit the allowlist, registry config,
   * trigger installs. Dedicated grantable
   * permission because installing packages can execute code at install
   * time.
   */
  manage: defineAccessRule({ plugin: pluginMetadata, resource: "script-packages", label: "Script package", labelPlural: "Script packages", level: "manage", description: "Manage script packages (allowlist, registry, installs)" }),
};

/**
 * Dedicated, admin-only access for the GLOBAL script-sandbox policy settings.
 *
 * The global sandbox policy controls how EVERY user-authored script run is
 * confined cluster-wide (resource caps, filesystem confinement, network egress,
 * privilege drop). Loosening it - or disabling it - is a privileged,
 * security-critical operation distinct from managing the package allowlist, so
 * it gets its OWN grantable permission rather than riding `automationAccess.manage`
 * or `script-packages.manage`. Per the maintainer it is admin-only for BOTH read
 * and write: viewing the policy reveals the cluster's exact egress/filesystem
 * posture, so the read endpoint is gated by the same permission as the write.
 *
 * Modeled as a single `manage` level on a dedicated `script-sandbox` resource
 * (one admin-only level is the right shape here since read and write share the
 * same gate). The resource is a noun, not a verb workaround, so the id stays.
 * Capability: `script-packages.manageSandbox` (admin).
 */
export const scriptSandboxAccess = {
  /**
   * View AND edit the global script-sandbox policy. Admin-only; not granted to
   * regular authenticated users by default.
   */
  manage: defineAccessRule({ plugin: pluginMetadata, resource: "script-sandbox", label: "Script sandbox", labelPlural: "Script sandboxes", level: "manage", description: "View and edit the global script-sandbox policy (resource caps, filesystem, network egress, privilege)" }),
};
