import type { ClientDefinition, InferClient } from "@checkstack/common";
import type { RpcApi } from "@checkstack/frontend-api";

/** One plugin API with the procedures a test implements. */
export interface MockApi<
  TDefinition extends ClientDefinition = ClientDefinition,
> {
  definition: TDefinition;
  implementation: Partial<InferClient<TDefinition>>;
}

/**
 * Implement the procedures a test needs of one plugin API. A procedure the page
 * calls but the test left out FAILS the call with a message naming the API and
 * the procedure, so a page never silently shows data the test did not choose.
 *
 * @example
 * mockApi(CatalogApi, { listSystems: async () => ({ systems: [], total: 0 }) })
 */
export function mockApi<TDefinition extends ClientDefinition>(
  definition: TDefinition,
  implementation: Partial<InferClient<TDefinition>>,
): MockApi<TDefinition> {
  return { definition, implementation };
}

/** One procedure call the page made, in call order. */
export interface RecordedRpcCall {
  pluginId: string;
  procedure: string;
  input: unknown;
}

type Procedure = (input: unknown) => Promise<unknown>;

/**
 * The `core.rpc` API served to a rendered plugin. `client` is the nested
 * `{ [pluginId]: { [procedure]: fn } }` object the REAL query layer
 * (`OrpcQueryProvider`, `usePluginClient`) is built over, so `useQuery`,
 * `useMutation`, gating, invalidation and error states all run for real; only
 * the network is replaced.
 */
export function createMockRpcApi({
  apis,
  calls,
}: {
  apis: ReadonlyArray<MockApi>;
  calls: RecordedRpcCall[];
}): RpcApi {
  const byPluginId = new Map(
    apis.map((api) => [api.definition.pluginId, api] as const),
  );

  function procedureOf({
    pluginId,
    procedure,
  }: {
    pluginId: string;
    procedure: string;
  }): Procedure {
    return async (input) => {
      calls.push({ pluginId, procedure, input });
      const implementation = byPluginId.get(pluginId)?.implementation as
        | Record<string, Procedure | undefined>
        | undefined;
      const fn = implementation?.[procedure];
      if (typeof fn !== "function") {
        throw new TypeError(
          `The test did not mock ${pluginId}.${procedure}. Add it to mockApi(...) in renderPlugin({ apis }).`,
        );
      }
      return await fn(input);
    };
  }

  const pluginClients = new Map<string, Record<string, Procedure>>();
  function clientOf({ pluginId }: { pluginId: string }) {
    let client = pluginClients.get(pluginId);
    if (!client) {
      const cached: Record<string, Procedure> = {};
      client = new Proxy(cached, {
        get(target, property) {
          if (typeof property !== "string" || property === "then") return;
          target[property] ??= procedureOf({ pluginId, procedure: property });
          return target[property];
        },
      });
      pluginClients.set(pluginId, client);
    }
    return client;
  }

  // The nested client. The cast states what `RpcApi.client` is typed as.
  const client = new Proxy(
    {},
    {
      get(_target, property) {
        if (typeof property !== "string" || property === "then") return;
        return clientOf({ pluginId: property });
      },
    },
  );

  return {
    client,
    forPlugin: <T extends ClientDefinition>(definition: T): InferClient<T> =>
      clientOf({ pluginId: definition.pluginId }) as unknown as InferClient<T>,
  };
}
