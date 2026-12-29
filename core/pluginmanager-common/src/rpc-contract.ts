import { z } from "zod";
import {
  createClientDefinition,
  proc,
  pluginSourceSchema,
  ResourceIdSchema,
} from "@checkstack/common";
import { pluginManagerAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  installPreviewSchema,
  uninstallPreviewSchema,
  installedPluginSchema,
  pluginDataConflictSchema,
  installEventSchema,
  extensionPointListingSchema,
  installSourceSchema,
  installChangeSchema,
  pluginInstanceStateSchema,
} from "./schemas";

// Confirmation tokens: the UI must echo back a typed phrase before destructive
// or potentially-malicious mutations are accepted. Mirrors the strong typed
// confirmation modal pattern used in the install/uninstall UI.
const installConfirmTokenSchema = z
  .string()
  .min(1, "Type the confirmation text.")
  .max(200)
  .describe("The typed confirmation phrase the user entered.");
const uninstallConfirmTokenSchema = z
  .string()
  .min(1, "Type the confirmation text.")
  .max(200)
  .describe("The typed confirmation phrase the user entered.");

const pluginNameSchema = z
  .string()
  .min(1)
  .max(214)
  .describe("Package name of the plugin, as listed by pluginmanager.list.");

export const pluginManagerContract = {
  /**
   * Every extension point on this instance and what each plugin registered on
   * it (strategies, actions, widgets, providers, ...).
   */
  listExtensionPoints: proc({
    ai: {
      label: "List extension points",
      effect: "read",
      description:
        "List the extension points of this instance (health check strategies, automation actions, status page widgets, integration providers, and so on) with the plugin that offers each and every definition registered on it. Use it to see which parts are available on THIS instance instead of guessing.",
    },
    userType: "user",
    access: [pluginManagerAccess.view],
  })
    .input(z.void())
    .output(z.object({ extensionPoints: z.array(extensionPointListingSchema) })),

  /**
   * The product names of plugins by plugin id, for every "owned by" badge in
   * the UI. A plugin's title is public product copy (like the API reference),
   * so any signed-in user may read it; nothing about the install state leaks.
   */
  getPluginTitles: proc({
    ai: {
      label: "Get plugin titles",
      effect: "read",
      description:
        "Look up the display names of plugins by plugin id (for example `integration-jira` is shown as \"Jira integration\"). Ids that are not loaded are omitted.",
    },
    userType: "user",
    // Public product names: no capability to grant, nothing to scope.
    access: [],
  })
    .input(z.object({ pluginIds: z.array(z.string().min(1).max(100)).max(200) }))
    .output(z.object({ titles: z.record(z.string(), z.string()) })),

  /**
   * The install sources this instance offers (npm, tarball upload, GitHub
   * release, plus any a plugin contributed). Drives the install page's tabs.
   */
  listInstallSources: proc({
    ai: {
      label: "List install sources",
      effect: "read",
      description:
        "List the sources a plugin can be installed from on this instance (npm, tarball upload, GitHub release, and any contributed by plugins) with the fields each one takes. Use it to build the `source` for {{tool:pluginmanager.previewInstall}}.",
    },
    userType: "user",
    access: [pluginManagerAccess.manage],
  })
    .input(z.void())
    .output(z.object({ sources: z.array(installSourceSchema) })),

  /**
   * List all installed plugins (local monorepo + runtime-installed).
   */
  list: proc({
    ai: {
      label: "List installed plugins",
      effect: "read",
      description:
        "List all installed plugins, both built in and runtime-installed, with their versions and state.",
    },
    userType: "user",
    access: [pluginManagerAccess.view],
  })
    .input(z.void())
    .output(
      z.object({
        /** The running Checkstack release, which is the version of every built-in plugin. */
        releaseVersion: z.string(),
        plugins: z.array(installedPluginSchema),
      }),
    ),

  /**
   * Resolve a `PluginSource` to its full bundle metadata + compatibility
   * issues. Performs no destructive ops — pure preview for the UI's
   * typed-confirmation modal.
   */
  previewInstall: proc({
    docs: {
      summary: "Show what a plugin package contains before installing it",
      sideEffects: ["Contacts the package source; nothing is installed."],
    },
    ai: {
      label: "Preview plugin install",
      effect: "mutate",
      description:
        "Resolve a plugin source to its bundle metadata and compatibility issues without installing anything. Run this before {{tool:pluginmanager.install}}.",
    },
    userType: "user",
    access: [pluginManagerAccess.manage],
  })
    .input(z.object({ source: pluginSourceSchema }))
    .output(installPreviewSchema),

  /**
   * Install a plugin (or bundle) from a source, or replace the installed
   * version of it. Re-runs every check: the preview is non-binding.
   *
   * The plugin is started on the instance handling the call first. When it does
   * not start, nothing is saved, the version that ran before runs again and the
   * call fails with the reason. Then every other instance follows, and
   * `instances` says how each of them fared.
   */
  install: proc({
    ai: {
      label: "Install plugin",
      effect: "destructive",
      description:
        "Install a plugin or bundle from a source and load it on all instances, or upgrade or downgrade the installed version of it in place (its data is kept). When the new version does not start, the call fails and the old version keeps running. This runs third-party code on the platform and requires the typed confirmation phrase from the user; preview with {{tool:pluginmanager.previewInstall}} first.",
    },
    userType: "user",
    access: [pluginManagerAccess.manage],
  })
    .input(
      z.object({
        source: pluginSourceSchema,
        confirm: installConfirmTokenSchema,
      }),
    )
    .output(
      z.object({
        /**
         * True when every running instance runs this version. False: the
         * instance that handled the call runs it, and `instances` and
         * `pendingInstances` say which others do not.
         */
        success: z.boolean(),
        bundleId: ResourceIdSchema.nullable(),
        installedPackages: z.array(z.string()),
        change: installChangeSchema,
        version: z.string(),
        /** The version it replaced. */
        previousVersion: z.string().optional(),
        /**
         * How every running instance fared. An instance that did not answer in
         * time is missing here and counted in `pendingInstances`.
         */
        instances: z.array(pluginInstanceStateSchema),
        pendingInstances: z.number().int().nonnegative(),
      }),
    ),

  /**
   * Resolve a plugin id to the cleanup picture: siblings, dependents, what
   * data will be deleted. Used by the uninstall typed-confirmation modal.
   */
  previewUninstall: proc({
    ai: {
      label: "Preview plugin uninstall",
      effect: "read",
      description:
        "Show what uninstalling a plugin would affect: bundle siblings, dependents and data that would be deleted. Run before {{tool:pluginmanager.uninstall}}.",
    },
    userType: "user",
    access: [pluginManagerAccess.manage],
  })
    .input(z.object({ pluginName: pluginNameSchema }))
    .output(uninstallPreviewSchema),

  /**
   * Uninstall a plugin (and its bundle siblings). Originator owns destructive
   * cleanup; receiving instances do in-process teardown only.
   */
  uninstall: proc({
    ai: {
      label: "Uninstall plugin",
      effect: "destructive",
      description:
        "Uninstall a plugin and its bundle siblings, optionally deleting its database schema and configuration, and optionally cascading to dependents. Data deletion cannot be undone; preview with {{tool:pluginmanager.previewUninstall}} first.",
    },
    userType: "user",
    access: [pluginManagerAccess.manage],
  })
    .input(
      z.object({
        pluginName: pluginNameSchema,
        deleteSchema: z
          .boolean()
          .describe("Also drop the plugin's database schema. Cannot be undone."),
        deleteConfigs: z
          .boolean()
          .describe("Also delete the plugin's stored configuration."),
        cascade: z
          .boolean()
          .describe("Also uninstall plugins that depend on this one."),
        confirm: uninstallConfirmTokenSchema,
      }),
    )
    .output(
      z.object({
        success: z.boolean(),
        uninstalledPackages: z.array(z.string()),
        /** Schemas that were kept because another plugin owns them. */
        schemasKept: z.array(z.string()),
      }),
    ),

  /**
   * Renamed plugins that found data under BOTH their old and their new id.
   * Every other rename is carried over without anybody noticing.
   */
  listDataConflicts: proc({
    ai: {
      label: "List plugin data conflicts",
      effect: "read",
      description:
        "List the plugins that were renamed and hold data under both their old and their new id, so an administrator has to choose which data the plugin uses. Usually empty. Decide one with {{tool:pluginmanager.resolveDataConflict}}.",
    },
    userType: "user",
    access: [pluginManagerAccess.manage],
  })
    .input(z.void())
    .output(z.object({ conflicts: z.array(pluginDataConflictSchema) })),

  /** Choose which data a renamed plugin uses. The other data is kept. */
  resolveDataConflict: proc({
    ai: {
      label: "Choose a renamed plugin's data",
      effect: "mutate",
      description:
        "Choose which data a renamed plugin uses when both its old and its new id hold some. It takes effect at once on every server. The data that is not chosen stays in the database. Get the ids from {{tool:pluginmanager.listDataConflicts}}, and ask the user which data they want.",
    },
    userType: "user",
    access: [pluginManagerAccess.manage],
  })
    .input(
      z.object({
        pluginId: z.string().min(1).max(63).describe("The plugin's current id."),
        previousPluginId: z.string().min(1).max(63).describe("The id it was known by."),
        choice: z
          .enum(["current", "previous"])
          .describe(
            "`previous`: the plugin uses the data from before it was renamed. `current`: it keeps what it uses now.",
          ),
      }),
    )
    .output(z.object({ resolved: z.boolean() })),

  /**
   * Audit/error event log. Used by the admin Events page to surface partial
   * failures (originator died mid-install, instance failed in-process load,
   * etc.) for manual remediation.
   */
  listEvents: proc({
    ai: {
      label: "List plugin events",
      effect: "read",
      description:
        "List the plugin install and uninstall audit events, including partial failures, optionally for one plugin name. Use this to diagnose a failed install.",
    },
    userType: "user",
    access: [pluginManagerAccess.view],
  })
    .input(
      z.object({
        pluginName: pluginNameSchema.optional(),
        limit: z
          .number()
          .int()
          .positive()
          .max(500)
          .default(100)
          .describe("Maximum number of events to return, newest first."),
      }),
    )
    .output(z.object({ events: z.array(installEventSchema) })),
};

export const PluginManagerApi = createClientDefinition({ plugin: pluginMetadata, contract: pluginManagerContract });
