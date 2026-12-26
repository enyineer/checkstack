import {
  compareRegistryEntries,
  resolveText,
  toRegistryMetaDto,
} from "@checkstack/common";
import type {
  AuthStrategy,
  AuthStrategySetup,
} from "@checkstack/auth-backend-api";
import {
  resolveAuthClientFlow,
  type AuthClientFlow,
} from "@checkstack/auth-common";

/**
 * Whether a signed-in user can connect this strategy from their profile:
 * `oauth` methods (better-auth links the account) and `external` ones that
 * accept a link intent. A password method is set, not connected. Decided from
 * the declared kind and flag, never the id.
 */
export function strategySupportsConnect({
  strategy,
}: {
  strategy: Pick<AuthStrategy<unknown>, "kind" | "supportsLinkIntent">;
}): boolean {
  switch (strategy.kind) {
    case "local-credential": {
      return false;
    }
    case "oauth": {
      return true;
    }
    case "external": {
      return strategy.supportsLinkIntent === true;
    }
  }
}

/**
 * Whether a method has every setting it needs to sign somebody in. The one
 * answer for the whole product, judged like a notification channel: a setting
 * with a default is not missing, and a method whose settings are optional in
 * the form but needed to work (`isConfigured`) says so itself.
 */
export function isStrategyConfigured({
  strategy,
  stored,
}: {
  strategy: Pick<AuthStrategy<unknown>, "config" | "isConfigured">;
  /** The saved settings, or undefined when nothing was saved. */
  stored: unknown;
}): boolean {
  let config = stored;
  if (config === undefined) {
    const defaults = strategy.config.safeValidate({});
    if (!defaults.success) return false;
    config = defaults.data;
  }
  return strategy.isConfigured?.({ config }) ?? true;
}

/** Whether people register with this method on a sign-up form. */
export function strategyRequiresManualRegistration({
  strategy,
}: {
  strategy: Pick<AuthStrategy<unknown>, "kind" | "requiresManualRegistration">;
}): boolean {
  return (
    strategy.requiresManualRegistration ?? strategy.kind === "local-credential"
  );
}

/**
 * The client flow the login page runs. An `oauth` method's flow is derived from
 * its descriptor (never declared), a `local-credential` method has none.
 */
export function strategyClientFlow({
  strategy,
}: {
  strategy: Pick<AuthStrategy<unknown>, "kind" | "clientFlow">;
}): AuthClientFlow | undefined {
  switch (strategy.kind) {
    case "local-credential": {
      return undefined;
    }
    case "oauth": {
      return { type: "oauth" };
    }
    case "external": {
      return strategy.clientFlow
        ? resolveAuthClientFlow({ flow: strategy.clientFlow })
        : undefined;
    }
  }
}

/** The shared registry metadata of a strategy as served. */
export function strategyMeta({
  strategy,
}: {
  strategy: AuthStrategy<unknown>;
}) {
  return toRegistryMetaDto({ definition: strategy });
}

/** Resolve a strategy's setup (URLs and instructions) to the served strings. */
export function resolveStrategySetup({
  setup,
  staticInstructions,
}: {
  setup: AuthStrategySetup | undefined;
  staticInstructions: AuthStrategy<unknown>["adminInstructions"];
}): {
  setupUrls: {
    id: string;
    label: string;
    url: string;
    description?: string;
  }[];
  adminInstructions: string | undefined;
} {
  const instructions = setup?.instructions ?? staticInstructions;
  return {
    setupUrls: (setup?.urls ?? []).map((url) => ({
      id: url.id,
      label: resolveText(url.label),
      url: url.url,
      ...(url.description === undefined
        ? {}
        : { description: resolveText(url.description) }),
    })),
    adminInstructions:
      instructions === undefined ? undefined : resolveText(instructions),
  };
}

/** Strategies in picker order: ascending `order`, then label, then id. */
export function sortStrategies<T extends AuthStrategy<unknown>>({
  strategies,
}: {
  strategies: readonly T[];
}): T[] {
  return strategies.toSorted((a, b) => compareRegistryEntries(a, b));
}
