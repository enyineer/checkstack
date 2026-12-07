import type { AiGuidanceSection } from "./guidance";

/**
 * Guidance for PLATFORM surfaces whose owning package cannot depend on
 * ai-backend without a cycle (secrets-backend sits below integration-backend,
 * which ai-backend depends on; command-backend is a foundation of every
 * plugin). ai-backend contributes them itself; like every section, each is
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

export const PLATFORM_GUIDANCE_SECTIONS: readonly AiGuidanceSection[] = [
  SETTINGS_GUIDANCE,
  SECRETS_GUIDANCE,
];
