import type { AiGuidanceSection } from "./guidance";
import { EXTENDING_GUIDANCE } from "./extending-guidance";

/**
 * Guidance for PLATFORM surfaces whose owning package cannot depend on
 * ai-backend without a cycle (secrets-backend sits below integration-backend,
 * which ai-backend depends on; command-backend is a foundation of every
 * plugin; usage-reporting-backend is depended on by ai-backend for its
 * counters). ai-backend contributes them itself; like every section, each is
 * shown only to principals who hold at least one of its tools.
 */
export const SETTINGS_GUIDANCE: AiGuidanceSection = {
  id: "settings.finding-settings",
  title: "Finding a setting",
  body:
    "When someone asks where to change something (\"where do I set the " +
    "Vault address\", \"how do I create an API token\"), call " +
    "{{tool:command.findSettings}} with a few words from the question. It " +
    "returns only the settings pages and sections this person may open, each " +
    "with a breadcrumb (for example Settings > Organization > Secrets), a deep " +
    "link path and the tools that read or change that section. Give the " +
    "breadcrumb and link, then use the listed tools if they want you to make " +
    "the change. An empty result means the setting does not exist or they " +
    "cannot see it; say that rather than guessing a path.",
  tools: ["command.findSettings"],
};

export const SECRETS_GUIDANCE: AiGuidanceSection = {
  id: "secrets.managing-secrets",
  title: "Managing secrets",
  body:
    "Secrets hold credentials that health checks, automations, integrations, " +
    "telemetry sources and GitOps reference as ${{ secrets.NAME }}. You never " +
    "see or return a secret value; tools return names and metadata only. " +
    "List them with {{tool:secrets.listSecrets}} (it includes each secret's " +
    "rotation status: none, ok, due, overdue or unknown). Before changing or " +
    "deleting a secret, call {{tool:secrets.getSecretUsage}} to see what uses " +
    "it; hidden counts are references in things this person cannot see, so " +
    "never call a secret unused while any count remains. Create a new secret " +
    "with {{tool:secrets.createSecret}} (pass teamId to give a team ownership) " +
    "and replace a value with {{tool:secrets.setSecret}}, which also records " +
    "the rotation. Set or clear a rotation interval with " +
    "{{tool:secrets.updateSecretPolicy}}; when a value was rotated outside " +
    "Checkstack (for example directly in Vault), record it with " +
    "{{tool:secrets.markSecretRotated}}. {{tool:secrets.deleteSecret}} refuses " +
    "a secret that is still referenced; only pass force when the person has " +
    "confirmed the listed references may break. Ask the person to type secret " +
    "values in the Secrets page themselves rather than pasting them into chat.",
  tools: [
    "secrets.listSecrets",
    "secrets.getSecretUsage",
    "secrets.createSecret",
  ],
};

export const USAGE_REPORTING_GUIDANCE: AiGuidanceSection = {
  id: "usage-reporting.usage-reporting",
  title: "Usage reporting",
  body:
    "Usage reporting is opt-in, anonymous product usage data this instance " +
    "can send to the Checkstack maintainers (it is not the OpenTelemetry " +
    "telemetry feature). Nothing is sent until an administrator chooses a " +
    "level: off, basic, usage or errors (each includes the previous). To " +
    "answer \"what does Checkstack send?\", read {{tool:usage-reporting.getStatus}} " +
    "for the current level and whether the environment fixes it, then show " +
    "the real payload with {{tool:usage-reporting.previewReport}}; pass a " +
    "level to see what that level would send before anyone opts in. " +
    "{{tool:usage-reporting.getLastReport}} shows what was actually sent last. " +
    "Always preview before explaining a level, and describe it in plain " +
    "words (no user, system or check names, no URLs, sizes only as ranges). " +
    "You cannot change the level: consent is a human decision and there is " +
    "no tool for it, so never offer to switch reporting on or off for the " +
    "person. Point them to Settings > Platform > Usage reporting (or the " +
    "consent dialog an administrator sees) to choose. If the level is set by " +
    "the environment, say so and name CHECKSTACK_USAGE_REPORTING or " +
    "DO_NOT_TRACK; it cannot be changed in the app, and on a multi-pod " +
    "deployment it must be set on every pod.",
  // Admin-only tools: getStatus is open to every user, so it would show this
  // section to people who cannot act on it.
  tools: ["usage-reporting.previewReport"],
};

export const PLATFORM_GUIDANCE_SECTIONS: readonly AiGuidanceSection[] = [
  SETTINGS_GUIDANCE,
  SECRETS_GUIDANCE,
  USAGE_REPORTING_GUIDANCE,
  EXTENDING_GUIDANCE,
];
