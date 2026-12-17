import {
  coreServices,
  createBackendPlugin,
} from "@checkstack/backend-api";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend";
import { searchProviderExtensionPoint } from "@checkstack/command-backend";
import {
  embedContract,
  embedResource,
  embedSettingsPage,
  embedWidgetSurfaceSettings,
  pluginMetadata,
} from "@checkstack/embed-common";

import { buildEmbedGuidance } from "./ai/guidance";
import {
  entityLinkProviderExtensionPoint,
  type EntityLinkProvider,
} from "./entity-links";
import { createEmbedRouter } from "./router";
import { createEmbedSchemasHandler } from "./schemas-handler";
import { createWidgetRegistry, widgetExtensionPoint } from "./widget-registry";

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
    const registry = createWidgetRegistry();
    env.registerExtensionPoint(widgetExtensionPoint, ({ plugin }) => ({
      register: (registration) => registry.register(registration, plugin),
    }));

    // Entity-link providers (host-specific glue: Backstage annotations and
    // suggestions) are buffered behind the point until the host contributes.
    const entityLinkProviders: EntityLinkProvider[] = [];
    env.registerExtensionPoint(entityLinkProviderExtensionPoint, () => ({
      register: (provider) => {
        entityLinkProviders.push(provider);
      },
    }));

    // The embed widget resource is team-scopable; Teams resolves widget ids to
    // titles from the (pod-local, code-backed) registry.
    const registration = env.registerResource(embedResource, {});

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
        env.registerSettings(embedWidgetSurfaceSettings, {});

        const internalUrl = process.env.INTERNAL_URL || "http://localhost:3000";
        const router = createEmbedRouter({
          registry,
          entityLinkProviders: () => entityLinkProviders,
          surfaceSettings: () => settings.get(embedWidgetSurfaceSettings),
          rpcClient,
          internalUrl,
        });
        rpc.registerRouter(router, embedContract);

        // Versioned widget layout JSON Schema at a stable URL
        // (`/api/embed/v1/schemas/widget-layout.v1.json`). A plain HTTP route.
        rpc.registerHttpHandler(createEmbedSchemasHandler(), "/v1/schemas");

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
            resolveNames: async (ids) => {
              const names = new Map<string, string>();
              for (const id of ids) {
                names.set(id, registry.get(id)?.title ?? id);
              }
              return names;
            },
            search: async (query, limit) =>
              registry
                .list()
                .filter((widget) =>
                  widget.title.toLowerCase().includes(query.toLowerCase()),
                )
                .slice(0, limit)
                .map((widget) => ({ id: widget.qualifiedId, name: widget.title })),
          },
        });

        logger.debug("✅ Embed backend initialized.");
      },
    });
  },
});

export {
  defineEmbedWidget,
  widgetExtensionPoint,
  createWidgetRegistry,
  type EmbedWidgetDefinition,
  type EmbedWidgetRegistration,
  type EmbedWidgetResolveContext,
  type EmbedWidgetSpec,
  type RegisteredWidget,
  type WidgetExtensionPoint,
  type WidgetRegistry,
} from "./widget-registry";
export {
  entityLinkProviderExtensionPoint,
  type EntityLinkProvider,
  type EntityLinkProviderExtensionPoint,
  type EntityLinkResolution,
  type EntityLinkResolveArgs,
} from "./entity-links";
export { chunkIds } from "./chunk";
