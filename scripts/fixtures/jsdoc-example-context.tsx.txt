/**
 * What surrounds the code of a JSDoc example, typed.
 *
 * An example shows one call, not the plugin around it. A name an example does
 * not declare is taken from here first (see `scripts/jsdoc-examples.logic.ts`).
 * Add a name only when it stands for something every plugin has at hand: an
 * argument the platform passes in, the plugin's own metadata, a component the
 * plugin writes itself. A value that carries the point of the example belongs in
 * the example.
 */
import type { ReactElement } from "react";
import { pgTable, text } from "drizzle-orm/pg-core";
import { z } from "zod";
import type {
  BackendPlugin,
  EventBus,
  RateLimiterService,
  RpcClient,
  RpcContext,
  SafeDatabase,
  VerificationService,
} from "@checkstack/backend-api";
import type { System } from "@checkstack/catalog-common";
import {
  createClientDefinition,
  createRoutes,
  IaNodes,
  defineResource,
  proc,
  type Logger,
  type PluginMetadata,
} from "@checkstack/common";
import type { AccessApi, ExtensionScope, FrontendPlugin } from "@checkstack/frontend-api";
import type { SignalService } from "@checkstack/signal-common";
import type { ToastApi } from "@checkstack/ui";

/** The plugin's own `*-common` package. */
export declare const pluginMetadata: PluginMetadata;

/** The argument of `register` and what `init` and a handler receive. */
export declare const env: Parameters<BackendPlugin["register"]>[0];
export declare const context: RpcContext;
export declare const db: SafeDatabase<Record<string, unknown>>;
export declare const logger: Logger;
export declare const eventBus: EventBus;
export declare const rpcClient: RpcClient;
export declare const signalService: SignalService;
export declare const rateLimiter: RateLimiterService;
export declare const verification: VerificationService;
export declare const user: { id: string; name: string; email: string };
export declare const input: { id: string; code: string; config: unknown };

/** `const ext = extensionScope({ plugin: pluginMetadata })` and what a page has. */
export declare const ext: ExtensionScope;
export declare const accessApi: AccessApi;
export declare const toast: ToastApi;
export declare const navigate: (path: string) => void;

/** Values that are only passed on. */
export declare const id: string;
export declare const userId: string;
export declare const systemId: string;
export declare const system: System;
export declare const systems: System[];
export declare const error: unknown;
export declare const limit: number;
export declare const offset: number;

/**
 * The plugin most examples are about: it keeps a list of weather stations.
 * These are what its `*-common` and `*-backend` packages declare.
 */
export const stationAccess = defineResource({
  plugin: pluginMetadata,
  id: "station",
  label: "Station",
  labelPlural: "Stations",
  levels: {
    read: { description: "View stations" },
    manage: { description: "Create, change and delete stations" },
  },
});
export const StationSchema = z.object({ id: z.string(), name: z.string() });
export type Station = z.infer<typeof StationSchema>;
export const stationContract = {
  getStation: proc({
    userType: "user",
    access: [stationAccess.rules.read],
    instanceAccess: { by: "id", idParam: "id" },
    ai: { label: "Get station", effect: "read", description: "Get one station by id." },
  })
    .input(z.object({ id: z.string() }))
    .output(StationSchema),
  listStations: proc({
    userType: "user",
    access: [stationAccess.rules.read],
    instanceAccess: { by: "global" },
    ai: { label: "List stations", effect: "read", description: "List the stations." },
  })
    .input(z.object({ limit: z.number().optional(), offset: z.number().optional() }))
    .output(z.object({ items: z.array(StationSchema), total: z.number() })),
  updateStation: proc({
    userType: "user",
    access: [stationAccess.rules.manage],
    instanceAccess: { by: "id", idParam: "id" },
    ai: { label: "Update station", effect: "mutate", description: "Rename a station." },
  })
    .input(StationSchema)
    .output(StationSchema),
};
export const StationApi = createClientDefinition({
  plugin: pluginMetadata,
  contract: stationContract,
});
export const stationRoutes = createRoutes({ plugin: pluginMetadata, routes: {
    home: { path: "/", ia: { parent: IaNodes.explore, label: "Stations", icon: "CloudSun" } },
  } });
export const stations = pgTable("stations", { id: text("id").primaryKey(), name: text("name") });
export const readings = pgTable("readings", {
  id: text("id").primaryKey(),
  stationId: text("station_id").notNull(),
});
export declare const loadStation: (id: string) => Promise<Station>;
export declare const stationPlugin: BackendPlugin;
export declare const stationFrontendPlugin: FrontendPlugin;

/** A component the plugin writes itself; it takes whatever it is given. */
declare const OwnComponent: <TProps>(props: TProps) => ReactElement;
export {
  OwnComponent as AnomalyFieldMuteList,
  OwnComponent as EditButton,
  OwnComponent as EventFeedScopeEditor,
  OwnComponent as GroupOnCall,
  OwnComponent as HealthCheckList,
  OwnComponent as HttpAggregatedChart,
  OwnComponent as LatencyRenderer,
  OwnComponent as LookupEditor,
  OwnComponent as MyAction,
  OwnComponent as MyBulkAction,
  OwnComponent as MyBulkDataProvider,
  OwnComponent as MyBulkHealthReporter,
  OwnComponent as MyCorrelatedRecords,
  OwnComponent as MyMeta,
  OwnComponent as MyRunAction,
  OwnComponent as MyStatusBadge,
  OwnComponent as PasskeySignIn,
  OwnComponent as ScopeTreeField,
  OwnComponent as TeamChannelsSection,
  OwnComponent as TlsChainView,
};
