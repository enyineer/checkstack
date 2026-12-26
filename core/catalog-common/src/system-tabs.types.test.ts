import { describe, expect, it } from "bun:test";
import { extensionScope } from "@checkstack/frontend-api";
import { CatalogApi } from "./rpc-contract";
import { defineSystemTab, defineSystemTabSection } from "./system-tabs";

/**
 * Type-level guard (L4 of the final architecture critique): the typed
 * `defineSystemTab` / `defineSystemTabSection` overloads check the procedure
 * NAME against the contract (queries only), type `input` from that procedure
 * and type `state`'s data from its output. Each `@ts-expect-error` below must
 * stay an error; `bun run typecheck` fails if one starts compiling.
 */
const scope = extensionScope({ plugin: { pluginId: "catalog" } });
const load = () => Promise.resolve({ default: () => null });
const emptyState = { title: "No envs yet", things: "envs", description: "Envs show here." };
const base = { scope, extensionId: "system-tab.env", id: "env", label: "Env", order: 1, load, emptyState };

/** Never called: the declarations only need to type-check (or fail to). */
function declarations() {
  defineSystemTab({
    ...base,
    source: {
      api: CatalogApi,
      procedure: "getEnvironment",
      input: ({ systemId }) => ({ environmentId: systemId }),
      state: ({ data }) => ({ count: data ? 1 : 0, visible: data?.name !== "" }),
    },
  });

  defineSystemTab({
    ...base,
    source: {
      // @ts-expect-error - not a procedure of the contract
      api: CatalogApi,
      procedure: "getEnvironmentTypo",
      input: ({ systemId }: { systemId: string }) => ({ environmentId: systemId }),
      state: () => ({}),
    },
  });

  defineSystemTab({
    ...base,
    source: {
      // @ts-expect-error - a mutation is not a tab state source
      api: CatalogApi,
      procedure: "createEnvironment",
      input: () => ({ name: "x" }),
      state: () => ({}),
    },
  });

  defineSystemTab({
    ...base,
    source: {
      // @ts-expect-error - input must match the procedure's input schema
      api: CatalogApi,
      procedure: "getEnvironment",
      input: ({ systemId }: { systemId: string }) => ({ systemId }),
      state: () => ({}),
    },
  });

  const { emptyState: _emptyState, ...withoutEmptyState } = base;
  const source = {
    access: CatalogApi.contract.getEnvironment,
    useData: () => {
      throw new Error("never called");
    },
    state: () => ({}),
  };
  // @ts-expect-error - every tab says what it shows while it is empty
  defineSystemTab({ ...withoutEmptyState, source });

  defineSystemTabSection({
    ...base,
    tabId: "signals",
    title: "Env",
    source: {
      api: CatalogApi,
      procedure: "getEnvironment",
      input: ({ systemId }) => ({ environmentId: systemId }),
      // @ts-expect-error - state data is typed from the procedure's output
      state: ({ data }) => ({ count: data?.notAField.length }),
    },
  });
}

describe("defineSystemTab typing", () => {
  it("is a compile-time guard (see the @ts-expect-error cases)", () => {
    expect(typeof declarations).toBe("function");
  });
});
