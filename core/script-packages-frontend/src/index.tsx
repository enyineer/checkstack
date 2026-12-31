import { createFrontendPlugin } from "@checkstack/frontend-api";
import { scriptPackageVulnerabilityEvidence } from "./problem-evidence";
import { scriptPackagesStoryLinkResolver } from "./story-links";
import {
  scriptPackagesSettingsPage,
  pluginMetadata,
} from "@checkstack/script-packages-common";

const loadLandingPage = () =>
  import("./pages/ScriptPackagesLanding").then((m) => ({
    default: m.ScriptPackagesLanding,
  }));

/**
 * Frontend plugin for script-package management.
 *
 * Routes:
 *  - `/settings/script-packages` -> the admin settings page (allowlist,
 *    registry/storage summary, install state + size, satellite sync). The
 *    Packages section is gated on `script-packages.read` (read-only; each
 *    control is gated on its own procedure) and the Sandbox
 *    section on `script-sandbox.manage` by the settings shell; the route has
 *    no rule of its own so either permission reaches the page.
 *  - `/settings/script-packages/sandbox` -> the global script-sandbox policy editor,
 *    gated on the dedicated admin `script-sandbox.manage` permission.
 *
 * The `useScriptPackageTypeAcquisition()` hook (exported below) gives editor
 * pages a lazy ATA resolver + install reset-key to pass to `DynamicForm`'s
 * `acquireTypes` / `acquireResetKey`, so a script editor fetches + registers
 * the `.d.ts` of any npm package it imports (incl. `@types/*`) on demand.
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        descriptor: scriptPackagesSettingsPage,
        sectionLayout: "tabs",
        // The page route is gated by the union of its sections, so either
        // permission reaches it; the settings shell then shows each section
        // only to who may change it.
        load: loadLandingPage,
        sectionLoads: {
          sandbox: () =>
            import("./pages/SandboxSettingsPage").then((m) => ({
              default: m.SandboxSettingsPage,
            })),
        },
      },
    ],
  },
  extensions: [scriptPackageVulnerabilityEvidence, scriptPackagesStoryLinkResolver],
});

export { useScriptPackageTypeAcquisition } from "./useScriptPackageTypeAcquisition";
export { useSdkTypeInjection } from "./useSdkTypeInjection";
