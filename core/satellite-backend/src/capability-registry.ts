import { createOwnedRegistry } from "@checkstack/backend-api";
import type { Logger, PluginMetadata } from "@checkstack/common";
import {
  type AdvertisedCapability,
  type SatelliteCapabilityHandler,
  type SatelliteCapabilityRegistry,
} from "@checkstack/satellite-backend-api";

/**
 * The read side the WS handler uses to route inbound envelopes and build
 * configs. Kept separate from {@link SatelliteCapabilityRegistry} so the
 * extension point exposes only the contribution surface to domain plugins.
 */
export interface SatelliteCapabilityRouter {
  getHandler(kind: string): SatelliteCapabilityHandler | undefined;
  listHandlers(): SatelliteCapabilityHandler[];
  /** Every described agent capability, ordered by `order` then id. */
  listAdvertisedCapabilities(): AdvertisedCapability[];
}

/**
 * Concrete registry: buffers handler registrations (load-order independent) and
 * relays `notifyCapabilityConfigChanged` to a broadcast emitter bound in
 * `afterPluginsReady` (before which no satellite can be connected anyway).
 */
export class SatelliteCapabilityRegistryImpl
  implements SatelliteCapabilityRouter
{
  // The `kind` is spoken on the satellite wire and qualified by its owning
  // plugin: `verify` mode rejects a kind outside the registering plugin's
  // namespace. A duplicate kind throws, naming both plugins; a plugin's
  // handlers leave on uninstall.
  private readonly handlers = createOwnedRegistry<SatelliteCapabilityHandler>({
    name: "satellite.capability",
    idMode: "verify",
    idOf: (handler) => handler.kind,
    validate: ({ definition, owner }) => {
      if (
        !Number.isInteger(definition.payloadVersion) ||
        definition.payloadVersion < 1
      ) {
        throw new Error(
          `satellite.capability "${definition.kind}" (plugin ${owner.pluginId}) must declare payloadVersion as an integer >= 1.`,
        );
      }
    },
  });
  private emitConfigChanged?: (input: {
    kind: string;
    satelliteId?: string;
  }) => void;

  constructor(private readonly logger?: Logger) {}

  /** The extension-point handle bound to the contributing plugin. */
  forOwner({
    plugin,
  }: {
    plugin: PluginMetadata;
  }): SatelliteCapabilityRegistry {
    return {
      register: (handler) => this.register({ handler, plugin }),
      notifyCapabilityConfigChanged: (input) =>
        this.notifyCapabilityConfigChanged(input),
    };
  }

  register({
    handler,
    plugin,
  }: {
    handler: SatelliteCapabilityHandler;
    plugin: PluginMetadata;
  }): void {
    this.handlers.register({
      owner: { pluginId: plugin.pluginId },
      definition: handler,
    });
    this.logger?.debug(
      `Registered satellite capability "${handler.kind}" (plugin ${plugin.pluginId})`,
    );
  }

  notifyCapabilityConfigChanged(input: {
    kind: string;
    satelliteId?: string;
  }): void {
    this.emitConfigChanged?.(input);
  }

  /**
   * Bind the broadcast emitter that fans `notifyCapabilityConfigChanged` across
   * pods. Called once from `afterPluginsReady`.
   */
  bindConfigChangeEmitter(
    emit: (input: { kind: string; satelliteId?: string }) => void,
  ): void {
    this.emitConfigChanged = emit;
  }

  /** By its kind, or by the kind agents released before 1.0 use for it. */
  getHandler(kind: string): SatelliteCapabilityHandler | undefined {
    return (
      this.handlers.get(kind) ??
      this.handlers.list().find((handler) => handler.preVersioningKind === kind)
    );
  }

  listHandlers(): SatelliteCapabilityHandler[] {
    return this.handlers.list();
  }

  listAdvertisedCapabilities(): AdvertisedCapability[] {
    const byId = new Map<string, AdvertisedCapability>();
    for (const handler of this.handlers.list()) {
      for (const capability of handler.advertises ?? []) {
        if (!byId.has(capability.id)) byId.set(capability.id, capability);
      }
    }
    return [...byId.values()].toSorted(
      (a, b) =>
        (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id),
    );
  }
}

/** The outcome of checking one inbound capability payload against its handler. */
export type CapabilityPayloadCheck =
  | { ok: true; version: number }
  | { ok: false; reason: string };

/**
 * Check an inbound capability payload before the handler sees it: a payload
 * stamped with a version NEWER than the handler understands is refused (the
 * agent is ahead of this core and must not be misread), and a payload that does
 * not match the handler's declared schema is refused. An unstamped payload is
 * version 1. Pure, so the WS handler and tests share it.
 */
export function checkCapabilityPayload({
  handler,
  version,
  payload,
}: {
  handler: Pick<SatelliteCapabilityHandler, "kind" | "payloadVersion" | "payloadSchema">;
  version: number | undefined;
  payload: unknown;
}): CapabilityPayloadCheck {
  const effective = version ?? 1;
  if (effective > handler.payloadVersion) {
    return {
      ok: false,
      reason: `"${handler.kind}" payload version ${effective} is newer than the version ${handler.payloadVersion} this core understands (upgrade the core or downgrade the agent)`,
    };
  }
  if (handler.payloadSchema) {
    const parsed = handler.payloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        ok: false,
        reason: `"${handler.kind}" payload (version ${effective}) does not match its schema: ${parsed.error.issues[0]?.message ?? "invalid"}`,
      };
    }
  }
  return { ok: true, version: effective };
}
