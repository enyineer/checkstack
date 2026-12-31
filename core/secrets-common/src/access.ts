import { defineAccessRule, defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Secrets: a team-scopable resource. Team grants on a secret are keyed on
 * `secrets.secret` + the secret NAME (names are unique and immutable, and every
 * procedure addresses a secret by name).
 *
 * `read` lets a user see secret NAMES + metadata (never values), e.g. for
 * the `${{ secrets.* }}` editor autocomplete. `manage` lets a user create,
 * rotate, and delete secrets and configure the active backend.
 *
 * A team that OWNS a secret (an `owner`/`editor` grant on
 * `secrets.secret:<name>`) may rotate, re-describe and delete it without the
 * global manage rule, and a team with a `creator` grant may create new secrets
 * it then owns. Backend configuration stays global-only.
 */
export const secretsResource = defineResource({
  plugin: pluginMetadata,
  id: "secret",
  label: "Secret",
  labelPlural: "Secrets",
  levels: {
    read: { description: "See the names of secrets and where they are used, never the values" },
    manage: {
      description: "Create, replace and delete secrets, and choose where they are kept",
    },
  },
});

/**
 * Reference (USE) named secrets via `${{ secrets.NAME }}` in a configuration
 * you author - a health check, an automation action's `secretEnv`, ... - when
 * you do NOT hold the global manage rule of the resource you are saving.
 *
 * Without it, a team-scoped manager could point a check / script they own at
 * an arbitrary platform secret and exfiltrate its value. Holders of the
 * resource's GLOBAL manage rule (and `*` admins) may reference secrets
 * without it. Deliberately NOT default-granted.
 *
 * A separate `secret-reference` resource (not `secret.operate`) on purpose:
 * managing secrets (`secret.manage`) must NOT silently imply using every
 * secret in a script, so the two stay independent grants.
 *
 * Qualified id: `secrets.secret-reference.operate`.
 */
export const secretsReferenceRule = defineAccessRule({
  plugin: pluginMetadata,
  resource: "secret-reference", label: "Secret reference", labelPlural: "Secret references",
  level: "operate",
  description:
    "Use any secret (${{ secrets.NAME }}) in what you set up, for example a health check your team owns",
});

/** Rules by name, for `proc({ access: [...] })`. */
export const secretsAccess = {
  secret: secretsResource.rules,
  reference: secretsReferenceRule,
};

/** Resource types by name, for capability call sites (`useCanAccessType`, ...). */
export const secretsResourceTypes = {
  secret: secretsResource.type,
};
