import type {
  ExtensionPoint,
  ExtensionPointContribution,
  ExtensionPointFactory,
  ExtensionPointListing,
} from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";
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
  /** Everything this plugin contributed, in call order (for listing). */
  readonly contributions: ExtensionPointContribution[];
}

interface Point {
  /** Builds the handle for one contributing plugin; set by the owner. */
  create?: ExtensionPointFactory<unknown>;
  /** pluginId -> that plugin's binding. */
  readonly bindings: Map<string, Binding>;
  /** The plugin that offers the point (set when it registers it). */
  owner?: string;
  /** Only one plugin may contribute. */
  singleContributor: boolean;
  /** What the point is for, as its owner declared it. */
  description?: string;
  /** The platform release that introduced it. */
  since?: string;
}

/** The `id` of a contributed definition, for the listing. */
function contributedId(args: unknown[]): string | undefined {
  const first = args[0];
  if (typeof first === "string") return first;
  if (typeof first !== "object" || first === null) return undefined;
  const record = first as Record<string, unknown>;
  const id = record.qualifiedId ?? record.id;
  return typeof id === "string" ? id : undefined;
}

/**
 * Run one contribution so a failure names the CONTRIBUTING plugin and the
 * extension point (an invalid definition is that plugin's bug, not the
 * owner's), for synchronous throws and rejected promises alike.
 */
function attributed({
  plugin,
  point,
  method,
  run,
}: {
  plugin: PluginMetadata;
  point: string;
  method: string | symbol;
  run: () => unknown;
}): unknown {
  const wrap = (error: unknown): Error =>
    new Error(
      `Plugin '${plugin.pluginId}' failed contributing to extension point '${point}' ` +
        `(${String(method)}): ${extractErrorMessage(error)}`,
      { cause: error },
    );
  try {
    const result = run();
    if (result instanceof Promise) {
      return result.catch((error: unknown) => {
        throw wrap(error);
      });
    }
    return result;
  } catch (error) {
    throw wrap(error);
  }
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
      point = { bindings: new Map(), singleContributor: false };
      points.set(id, point);
    }
    return point;
  }

  function attach({
    point,
    pointId,
    binding,
  }: {
    point: Point;
    pointId: string;
    binding: Binding;
  }): void {
    if (!point.create) return;
    const implementation = attributed({
      plugin: binding.plugin,
      point: pointId,
      method: "create",
      run: () => point.create?.({ plugin: binding.plugin }),
    }) as AnyMethods;
    binding.implementation = implementation;
    for (const call of binding.buffer) {
      attributed({
        plugin: binding.plugin,
        point: pointId,
        method: call.method,
        run: () => implementation[call.method](...call.args),
      });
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
    if (ref.singleContributor) point.singleContributor = true;
    point.description ??= ref.description;
    point.since ??= ref.since;
    const existing = point.bindings.get(plugin.pluginId);
    if (existing) return existing.handle as T;
    if (point.singleContributor && point.bindings.size > 0) {
      const first = [...point.bindings.keys()][0];
      throw new Error(
        `Extension point '${ref.id}' accepts a single contributor: plugin '${first}' ` +
          `already contributes to it, so plugin '${plugin.pluginId}' cannot.`,
      );
    }

    const buffer: Binding["buffer"] = [];
    // The binding must exist before the proxy so the trap can close over it.
    const binding: Binding = {
      plugin,
      buffer,
      contributions: [],
      handle: new Proxy(
        {},
        {
          get: (_target, prop) => {
            return (...args: unknown[]) => {
              binding.contributions.push({
                method: String(prop),
                id: contributedId(args),
              });
              const implementation = binding.implementation;
              if (implementation) {
                return attributed({
                  plugin,
                  point: ref.id,
                  method: prop,
                  run: () => implementation[prop](...args),
                });
              }
              buffer.push({ method: prop, args });
              return;
            };
          },
        },
      ),
    };
    point.bindings.set(plugin.pluginId, binding);
    attach({ point, pointId: ref.id, binding });
    return binding.handle as T;
  }

  /**
   * Offer an extension point. Binds every handle contributors already took and
   * replays their buffered calls.
   */
  function registerExtensionPoint<T>({
    ref,
    create,
    owner,
  }: {
    ref: ExtensionPoint<T>;
    create: ExtensionPointFactory<T>;
    /** The plugin offering the point (`"core"` for the host itself). */
    owner?: string;
  }): void {
    const point = pointFor(ref.id);
    point.description ??= ref.description;
    point.since ??= ref.since;
    if (point.create && point.owner && owner && point.owner !== owner) {
      throw new Error(
        `Extension point '${ref.id}' is already offered by plugin '${point.owner}'; ` +
          `plugin '${owner}' cannot offer it too.`,
      );
    }
    point.create = create as ExtensionPointFactory<unknown>;
    point.owner = owner ?? point.owner;
    if (ref.singleContributor) point.singleContributor = true;
    for (const binding of point.bindings.values()) {
      attach({ point, pointId: ref.id, binding });
    }
    rootLogger.debug(`   -> Registered extension point '${ref.id}'`);
  }

  /**
   * Forget a plugin that is being uninstalled: the contribution handles it took
   * (calls it already made stay with the owner, which cleans its own registries
   * by owner) and the extension points it OFFERED, so the point can be offered
   * again by a reinstall and its remaining contributors fall back to buffering.
   */
  function removePlugin({ pluginId }: { pluginId: string }): void {
    for (const point of points.values()) {
      point.bindings.delete(pluginId);
      if (point.owner === pluginId) {
        point.create = undefined;
        point.owner = undefined;
        for (const binding of point.bindings.values()) {
          binding.implementation = undefined;
        }
      }
    }
  }

  /** Every extension point and what each plugin contributed to it. */
  function list(): ExtensionPointListing[] {
    return [...points.entries()]
      .map(([id, point]) => ({
        id,
        owner: point.owner,
        description: point.description,
        since: point.since,
        singleContributor: point.singleContributor,
        contributors: [...point.bindings.values()]
          .filter((binding) => binding.contributions.length > 0)
          .map((binding) => ({
            pluginId: binding.plugin.pluginId,
            contributions: [...binding.contributions],
          })),
      }))
      .toSorted((a, b) => a.id.localeCompare(b.id));
  }

  return {
    getExtensionPoint,
    registerExtensionPoint,
    removePlugin,
    list,
  };
}

export type ExtensionPointManager = ReturnType<
  typeof createExtensionPointManager
>;
