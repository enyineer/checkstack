import {
  coreServices,
  createBackendPlugin,
  namesToResources,
} from "@checkstack/backend-api";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend-api";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import {
  embedCapabilities,
  embedContract,
  embedResource,
  embedSettingsPage,
  embedWidgetSurfaceSettings,
  pluginMetadata,
} from "@checkstack/embed-common";

import { buildEmbedGuidance } from "./ai/guidance";
import {
  entityLinkProviderExtensionPoint,
  widgetExtensionPoint,
} from "@checkstack/embed-backend-api";
import { resolveText } from "@checkstack/common";
import { createEntityLinkProviderRegistry } from "./entity-links";
import { createEmbedRouter } from "./router";
import { createEmbedSchemasHandler } from "./schemas-handler";
import { createWidgetRegistry } from "./widget-registry";
import {
  createWidgetLifecycle,
  createSurfaceSettingsLifecycle,
} from "./widget-lifecycle";

/**
 * The embed platform backend (P1a).
 *
 * Wires the widget registry behind `widgetExtensionPoint`, the read router for
 * `embedContract` (listWidgets / resolveWidgetData / resolveEntityLinks), the
 * entity-link provider extension point a host plugin (Backstage) contributes to,
 * the per-surface admin toggles (the Embeds settings page), the AI guidance and
 * the versioned widget JSON Schema endpoint. It imports NO domain package: the
 * widgets and the entity links arrive through extension points
 * (`.claude/rules/dependencies.md`).
 */
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // The widget registry is created here (register phase) and exposed so ANY
    // plugin can contribute widgets during its own register/init.
    const lifecycle = createWidgetLifecycle();
    const registry = createWidgetRegistry({ lifecycle });
    env.registerExtensionPoint({
      ref: widgetExtensionPoint,
      create: ({ plugin }) => ({
      register: (registration) => registry.register({ registration, plugin }),
    }),
    });

    // Entity-link providers (host-specific glue: Backstage annotations and
    // suggestions) are buffered behind the point until the host contributes.
    const entityLinkProviders = createEntityLinkProviderRegistry();
    env.registerExtensionPoint({
      ref: entityLinkProviderExtensionPoint,
      create: ({ plugin }) => ({
        register: (provider) => {
          entityLinkProviders.register({ owner: plugin, definition: provider });
        },
      }),
    }
    );

    // The embed widget resource is team-scopable; Teams resolves widget ids to
    // titles from the (pod-local, code-backed) registry.
    const registration = env.registerResource({ resource: embedResource });
    env.registerCapabilities(Object.values(embedCapabilities));

    env.registerInit({
      deps: {
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        logger: coreServices.logger,
        settings: coreServices.settings,
      },
      init: async ({ rpc, rpcClient, logger, settings }) => {
        // The per-surface admin toggles: the platform serves the emitted
        // get/update procedures; a handler reads the value with `settings.get`.
        const surfaceLifecycle = createSurfaceSettingsLifecycle({
          lifecycle,
          listWidgets: () => registry.list(),
        });
        env.registerSettings({
          definition: embedWidgetSurfaceSettings,
          beforeChange: surfaceLifecycle.beforeChange,
          onChange: surfaceLifecycle.onChange,
        });

        const internalUrl = process.env.INTERNAL_URL || "http://localhost:3000";
        const router = createEmbedRouter({
          registry,
          entityLinkProviders: () => entityLinkProviders.list(),
          surfaceSettings: () => settings.get(embedWidgetSurfaceSettings),
          rpcClient,
          internalUrl,
        });
        rpc.registerRouter({ router, contract: embedContract });

        // Versioned widget layout JSON Schema at a stable URL
        // (`/api/embed/v1/schemas/widget-layout.v1.json`). A plain HTTP route.
        rpc.registerHttpHandler({ handler: createEmbedSchemasHandler(), path: "/v1/schemas" });

        // Settings > Organization > Embeds (palette, findSettings).
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: { pages: [embedSettingsPage] },
        });

        // AI parity: the widget surfaces and toggles are discoverable and
        // editable by agents (see `.claude/rules/ai-parity.md`).
        const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildEmbedGuidance()) {
          aiGuidance.register(section);
        }

        registration.provide({
          resolver: {
            resolve: async ({ ids }) => {
              const names = new Map<string, string>();
              for (const id of ids) {
                const label = registry.get(id)?.label;
                names.set(id, label === undefined ? id : resolveText(label));
              }
              return namesToResources({ names: names });
            },
            search: async ({ query, limit }) => ({
              items: registry
                .list()
                .map((widget) => ({
                  id: widget.qualifiedId,
                  name: resolveText(widget.label),
                }))
                .filter((widget) =>
                  widget.name.toLowerCase().includes(query.toLowerCase()),
                )
                .slice(0, limit),
            }),
          },
        });

        logger.debug("✅ Embed backend initialized.");
      },
      afterPluginsReady: async ({ emitHook, logger }) => {
        // Widgets registered during boot are announced once the emitter exists.
        await lifecycle.ready({ emitHook, logger });
      },
    });
  },
});

export {
  createWidgetRegistry,
  type RegisteredWidget,
  type WidgetRegistry,
} from "./widget-registry";
