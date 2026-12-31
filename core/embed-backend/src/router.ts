import { ORPCError } from "@orpc/server";
import {
  createUserScopedRpcClient,
  forwardableAuthHeadersFrom,
  implementContract,
  readScopeOf,
  type RpcClient,
} from "@checkstack/backend-api";
import {
  embedContract,
  type EmbedWidgetSurfaceSettings,
  type WidgetSurface,
} from "@checkstack/embed-common";

import { resolveText } from "@checkstack/common";
import type {
  EmbedWidgetPrincipal,
  EntityLinkProvider,
  EntitySubject,
} from "@checkstack/embed-backend-api";
import {
  buildWidgetContext,
  dedupeEntityLinks,
  listWidgets,
  resolveInstanceWidgetData,
  resolveViewerWidgetData,
  resolveWidgetData,
} from "./service";
import type { WidgetRegistry } from "./widget-registry";

const os = implementContract(embedContract);

export interface EmbedRouterDeps {
  registry: WidgetRegistry;
  /** The registered entity-link providers (buffered behind the extension point). */
  entityLinkProviders: () => EntityLinkProvider[];
  /** The stored per-surface admin toggles. */
  surfaceSettings: () => Promise<EmbedWidgetSurfaceSettings>;
  /** Trusted service RPC client, for the entity-link providers' non-viewer reads. */
  rpcClient: RpcClient;
  /** Loopback base URL for the user-scoped RPC client. */
  internalUrl: string;
}

/** The stored toggle for one surface. */
function toggleFor({
  settings,
  surface,
}: {
  settings: EmbedWidgetSurfaceSettings;
  surface: WidgetSurface;
}): EmbedWidgetSurfaceSettings["home"] {
  switch (surface) {
    case "entity-section": {
      return settings.entitySection;
    }
    case "entity-card": {
      return settings.entityCard;
    }
    case "home": {
      return settings.home;
    }
  }
}

/** The "Open in Checkstack" deep link for the first resolved subject. */
async function openUrlFor({
  subject,
  providers,
}: {
  subject: { type: string; id: string } | undefined;
  providers: readonly EntityLinkProvider[];
}): Promise<string> {
  const provider = providers[0];
  if (provider === undefined) return "/";
  const { url } = await provider.openUrl(subject === undefined ? {} : { subject });
  return url;
}

/** The first BCP 47 tag of `Accept-Language`, else English. */
function localeOf({ headers }: { headers: Headers | undefined }): string {
  const raw = headers?.get("accept-language")?.split(",")[0]?.split(";")[0]?.trim();
  return raw && raw.length > 0 ? raw : "en";
}

/** The widget principal for the caller, when authenticated. */
function principalOf({
  user,
}: {
  user:
    | { type: "user" | "application"; id: string }
    | { type: "service"; pluginId: string }
    | undefined;
}): EmbedWidgetPrincipal | undefined {
  if (user === undefined) return undefined;
  return user.type === "service"
    ? { type: "service", id: user.pluginId }
    : { type: user.type, id: user.id };
}

export function createEmbedRouter({
  registry,
  entityLinkProviders,
  surfaceSettings,
  rpcClient,
  internalUrl,
}: EmbedRouterDeps) {
  const listWidgetsHandler = os.listWidgets.handler(
    async ({ input }) => {
      const settings = await surfaceSettings();
      const toggle = toggleFor({ settings, surface: input.surface });
      return listWidgets({
        registry,
        surface: input.surface,
        ...(input.entityRef === undefined ? {} : { entityRef: input.entityRef }),
        environment: input.environment,
        surfaceEnabled: toggle.enabled,
        disabledWidgetIds: toggle.disabledWidgetIds,
      });
    },
  );

  const resolveWidgetDataHandler = os.resolveWidgetData.handler(
    async ({ input, context, signal }) => {
      const widget = registry.get(input.widgetId);
      if (widget === undefined) {
        throw new ORPCError("NOT_FOUND", {
          message: `No widget "${input.widgetId}".`,
        });
      }
      const userClient = createUserScopedRpcClient({
        internalUrl,
        forwardHeaders: forwardableAuthHeadersFrom(context.requestHeaders),
      });
      // Resolve the host entity to systems AS the caller. A host may have
      // several providers; the links and the readability split are merged.
      const providers = entityLinkProviders();
      const subjects: EntitySubject[] = [];
      let environmentId: string | undefined;
      const systemNames = new Map<string, string>();
      const instance = widget.scope === "instance";
      // A viewer-scoped widget belongs to no system: nothing to resolve.
      for (const provider of widget.viewerScoped ? [] : providers) {
        const resolution = await provider.resolve({
          entityRefs: [input.entityRef],
          surface: widget.surface,
          ...(instance
            ? {
                scope: "instance" as const,
                ...(input.filter === undefined ? {} : { filter: input.filter }),
              }
            : {}),
          environment: input.environment,
          userClient,
          rpcClient: rpcClient,
        });
        subjects.push(...resolution.subjects);
        environmentId ??= resolution.environmentId;
        for (const subject of resolution.subjects) {
          if (subject.readable && subject.name !== undefined) {
            systemNames.set(subject.id, subject.name);
          }
        }
      }
      const boundSystemIds = subjects
        .filter((subject) => subject.bound)
        .map((subject) => subject.id);
      const readableSystemIds = subjects
        .filter((subject) => subject.readable)
        .map((subject) => subject.id);
      const subjectOf = (id: string | undefined) =>
        subjects.find((subject) => subject.id === id);
      const locale = localeOf({ headers: context.requestHeaders });
      const principal = principalOf({ user: context.user });
      const runResolve = ({ systemIds }: { systemIds: readonly string[] }) =>
        widget.resolve({
          context: buildWidgetContext({
            systemIds,
            input: {
              rpcClient,
              userClient,
              environment: input.environment,
              environmentId,
              systemNames,
              instance,
              filter: input.filter,
              locale,
              signal,
              principal,
            },
          }),
        });
      if (widget.viewerScoped) {
        const viewerResult = await resolveViewerWidgetData({
          widget,
          principalType: principal?.type,
          runResolve,
          openUrl: () => openUrlFor({ subject: undefined, providers }),
        });
        if (!viewerResult.ok) {
          throw new ORPCError("FORBIDDEN", {
            message: `Widget "${input.widgetId}" is not available: sign in to see it (${viewerResult.reason}).`,
          });
        }
        return viewerResult.envelope;
      }
      if (instance) {
        const instanceResult = await resolveInstanceWidgetData({
          widget,
          readableSystemIds: [...new Set(readableSystemIds)],
          filteredSystemIds: [...new Set(boundSystemIds)],
          runResolve,
          openUrl: () => openUrlFor({ subject: undefined, providers }),
        });
        if (!instanceResult.ok) {
          throw new ORPCError("FORBIDDEN", {
            message: `Widget "${input.widgetId}" is not available: you may not read any system (${instanceResult.reason}).`,
          });
        }
        return instanceResult.envelope;
      }
      const result = await resolveWidgetData({
        widget,
        linkedSystemIds: [...new Set(boundSystemIds)],
        readableSystemIds: [...new Set(readableSystemIds)],
        runResolve,
        openUrl: ({ systemIds }) =>
          openUrlFor({ subject: subjectOf(systemIds[0]), providers }),
      });
      if (!result.ok) {
        // A viewer who may read none of the linked systems is denied, never
        // shown an empty widget (see the contract's accessNote).
        throw new ORPCError("FORBIDDEN", {
          message: `Widget "${input.widgetId}" is not available for this entity (${result.reason}).`,
        });
      }
      return result.envelope;
    },
  );

  const resolveEntityLinksHandler = os.resolveEntityLinks.handler(
    async ({ input, context }) => {
      // The contract scopes this as a `listFilter`; read the caller's scope so
      // the middleware resolves it before the provider runs (see `rlac.md`).
      // The returned SYSTEMS are actually scoped by the provider's USER-scoped
      // client (it reads the catalog AS the caller). This read only satisfies
      // the middleware; a future provider that forgot the user client would not
      // be caught here, so every provider MUST scope to the caller itself.
      readScopeOf({ context });
      const userClient = createUserScopedRpcClient({
        internalUrl,
        forwardHeaders: forwardableAuthHeadersFrom(context.requestHeaders),
      });
      const links = [];
      for (const provider of entityLinkProviders()) {
        const resolution = await provider.resolve({
          entityRefs: input.entityRefs,
          environment: input.environment,
          userClient,
          rpcClient: rpcClient,
        });
        links.push(...resolution.links);
      }
      return dedupeEntityLinks({ links }).slice(0, 100);
    },
  );

  const listWidgetTypesHandler = os.listWidgetTypes.handler(
    async () =>
      registry.list().map((widget) => ({
        id: widget.qualifiedId,
        surface: widget.surface,
        title: resolveText(widget.label),
        ownerPluginId: widget.ownerPluginId,
      })),
  );

  return {
    listWidgets: listWidgetsHandler,
    resolveWidgetData: resolveWidgetDataHandler,
    resolveEntityLinks: resolveEntityLinksHandler,
    listWidgetTypes: listWidgetTypesHandler,
  };
}
