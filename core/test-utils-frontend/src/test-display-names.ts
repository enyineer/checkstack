import {
  registerDisplayNameNamespace,
  unregisterDisplayNameNamespace,
} from "@checkstack/frontend-api/host";

/**
 * Names for the plugin-defined ids a component under test shows through
 * `<DefinitionName/>`, grouped by namespace. Without a registered namespace the
 * component renders "Unknown {noun}", which is correct production behaviour but
 * not what a render test wants to assert on.
 *
 * ```ts
 * const restore = registerTestDisplayNames({
 *   namespaces: {
 *     collector: { noun: "collector", names: { "healthcheck-http.request": "HTTP request" } },
 *   },
 * });
 * // ... render, assert ...
 * restore();
 * ```
 */
export type TestDisplayNames = Record<string, { noun: string; names: Record<string, string> }>;

/**
 * Register test namespaces for the given ids. Returns a function that removes them again.
 *
 * @public A test gives the definitions it renders their names.
 */
export function registerTestDisplayNames({ namespaces }: { namespaces: TestDisplayNames }): () => void {
  const registered: string[] = [];
  for (const [namespace, { noun, names }] of Object.entries(namespaces)) {
    registerDisplayNameNamespace({
      pluginId: "test-display-names",
      def: {
        namespace,
        noun,
        resolve: async ({ ids }) =>
          Object.fromEntries(ids.filter((id) => id in names).map((id) => [id, names[id]!])),
      },
    });
    registered.push(namespace);
  }
  return () => {
    for (const namespace of registered) unregisterDisplayNameNamespace({ namespace });
  };
}
