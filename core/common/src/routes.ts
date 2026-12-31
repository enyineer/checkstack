import { declaringPluginId } from "./plugin-arguments";
import { pluginError } from "./plugin-errors";
import {
  mountViolation,
  type IaPlacement,
  type IaPlacementSpec,
  type MountOf,
} from "./ia";

/**
 * Route definition with path and extracted parameters.
 */
export interface RouteDefinition<TParams extends string = string> {
  /** Unique route identifier (pluginId.routeName) */
  id: string;
  /** Plugin identifier */
  pluginId: string;
  /** Path relative to the mount, with optional :param placeholders */
  path: string;
  /** Parameter names extracted from path */
  params: TParams[];
  /**
   * Absolute canonical path (mount + path, no trailing slash). This is what the
   * router registers and what `resolveRoute` returns, so remounting a plugin's
   * routes moves every link that resolves them.
   */
  fullPath: string;
  /**
   * Where the route sits in the app IA (see `./ia.ts`). Always set for routes
   * declared with `createRoutes` (the spec requires it); a route synthesized
   * from a settings section that another plugin contributes is placed by the
   * registry, once the page it is contributed to is known.
   */
  ia?: IaPlacement;
  /**
   * Absolute OLD paths (using the same param names) that permanently redirect
   * here. Never remove an entry: stored notification links and bookmarks keep
   * old URLs alive indefinitely.
   */
  legacy?: readonly string[];
}

/**
 * A route declared as an object: its path, its place in the IA (required) and
 * the old paths that redirect to it. `TKey` is the set of route keys of the
 * same `createRoutes` call, so a `parentRoute` that names a sibling is
 * checked by the compiler.
 */
export interface RouteSpec<TKey extends string = string> {
  path: string;
  ia: IaPlacementSpec<TKey>;
  legacy?: readonly string[];
}

/**
 * Plugin routes configuration object.
 */
export interface PluginRoutes<
  T extends Record<string, RouteDefinition<string>> = Record<
    string,
    RouteDefinition<string>
  >,
> {
  pluginId: string;
  routes: T;
}

/**
 * Extract parameter names from a path string.
 * E.g., "/detail/:id" -> ["id"]
 */
export type ExtractParams<T extends string> =
  T extends `${string}:${infer Param}/${infer Rest}`
    ? Param | ExtractParams<Rest>
    : T extends `${string}:${infer Param}`
      ? Param
      : never;

/** The path literal of a route spec. */
type PathOf<T> = T extends { path: infer P extends string } ? P : string;

/** Extract `:param` names from a path at runtime. */
export function extractRouteParams(path: string): string[] {
  const params: string[] = [];
  for (const match of path.matchAll(/:([^/]+)/g)) {
    params.push(match[1]);
  }
  return params;
}

/**
 * Join a mount and a relative path into an absolute path without a trailing
 * slash (except for the root): `("/systems", "/")` -> `"/systems"`,
 * `("/systems", "map")` -> `"/systems/map"`.
 */
export function joinRoutePath({
  mount,
  path,
}: {
  mount: string;
  path: string;
}): string {
  const relative = path === "" || path === "/" ? "" : path;
  const withSlash =
    relative === "" || relative.startsWith("/") ? relative : `/${relative}`;
  const joined = `${mount === "/" ? "" : mount}${withSlash}`;
  if (joined === "") return "/";
  return joined.length > 1 && joined.endsWith("/")
    ? joined.slice(0, -1)
    : joined;
}

/** Resolve the `parentRoute` of a spec to a route id (a local key gets the plugin prefix). */
function resolveIaSpec({
  pluginId,
  routeId,
  localKeys,
  ia,
}: {
  pluginId: string;
  routeId: string;
  localKeys: ReadonlySet<string>;
  ia: IaPlacementSpec;
}): IaPlacement {
  if (!("parentRoute" in ia)) return ia;
  const { parentRoute, ...rest } = ia;
  if (typeof parentRoute !== "string") return { ...rest, parentRoute: parentRoute.id };
  if (!localKeys.has(parentRoute)) {
    throw pluginError({ code: "CSP312", message: `createRoutes("${pluginId}"): route "${routeId}" names the parent route "${parentRoute}", which is not a route of this call. Pass the route itself to point at another plugin or call.` });
  }
  return { ...rest, parentRoute: `${pluginId}.${parentRoute}` };
}

/**
 * Build one {@link RouteDefinition}: the shared core of {@link createRoutes}
 * and of the routes synthesized from settings descriptors. Validates the
 * legacy paths against the canonical one.
 */
export function buildRouteDefinition({
  pluginId,
  key,
  mount,
  spec,
  localKeys,
}: {
  pluginId: string;
  key: string;
  mount: string;
  spec: Pick<RouteSpec, "path" | "legacy"> & { ia?: IaPlacementSpec };
  localKeys?: ReadonlySet<string>;
}): RouteDefinition {
  const params = extractRouteParams(spec.path);
  const id = `${pluginId}.${key}`;

  for (const legacyPath of spec.legacy ?? []) {
    if (!legacyPath.startsWith("/")) {
      throw pluginError({ code: "CSP312", message: `createRoutes: legacy path "${legacyPath}" of route "${id}" must be absolute` });
    }
    const legacyParams = new Set(extractRouteParams(legacyPath));
    const missing = params.filter((p) => !legacyParams.has(p));
    if (missing.length > 0) {
      throw pluginError({ code: "CSP312", message: `createRoutes: legacy path "${legacyPath}" of route "${id}" lacks the param(s) ${missing.map((p) => `:${p}`).join(", ")} the canonical path needs` });
    }
  }

  const ia =
    spec.ia === undefined
      ? undefined
      : resolveIaSpec({
          pluginId,
          routeId: id,
          localKeys: localKeys ?? new Set(),
          ia: spec.ia,
        });
  return {
    id,
    pluginId,
    path: spec.path,
    params,
    fullPath: joinRoutePath({ mount, path: spec.path }),
    ...(ia === undefined ? {} : { ia }),
    ...(spec.legacy === undefined ? {} : { legacy: spec.legacy }),
  };
}

/**
 * Creates a typed plugin routes configuration.
 *
 * Routes are relative to the plugin's mount: `/${pluginId}` by default, or the
 * `mount` option. Only core plugins listed in `RESERVED_MOUNTS`
 * (`core/common/src/ia.ts`) may mount at a flat noun such as `/systems`; any
 * other mount is a type error (and throws for mounts built as data). Every
 * entry is a {@link RouteSpec}: its path, its IA placement and its legacy
 * paths. A `parentRoute` is a local route key (a key of this call) or another
 * route object.
 *
 * @example
 * ```typescript
 * export const incidentRoutes = createRoutes({
 *   plugin: pluginMetadata,
 *   mount: "/incidents",
 *   routes: {
 *     overview: {
 *       path: "/",
 *       ia: { parent: IaNodes.incidents, label: "Incidents", icon: "CircleExclamationPoint" },
 *       legacy: ["/incident"],
 *     },
 *     detail: {
 *       path: "/:incidentId",
 *       ia: { parentRoute: "overview", label: "Incident" },
 *       legacy: ["/incident/:incidentId"],
 *     },
 *   },
 * });
 *
 * resolveRoute(incidentRoutes.routes.overview); // "/incidents"
 * resolveRoute(incidentRoutes.routes.detail, { incidentId: "123" }); // "/incidents/123"
 * ```
 */
export function createRoutes<
  const P extends string,
  const T extends { [K in keyof T]: RouteSpec<Extract<keyof T, string>> },
>({
  plugin,
  routes,
  mount: declaredMount,
}: {
  /** The plugin that owns the routes (its `pluginMetadata`). */
  plugin: { readonly pluginId: P };
  routes: T;
  /** Where the routes live; defaults to `/<pluginId>`. */
  mount?: MountOf<NoInfer<P>>;
}): PluginRoutes<{
  [K in keyof T]: RouteDefinition<ExtractParams<PathOf<T[K]>>>;
}> {
  const pluginId = declaringPluginId({ plugin, what: "createRoutes", args: { routes } });
  const mount: string = declaredMount ?? `/${pluginId}`;
  const violation = mountViolation({ pluginId, mount });
  if (violation !== undefined) {
    throw pluginError({ code: "CSP312", message: `createRoutes("${pluginId}"): ${violation}` });
  }

  const localKeys: ReadonlySet<string> = new Set(Object.keys(routes));
  const routeDefinitions: Record<string, RouteDefinition<string>> = {};

  for (const [name, spec] of Object.entries<RouteSpec>(routes)) {
    routeDefinitions[name] = buildRouteDefinition({
      pluginId,
      key: name,
      mount,
      spec,
      localKeys,
    });
  }

  return {
    pluginId,
    routes: routeDefinitions,
  } as unknown as PluginRoutes<{
    [K in keyof T]: RouteDefinition<ExtractParams<PathOf<T[K]>>>;
  }>;
}

/**
 * Combine several `createRoutes` results of ONE plugin (e.g. routes mounted at
 * different URLs) into a single routes object, so callers keep one import.
 * Throws on a plugin mismatch or a duplicate route name.
 */
export function mergeRoutes<
  A extends Record<string, RouteDefinition<string>>,
  B extends Record<string, RouteDefinition<string>>,
>(a: PluginRoutes<A>, b: PluginRoutes<B>): PluginRoutes<A & B> {
  if (a.pluginId !== b.pluginId) {
    throw pluginError({ code: "CSP312", message: `mergeRoutes: cannot merge routes of "${a.pluginId}" and "${b.pluginId}"` });
  }
  for (const name of Object.keys(b.routes)) {
    if (name in a.routes) {
      throw pluginError({ code: "CSP312", message: `mergeRoutes: route "${a.pluginId}.${name}" is defined twice` });
    }
  }
  return {
    pluginId: a.pluginId,
    routes: { ...a.routes, ...b.routes } as A & B,
  };
}

/** Absolute path of a route definition (tolerates hand-built definitions without `fullPath`). */
export function routeFullPath(
  route: Pick<RouteDefinition<string>, "pluginId" | "path"> & {
    fullPath?: string;
  },
): string {
  return (
    route.fullPath ??
    joinRoutePath({ mount: `/${route.pluginId}`, path: route.path })
  );
}

/**
 * Substitute `:param` placeholders in an absolute path pattern. Each param is
 * replaced only as a whole segment, so `:system` never clobbers `:systemId`.
 * Values are inserted verbatim (route ids are URL-safe).
 */
export function fillRoutePath({
  path,
  params,
}: {
  path: string;
  params?: Record<string, string>;
}): string {
  if (!params) return path;
  return path
    .split("/")
    .map((segment) => {
      if (!segment.startsWith(":")) return segment;
      const value = params[segment.slice(1)];
      return value === undefined ? segment : value;
    })
    .join("/");
}

/**
 * Resolves a route definition to its absolute, mount-aware path.
 *
 * @param route - Route definition from a plugin routes object
 * @param params - Path parameters to substitute (required if route has params)
 * @returns The canonical path with substituted parameters
 *
 * @example
 * ```typescript
 * resolveRoute(incidentRoutes.routes.overview)
 * // Returns: "/incidents"
 *
 * resolveRoute(incidentRoutes.routes.detail, { incidentId: "123" })
 * // Returns: "/incidents/123"
 * ```
 */
// Overload: no params needed for routes without path parameters
export function resolveRoute(route: RouteDefinition<never>): string;
// Overload: params required for routes with path parameters
export function resolveRoute<TParams extends string>(
  route: RouteDefinition<TParams>,
  params: Record<TParams, string>,
): string;
// Implementation
export function resolveRoute<TParams extends string>(
  route: RouteDefinition<TParams>,
  params?: Record<string, string>,
): string {
  return fillRoutePath({ path: routeFullPath(route), params });
}
