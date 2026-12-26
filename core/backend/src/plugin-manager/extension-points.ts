import { normalizeContribution } from "@checkstack/backend-api/host";
import { pluginErrorCodeOf } from "@checkstack/common";
import { pluginError } from "@checkstack/common/host";
import type { ExtensionPoint, ExtensionPointFactory } from "@checkstack/backend-api";
import type {
  ExtensionPointContribution,
  ExtensionPointListing,
} from "@checkstack/backend-api/host";
import { extractErrorMessage } from "@checkstack/common";
import type { PluginMetadata } from "@checkstack/common";
import { rootLogger } from "../logger";

type AnyMethods = Record<string, (...args: unknown[]) => unknown>;

/** A call on a handle, kept so it can be made again when the owner returns. */
interface Call {
  readonly method: string;
  readonly args: unknown[];
  /** Hands the owner's return value to what the contributor received. */
  readonly settle?: (result: unknown) => void;
}

/** One contributing plugin's view of one extension point. */
interface Binding {
  readonly plugin: PluginMetadata;
  readonly handle: unknown;
  /**
   * The calls to make on the next owner, in order: all of them while no owner
   * is loaded or when the owner can be uninstalled. Empty for a point of a
   * built-in plugin, which never leaves.
   */
  readonly calls: Call[];
  /** How many of `calls` the current owner has received. */
  delivered: number;
  /** The owner's handle for this plugin; set while an owner is loaded. */
  implementation?: AnyMethods;
  /** Everything this plugin contributed, in call order (for listing). */
  readonly contributions: ExtensionPointContribution[];
}

/** The most contributions one plugin's listing keeps per point. */
const MAX_LISTED_CONTRIBUTIONS = 5000;

interface Point {
  /** Builds the handle for one contributing plugin; set by the owner. */
  create?: ExtensionPointFactory<unknown>;
  /** pluginId -> that plugin's binding. */
  readonly bindings: Map<string, Binding>;
  /** The plugin that offers the point (set when it registers it). */
  owner?: string;
  /** The owner can be uninstalled, so contributions are kept for its return. */
  ownerRemovable: boolean;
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
    pluginError({ code: pluginErrorCodeOf(error) ?? "CSP207", message: `Plugin '${plugin.pluginId}' failed contributing to extension point '${point}' ` +
        `(${String(method)}): ${extractErrorMessage(error)}`, cause: error });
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

/** The method names of a handle: its own and its class's. */
function methodNames(implementation: AnyMethods): string[] {
  const names = new Set<string>();
  let current: object | null = implementation;
  while (current && current !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(current)) {
      if (
        name !== "constructor" &&
        typeof implementation[name] === "function"
      ) {
        names.add(name);
      }
    }
    current = Object.getPrototypeOf(current) as object | null;
  }
  return [...names].toSorted();
}

/** Make one call on the owner's handle; an unknown method names the known ones. */
function invoke({
  implementation,
  pointId,
  plugin,
  method,
  args,
}: {
  implementation: AnyMethods;
  pointId: string;
  plugin: PluginMetadata;
  method: string;
  args: unknown[];
}): unknown {
  if (typeof implementation[method] !== "function") {
    throw pluginError({
      code: "CSP206",
      message: `Plugin '${plugin.pluginId}' called '${method}' on the extension point '${pointId}', which has no such method. Available: ${methodNames(implementation).join(", ")}.`,
    });
  }
  return attributed({
    plugin,
    point: pointId,
    method,
    run: () => implementation[method](...args),
  });
}

/**
 * What a contributor gets from a method while no plugin offers the point: a
 * stand-in for the owner's return value. It forwards to the real value once an
 * owner is installed. Used before that, it throws a message naming the missing
 * plugin, instead of the `undefined is not an object` the caller would hit.
 */
function deferredResult({
  pointId,
  plugin,
  method,
}: {
  pointId: string;
  plugin: PluginMetadata;
  method: string;
}): { value: unknown; settle: (result: unknown) => void } {
  let settled: { result: unknown } | undefined;
  const missing = () =>
    pluginError({
      code: "CSP209",
      message: `Plugin '${plugin.pluginId}' used the result of '${pointId}'.${method}(), but no installed plugin offers '${pointId}'. Install the plugin that owns it, or check that it is there before you use the result.`,
    });
  const value = new Proxy(function () {}, {
    get: (_target, property) => {
      // Awaiting or printing the stand-in must neither hang nor throw.
      if (typeof property === "symbol" || property === "then") return;
      if (!settled) throw missing();
      const target = settled.result as Record<string, unknown> | undefined;
      const member = target?.[property];
      return typeof member === "function" ? member.bind(target) : member;
    },
    apply: (_target, _this, args: unknown[]) => {
      if (typeof settled?.result !== "function") throw missing();
      return (settled.result as (...a: unknown[]) => unknown)(...args);
    },
  });
  return {
    value,
    settle: (result) => {
      settled = { result };
    },
  };
}

/** A point plugins contributed to that no loaded plugin offers. */
export interface UnofferedExtensionPoint {
  id: string;
  contributors: string[];
}

/**
 * Hosts the extension points of every plugin.
 *
 * An extension point has ONE owner (the plugin that calls
 * `registerExtensionPoint`) and any number of contributors. Each contributor
 * gets its OWN handle, built by the owner's factory from the contributor's
 * metadata, so ids derived from the plugin never travel through arguments.
 *
 * Plugins offer their points in `register`, so every owner is up before the
 * first `init` contributes and a call goes straight through, return value
 * included. A contribution to a point NOBODY offers (its plugin is not
 * installed) is kept: the host warns about it (see `listUnoffered`) and
 * delivers it, in call order, when a plugin that offers the point is installed.
 */
export function createExtensionPointManager() {
  const points = new Map<string, Point>();

  function pointFor(id: string): Point {
    let point = points.get(id);
    if (!point) {
      point = {
        bindings: new Map(),
        ownerRemovable: false,
        singleContributor: false,
      };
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
    while (binding.delivered < binding.calls.length) {
      const call = binding.calls[binding.delivered]!;
      const result = invoke({
        implementation,
        pointId,
        plugin: binding.plugin,
        method: call.method,
        args: call.args,
      });
      binding.delivered += 1;
      call.settle?.(result);
    }
    if (!point.ownerRemovable) {
      binding.calls.length = 0;
      binding.delivered = 0;
    }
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
      throw pluginError({ code: "CSP203", message: `Extension point '${ref.id}' accepts a single contributor: plugin '${first}' ` +
          `already contributes to it, so plugin '${plugin.pluginId}' cannot.` });
    }

    const note = ({ method, args }: { method: string; args: unknown[] }) => {
      // A handle that is called at run time (an acknowledgement) must not grow
      // the listing without end.
      if (binding.contributions.length >= MAX_LISTED_CONTRIBUTIONS) return;
      binding.contributions.push({ method, id: contributedId(args) });
    };
    // The binding must exist before the proxy so the trap can close over it.
    const binding: Binding = {
      plugin,
      calls: [],
      delivered: 0,
      contributions: [],
      handle: new Proxy(
        {},
        {
          get: (_target, prop) => {
            // A handle is no promise: `await env.getExtensionPoint(x)` must
            // resolve to it instead of waiting for a `then` that never answers.
            if (typeof prop === "symbol" || prop === "then") return;
            return (...passed: unknown[]) => {
              const { implementation } = binding;
              const [definition, ...rest] = passed;
              const args =
                passed.length === 0
                  ? passed
                  : [
                      attributed({
                        plugin,
                        point: ref.id,
                        method: prop,
                        run: () =>
                          normalizeContribution({
                            point: ref,
                            method: prop,
                            definition,
                            plugin,
                            firstParty: plugin.firstParty === true,
                          }),
                      }),
                      ...rest,
                    ];
              if (!implementation) {
                const deferred = deferredResult({
                  pointId: ref.id,
                  plugin,
                  method: prop,
                });
                note({ method: prop, args });
                binding.calls.push({
                  method: prop,
                  args,
                  settle: deferred.settle,
                });
                return deferred.value;
              }
              const result = invoke({
                implementation,
                pointId: ref.id,
                plugin,
                method: prop,
                args,
              });
              note({ method: prop, args });
              if (point.ownerRemovable) {
                binding.calls.push({ method: prop, args });
                binding.delivered = binding.calls.length;
              }
              return result;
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
    ownerRemovable = false,
  }: {
    ref: ExtensionPoint<T>;
    create: ExtensionPointFactory<T>;
    /** The plugin offering the point (`"core"` for the host itself). */
    owner?: string;
    /** The owner was installed at runtime and may be uninstalled again. */
    ownerRemovable?: boolean;
  }): void {
    const point = pointFor(ref.id);
    point.description ??= ref.description;
    point.since ??= ref.since;
    if (point.create && point.owner && owner && point.owner !== owner) {
      throw pluginError({ code: "CSP204", message: `Extension point '${ref.id}' is already offered by plugin '${point.owner}'; ` +
          `plugin '${owner}' cannot offer it too.` });
    }
    point.create = create as ExtensionPointFactory<unknown>;
    point.owner = owner ?? point.owner;
    point.ownerRemovable = ownerRemovable;
    if (ref.singleContributor) point.singleContributor = true;
    for (const binding of point.bindings.values()) {
      attach({ point, pointId: ref.id, binding });
    }
    rootLogger.debug(`   -> Registered extension point '${ref.id}'`);
  }

  /**
   * Forget a plugin that leaves this process: the contribution handles it took
   * (calls it already made stay with the owner, which cleans its own registries
   * by owner) and the extension points it OFFERED. What the remaining plugins
   * contributed to those is delivered again to the next plugin offering them.
   */
  function removePlugin({ pluginId }: { pluginId: string }): void {
    for (const point of points.values()) {
      point.bindings.delete(pluginId);
      if (point.owner === pluginId) {
        point.create = undefined;
        point.owner = undefined;
        for (const binding of point.bindings.values()) {
          binding.implementation = undefined;
          binding.delivered = 0;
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

  /** Points with contributions waiting for a plugin that offers them. */
  function listUnoffered(): UnofferedExtensionPoint[] {
    return [...points.entries()]
      .filter(([, point]) => !point.create)
      .map(([id, point]) => ({
        id,
        contributors: [...point.bindings.values()]
          .filter((binding) => binding.calls.length > 0)
          .map((binding) => binding.plugin.pluginId)
          .toSorted(),
      }))
      .filter(({ contributors }) => contributors.length > 0)
      .toSorted((a, b) => a.id.localeCompare(b.id));
  }

  return {
    getExtensionPoint,
    registerExtensionPoint,
    removePlugin,
    list,
    listUnoffered,
  };
}

export type ExtensionPointManager = ReturnType<
  typeof createExtensionPointManager
>;
