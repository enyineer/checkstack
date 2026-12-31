import {
  createOwnedRegistry,
  type OwnedRegistry,
} from "@checkstack/backend-api";

/**
 * A registry of speech engines (text to speech or speech to text) contributed
 * by plugins. Every engine is stored and served under its QUALIFIED id
 * (`<pluginId>.<id>`); `list` and `get` return the engine with that id, so the
 * services never see a local id. A duplicate throws naming both plugins and a
 * plugin's engines leave with it (the owned-registry guarantees).
 */
export interface EngineRegistry<TEngine extends { id: string }> {
  register(args: { engine: TEngine; owner: { pluginId: string } }): void;
  /** Every engine in registration order, each carrying its qualified id. */
  list(): TEngine[];
  /** The engine with this QUALIFIED id. */
  get(id: string): TEngine | undefined;
  readonly size: number;
  /** The underlying owned registry (for the uninstall guard). */
  readonly owned: OwnedRegistry<TEngine>;
}

export function createEngineRegistry<TEngine extends { id: string }>({
  name,
}: {
  name: string;
}): EngineRegistry<TEngine> {
  const owned = createOwnedRegistry<TEngine>({ name, idMode: "prefix" });
  const view = ({
    id,
    definition,
  }: {
    id: string;
    definition: TEngine;
  }): TEngine => ({ ...definition, id });
  return {
    register: ({ engine, owner }) => {
      owned.register({ owner, definition: engine });
    },
    list: () => owned.entries().map((entry) => view(entry)),
    get: (id) => {
      const entry = owned.getEntry(id);
      return entry ? view(entry) : undefined;
    },
    get size() {
      return owned.size;
    },
    owned,
  };
}
