import { isRuleGranted, resolveText } from "@checkstack/common";
import { createOwnedRegistry, enforceConfigBounds } from "@checkstack/backend-api";
import {
  defineAccessRule,
  type AccessRule,
} from "@checkstack/common";
import type {
  ErasedNotificationStrategy,
  NotificationStrategyRegistry,
  RegisteredNotificationStrategy,
} from "@checkstack/notification-backend-api";

/**
 * Registry for notification strategies.
 *
 * Maintained by notification-backend. Strategies are contributed by other
 * plugins via `notificationStrategyExtensionPoint`, which registers through the
 * handle `forPlugin` returns.
 */
export interface NotificationStrategyRegistryWithRules
  extends NotificationStrategyRegistry {
  /**
   * Access rules synthesized for the registered strategies, grouped by the
   * owning plugin. Emitted via `coreHooks.accessRulesRegistered` so the
   * auth-backend syncs them into the `access_rule` table. A strategy that
   * declares `access.unrestricted` has no rule.
   */
  getNewAccessRules: () => Array<{
    accessRule: AccessRule;
    ownerPluginId: string;
  }>;
}

/**
 * Create a new notification strategy registry instance. Built on
 * `createOwnedRegistry`: a duplicate strategy id throws naming both plugins, and
 * an uninstalled plugin's strategies and their synthesized access rules are
 * removed together (`onRemoved` keeps the derived bookkeeping consistent and
 * calls the strategy's `dispose`).
 */
export function createNotificationStrategyRegistry({
  onDisposeError = () => {},
}: {
  /** Called when a strategy's `dispose` fails; removal still completes. */
  onDisposeError?: (args: { qualifiedId: string; error: unknown }) => void;
} = {}): NotificationStrategyRegistryWithRules {
  // Derived state, one record per registered strategy; kept in step with the
  // owned registry through `onRemoved`.
  const derived = new Map<
    string,
    {
      registered: RegisteredNotificationStrategy;
      accessRule: AccessRule | undefined;
      ownerPluginId: string;
    }
  >();

  const strategies = createOwnedRegistry<ErasedNotificationStrategy>({
    name: "notification.strategy",
    idMode: "prefix",
    validate: ({ definition, id }) => {
      enforceConfigBounds({
        label: `notification-strategy:${id}`,
        schema: definition.config.schema,
      });
      if (definition.userConfig) {
        enforceConfigBounds({
          label: `notification-strategy-user-config:${id}`,
          schema: definition.userConfig.schema,
        });
      }
    },
    onRemoved: (entry) => {
      derived.delete(entry.id);
      try {
        void Promise.resolve(entry.definition.dispose?.()).catch((error) => {
          onDisposeError({ qualifiedId: entry.id, error });
        });
      } catch (error) {
        onDisposeError({ qualifiedId: entry.id, error });
      }
    },
  });

  const registerFor = ({
    plugin,
    strategy,
  }: {
    plugin: { pluginId: string };
    strategy: ErasedNotificationStrategy;
  }): void => {
    const entry = strategies.register({ owner: plugin, definition: strategy });
    const qualifiedId = entry.id;

    // Single source of truth: the rule emitted for the DB sync and the id
    // checked by `getStrategiesForUser` derive from the same AccessRule, so
    // the two can never drift apart. The emitted id is qualified with the
    // owner plugin id (`{ownerPluginId}.strategy.{id}.manage`) to match the
    // id shape of every other registered rule - that prefix is also what
    // the plugin-deregistered cleanup sweeps by.
    let accessRule: AccessRule | undefined;
    let accessRuleId: string | undefined;
    if (!strategy.access?.unrestricted) {
      const rule = defineAccessRule(
        { pluginId: plugin.pluginId },
        {
          resource: `strategy.${strategy.id}`,
          label: strategy.label,
          // A channel is one of its kind ("Slack"): its name has no plural.
          labelPlural: strategy.label,
          level: "manage",
          description:
            strategy.access?.description ??
            `Use ${resolveText(strategy.label)} notification channel`,
        },
      );
      accessRuleId = `${plugin.pluginId}.${rule.id}`;
      accessRule = { ...rule, id: accessRuleId };
    }

    // Already erased by `defineNotificationStrategy` (which parses configs
    // before the typed functions run), so heterogeneous storage needs no cast.
    const registered: RegisteredNotificationStrategy = {
      ...strategy,
      qualifiedId,
      ownerPluginId: plugin.pluginId,
      accessRuleId,
    };

    derived.set(qualifiedId, {
      registered,
      accessRule,
      ownerPluginId: plugin.pluginId,
    });
  };

  return {
    forPlugin({ plugin }) {
      return {
        register: ({ strategy }) => registerFor({ plugin, strategy }),
      };
    },

    getStrategy({ qualifiedId }) {
      return derived.get(qualifiedId)?.registered;
    },

    getStrategies() {
      return [...derived.values()].map((d) => d.registered);
    },

    getStrategiesForUser({ accessRules }) {
      // Admins carry the `"*"` wildcard (enriched users collapse the admin
      // role to it) - honour it like every other access-rule check.
      return [...derived.values()]
        .map((d) => d.registered)
        .filter(
          (s) =>
            s.accessRuleId === undefined ||
            isRuleGranted({ granted: [...accessRules], rule: s.accessRuleId }),
        );
    },

    getNewAccessRules() {
      return [...derived.values()].flatMap((d) =>
        d.accessRule
          ? [{ accessRule: d.accessRule, ownerPluginId: d.ownerPluginId }]
          : [],
      );
    },
  };
}
