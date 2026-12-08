import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  scriptPackagesRoutes,
  scriptPackagesAccess,
  scriptSandboxAccess,
  scriptPackagesSettingsPage,
  pluginMetadata,
} from "@checkstack/script-packages-common";
import { isAccessRuleSatisfied } from "@checkstack/common";
import { Package } from "lucide-react";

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
 *    Packages section is gated on `script-packages.manage` and the Sandbox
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
  routes: [
    {
      // No route-level access rule: the settings shell gates each section
      // (Packages on `manage`, Sandbox on the sandbox permission), so a
      // sandbox-only caller reaches the page. The sidebar entry shows for
      // either permission.
      route: scriptPackagesRoutes.routes.settings,
      load: loadLandingPage,
      title: "Script packages",
      nav: {
        icon: Package,
        isVisible: ({ accessRules }) =>
          isAccessRuleSatisfied(accessRules, scriptPackagesAccess.manage) ||
          isAccessRuleSatisfied(accessRules, scriptSandboxAccess.manage),
      },
    },
    {
      route: scriptPackagesRoutes.routes.section,
      load: loadLandingPage,
    },
    {
      route: scriptPackagesRoutes.routes.sandbox,
      load: () =>
        import("./pages/SandboxSettingsPage").then((m) => ({
          default: m.SandboxSettingsPage,
        })),
      title: "Script sandbox",
      accessRule: scriptSandboxAccess.manage,
    },
  ],
  settings: {
    pages: [{ descriptor: scriptPackagesSettingsPage, sectionLayout: "tabs" }],
  },
});

export { useScriptPackageTypeAcquisition } from "./useScriptPackageTypeAcquisition";
export { useSdkTypeInjection } from "./useSdkTypeInjection";
