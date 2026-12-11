import { defineConfigRegistry } from "@checkstack/common";

/**
 * The sign-in strategies, whose config a contract carries opaquely.
 * auth-backend validates it for the AI dry run.
 */
export const authStrategyRegistry = defineConfigRegistry({
  id: "auth.strategies",
  label: "Sign-in strategy",
});
