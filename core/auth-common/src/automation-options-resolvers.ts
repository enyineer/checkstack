import { pluginMetadata } from "./plugin-metadata";
import { defineOptionsResolver } from "@checkstack/common";

/**
 * The picker over users. Users are not a team-scopable resource, so a config
 * field holding a user id is a `field.options(AUTH_USER_OPTIONS_RESOLVER)` (or
 * declares `"x-options-resolver": AUTH_USER_OPTIONS_RESOLVER.id`), and
 * auth-frontend contributes the list through `OptionsResolverSlot`.
 */
export const AUTH_USER_OPTIONS_RESOLVER = defineOptionsResolver({ plugin: pluginMetadata, id: "users" });
