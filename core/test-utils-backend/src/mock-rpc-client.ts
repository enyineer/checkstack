import type { RpcClient } from "@checkstack/backend-api";
import type { ClientDefinition, InferClient } from "@checkstack/common";

/** One plugin API with the procedures a test implements. */
export interface MockApi<
  TDefinition extends ClientDefinition = ClientDefinition,
> {
  definition: TDefinition;
  implementation: Partial<InferClient<TDefinition>>;
}

/**
 * Implement the procedures a test needs of one plugin API. Procedures you leave
 * out throw when called, naming the API and the procedure, so a test never
 * silently calls something it did not mock.
 *
 * @example
 * mockApi(StationApi, { getStation: async ({ id }) => ({ id, name: "Zugspitze" }) })
 */
export function mockApi<TDefinition extends ClientDefinition>(
  definition: TDefinition,
  implementation: Partial<InferClient<TDefinition>>,
): MockApi<TDefinition> {
  return { definition, implementation };
}

function withUnmockedProcedures({
  pluginId,
  implementation,
}: {
  pluginId: string;
  implementation: object;
}): unknown {
  return new Proxy(implementation, {
    get(target, property, receiver) {
      if (typeof property !== "string" || property in target) {
        return Reflect.get(target, property, receiver);
      }
      // `then` must stay undefined so awaiting the client does not call it.
      if (property === "then") return Reflect.get(target, property);
      return () => {
        throw new Error(
          `The test did not mock ${pluginId}.${property}. Add it to mockApi(...).`,
        );
      };
    },
  });
}

/** One procedure call a mock client received, in call order. */
export interface MockRpcCall {
  pluginId: string;
  procedure: string;
  args: unknown[];
}

function recordCalls({
  pluginId,
  implementation,
  calls,
}: {
  pluginId: string;
  implementation: object;
  calls: MockRpcCall[] | undefined;
}): object {
  if (!calls) return implementation;
  const recorded: Record<string, unknown> = {};
  for (const [procedure, value] of Object.entries(implementation)) {
    recorded[procedure] =
      typeof value === "function"
        ? (...args: unknown[]) => {
            calls.push({ pluginId, procedure, args });
            return value(...args);
          }
        : value;
  }
  return recorded;
}

/**
 * A typed `RpcClient` for tests: `forPlugin(Api)` returns what you mocked for
 * that API. Replaces a hand-rolled `{ forPlugin: ... } as unknown as RpcClient`.
 *
 * @example
 * const calls: MockRpcCall[] = [];
 * const rpcClient = createMockRpcClient(
 *   [mockApi(CatalogApi, { getSystem: async () => system })],
 *   { calls }, // every call lands in `calls` as { pluginId, procedure, args }
 * );
 */
export function createMockRpcClient(
  apis: ReadonlyArray<MockApi> = [],
  options: { calls?: MockRpcCall[] } = {},
): RpcClient {
  const byPluginId = new Map(
    apis.map((api) => [api.definition.pluginId, api] as const),
  );
  return {
    forPlugin: <T extends ClientDefinition>(definition: T): InferClient<T> => {
      const api = byPluginId.get(definition.pluginId);
      // The proxy answers every procedure name; the cast states what the
      // typed `forPlugin` promises callers.
      return withUnmockedProcedures({
        pluginId: definition.pluginId,
        implementation: recordCalls({
          pluginId: definition.pluginId,
          implementation: api?.implementation ?? {},
          calls: options.calls,
        }),
      }) as InferClient<T>;
    },
  };
}

/**
 * The typed clients `init` / `afterPluginsReady` receive from
 * `registerInit({ clients })`, for a test that calls the plugin's init or a
 * function that takes them. Same behaviour as {@link createMockRpcClient}.
 *
 * @example
 * const clients = { catalog: mockClient(CatalogApi, { getSystem: async () => system }) };
 */
export function mockClient<TDefinition extends ClientDefinition>(
  definition: TDefinition,
  implementation: Partial<InferClient<TDefinition>>,
): InferClient<TDefinition> {
  return createMockRpcClient([mockApi(definition, implementation)]).forPlugin(
    definition,
  );
}

/**
 * An `RpcClient` whose `forPlugin` you write yourself, for a test that hands
 * back one fake whatever API is asked for, or that needs extra members on the
 * client (a spy to assert on). The ONE place a test client is cast to
 * `RpcClient`; prefer {@link createMockRpcClient} when the test knows which
 * API it calls.
 *
 * @example
 * const createSystem = mock(async () => ({ id: "s1" }));
 * const rpcClient = stubRpcClient({ forPlugin: () => ({ createSystem }) });
 */
export function stubRpcClient<TExtra extends object = object>(
  fake: TExtra & { forPlugin: (definition: ClientDefinition) => unknown },
): RpcClient & TExtra {
  return fake as unknown as RpcClient & TExtra;
}
