import type { z } from "zod";
import type {
  InstallPackageMetadata,
  PluginBundleManifest,
  PluginSource,
  Text,
} from "@checkstack/common";
import { createExtensionPoint } from "./extension-point";

// ─────────────────────────────────────────────────────────────────────────────
// Runtime-only types for the plugin installer pipeline.
//
// `PluginSource` (the open `{ type, ...fields }` envelope) lives in `@checkstack/common`
// because it must be referenceable from contracts. The interfaces below are
// implemented by services running on the backend, so they live here.
// ─────────────────────────────────────────────────────────────────────────────

export interface FetchedTarball {
  tarball: Uint8Array;
  packageJson: InstallPackageMetadata;
  /**
   * Set when the fetched tarball is a bundle (outer `.tgz` containing
   * sibling tarballs and a `bundle.json`). The siblings array contains
   * already-extracted per-package tarballs.
   */
  bundle?: {
    manifest: PluginBundleManifest;
    siblings: Array<{
      tarball: Uint8Array;
      packageJson: InstallPackageMetadata;
    }>;
  };
}

export interface InstalledArtifact {
  /** The npm package name (matches `packageJson.name`) */
  name: string;
  /** Absolute path to the installed plugin under the runtime dir */
  path: string;
  /** The installed version */
  version: string;
}

/**
 * Per-source installer.
 *
 * Two-phase by design:
 *   1. fetchTarball(source)         — pulls bytes; does NOT install anything.
 *                                     Originator runs this once, persists the
 *                                     bytes to plugin_artifacts, then broadcasts.
 *   2. installFromArtifact({ ... }) — extracts the tarball into the plugin
 *                                     runtime dir via `bun install ... --no-save
 *                                     --ignore-scripts` (unless allowInstallScripts).
 *                                     Every instance runs this when handling
 *                                     the broadcast.
 *
 * An installer also DESCRIBES itself, so the install UI is driven by the
 * registry instead of a hard-coded list of tabs: `id` is the `type` of the
 * `PluginSource` it handles, `label`/`description` are the tab, and `fields`
 * is the zod object of the fields a user fills in (rendered as a form).
 */
export interface PluginInstaller {
  /** The `PluginSource.type` this installer handles. Built-ins are unqualified (`npm`); a contributed installer is `<pluginId>.<id>`. */
  readonly id: string;
  /** Tab title in the install UI. */
  readonly label: Text;
  /** One line under the tab. */
  readonly description?: Text;
  /**
   * `"form"`: the user fills `fields` and the result is `{ type: id, ...values }`.
   * `"upload"`: the user uploads a `.tgz` to the upload endpoint, which stores
   * it and returns an `artifactId`; the source is `{ type: id, artifactId, filename }`.
   */
  readonly input: "form" | "upload";
  /** The user-facing fields (without `type`). Required for `input: "form"`. */
  readonly fields?: z.ZodObject;
  fetchTarball(source: PluginSource): Promise<FetchedTarball>;
  installFromArtifact(input: {
    tarball: Uint8Array;
    pluginName: string;
    allowInstallScripts?: boolean;
  }): Promise<InstalledArtifact>;
}

/**
 * Registry of per-source installers, indexed by `PluginSource["type"]` (an open
 * string). Owned: a duplicate id throws naming both contributors, and a
 * contributing plugin's installers leave with it on uninstall.
 */
export interface PluginInstallerRegistry {
  /** Register an installer for `owner`. Built-ins use the owner `core`. */
  register(args: {
    installer: PluginInstaller;
    owner: { pluginId: string };
  }): void;
  /** Every registered installer, in registration order (drives the install UI). */
  list(): PluginInstaller[];
  forSource(type: PluginSource["type"]): PluginInstaller;
  fetchTarball(source: PluginSource): Promise<FetchedTarball>;
}

/** Contribute an install source: `register(installer)`. The id is stored as `<pluginId>.<installer.id>`. */
export interface PluginInstallerExtensionPoint {
  register(installer: PluginInstaller): void;
}

/**
 * Register a plugin install source (a registry, an artifact store, ...) that
 * the install UI offers next to npm, tarball upload and GitHub releases.
 */
export const pluginInstallerExtensionPoint =
  createExtensionPoint<PluginInstallerExtensionPoint>({
    plugin: { pluginId: "pluginmanager" },
    id: "installer",
    contributions: { register: { ids: "given", idAt: "id" } },
    description: "Register a plugin install source (a registry, an artifact store, ...) that the install UI offers next to npm, tarball upload and GitHub releases.",
    since: "1.0.0",
  });
