import type {
  ExtensionPoint,
  ExtensionPointFactory,
} from "@checkstack/backend-api";
import type { PluginMetadata } from "@checkstack/common";
import { rootLogger } from "../logger";

type AnyMethods = Record<string | symbol, (...args: unknown[]) => unknown>;

/** One contributing plugin's view of one extension point. */
interface Binding {
  readonly plugin: PluginMetadata;
  readonly handle: unknown;
  /** Calls made before the owner registered the extension point. */
  readonly buffer: Array<{ method: string | symbol; args: unknown[] }>;
  /** The owner's handle for this plugin; set once the owner registered. */
  implementation?: AnyMethods;
}

interface Point {
  /** Builds the handle for one contributing plugin; set by the owner. */
  create?: ExtensionPointFactory<unknown>;
  /** pluginId -> that plugin's binding. */
  readonly bindings: Map<string, Binding>;
}

/**
 * Hosts the extension points of every plugin.
 *
 * An extension point has ONE owner (the plugin that calls
 * `registerExtensionPoint`) and any number of contributors. Each contributor
 * gets its OWN handle, built by the owner's factory from the contributor's
 * metadata, so ids derived from the plugin never travel through arguments.
 *
 * Contributions made before the owner has registered (the owner may register
 * from its own `init`, which can run after a contributor's) are buffered per
 * contributor and replayed, in call order, the moment the owner registers.
 * After that every call goes straight through, return value included.
 */
export function createExtensionPointManager() {
  const points = new Map<string, Point>();

  function pointFor(id: string): Point {
    let point = points.get(id);
    if (!point) {
      point = { bindings: new Map() };
      points.set(id, point);
    }
    return point;
  }

  function attach({
    point,
    binding,
  }: {
    point: Point;
    binding: Binding;
  }): void {
    if (!point.create) return;
    binding.implementation = point.create({
      plugin: binding.plugin,
    }) as AnyMethods;
    for (const call of binding.buffer) {
      binding.implementation[call.method](...call.args);
    }
    binding.buffer.length = 0;
  }

  /**
   * The handle of `ref` for `plugin`. The same plugin always receives the same
   * handle for the same extension point.
   */
  function getExtensionPoint<T>({
    ref,
    plugin,
  }: {
    ref: ExtensionPoint<T>;
    plugin: PluginMetadata;
  }): T {
    const point = pointFor(ref.id);
    const existing = point.bindings.get(plugin.pluginId);
    if (existing) return existing.handle as T;

    const buffer: Binding["buffer"] = [];
    // The binding must exist before the proxy so the trap can close over it.
    const binding: Binding = {
      plugin,
      buffer,
      handle: new Proxy(
        {},
        {
          get: (_target, prop) => {
            return (...args: unknown[]) => {
              if (binding.implementation) {
                return binding.implementation[prop](...args);
              }
              buffer.push({ method: prop, args });
              return;
            };
          },
        },
      ),
    };
    point.bindings.set(plugin.pluginId, binding);
    attach({ point, binding });
    return binding.handle as T;
  }

  /**
   * Offer an extension point. Binds every handle contributors already took and
   * replays their buffered calls.
   */
  function registerExtensionPoint<T>({
    ref,
    create,
  }: {
    ref: ExtensionPoint<T>;
    create: ExtensionPointFactory<T>;
  }): void {
    const point = pointFor(ref.id);
    point.create = create as ExtensionPointFactory<unknown>;
    for (const binding of point.bindings.values()) {
      attach({ point, binding });
    }
    rootLogger.debug(`   -> Registered extension point '${ref.id}'`);
  }

  return {
    getExtensionPoint,
    registerExtensionPoint,
  };
}

export type ExtensionPointManager = ReturnType<
  typeof createExtensionPointManager
>;
