import { defineMessages } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Translatable sentences of the "Script package vulnerability" problem story.
 * Keys are `script-packages.<name>`; `{name}` placeholders are filled from the
 * stored params.
 */
export const scriptPackageProblemMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    headline: "Script package “{package}” has a {severity} security advisory: {advisory}",
    headlineNoTitle: "Script package “{package}” has a {severity} security advisory",
    headlineResolved: "Script package “{package}” no longer has the advisory: {advisory}",
    headlineResolvedNoTitle: "Script package “{package}” no longer has the advisory",
    symptom: "Known security advisory",
    symptomResolved: "Advisory no longer found",
    itemAdvisory: "Advisory in {package}",
    context: "Installed in the script sandbox",
    factSeverity: "Severity",
    factInstalledVersion: "Installed version",
    factAffectedVersions: "Affected versions",
    factScore: "Severity score (CVSS)",
    linkPackage: "Package {package}",
    linkOpenPackages: "Open script packages",
  },
});
