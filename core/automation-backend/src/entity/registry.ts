/**
 * The entity registry — the runtime behind the `automation.entity`
 * extension point. It produces `defineEntity` (and its sibling
 * `declareNonReactiveState`), enforces the load-time validation rules
 * (§6.3), tracks declarable expression indexes for init-time creation, and
 * records escape-hatch declarations for the (later-phase) lint rule.
 *
 * Model B: `defineEntity` owns no current-state storage. Every kind declares
 * a plugin `read` accessor pointing at wherever its state lives (its own
 * table, an in-memory map, or a computed value).
 *
 * One registry instance per automation-backend process. `defineEntity` is
 * callable from another plugin's `register`/`init` (Proxy-buffered until the
 * impl registers), so the registry tolerates being driven before the DB is
 * resolved: handles capture a lazily-set transition store via an indirection,
 * and change events buffer via the emitter (see `change-emitter.ts`). The
 * store/db are bound once at init.
 */
import { z } from "zod";
import { createOwnedList, createOwnedRegistry } from "@checkstack/backend-api";

import type { DeclareNonReactiveStateInput, DefineEntity, DefineEntityInput, EntityHandle, EntityRead, RunAsRequirement } from "@checkstack/automation-backend-api";
import type { EntityStore } from "./entity-store";
import { createEntityHandle } from "./create-handle";
import type { ChangeEmitter } from "./change-emitter";
import type { RunSecretRegistry } from "../dispatch/run-secret-registry";

/** A registered escape-hatch declaration (for the lint rule, later phase). */
export type NonReactiveDeclaration = DeclareNonReactiveStateInput;

/** A batched per-kind read resolver: `getMany(ids)` for one kind. */
export type EntityKindResolver = (
  ids: ReadonlyArray<string>,
) => Promise<Record<string, Record<string, unknown>>>;

export interface EntityRegistry {
  /** The `defineEntity` impl exposed on the extension point. */
  readonly defineEntity: DefineEntity;
  /** The `declareNonReactiveState` impl exposed on the extension point. */
  declareNonReactiveState(input: DeclareNonReactiveStateInput): void;
  /**
   * The same two entry points bound to the contributing plugin: its kinds and
   * declarations leave the registry when the plugin is uninstalled. The plain
   * `defineEntity` / `declareNonReactiveState` above are owned by
   * automation-backend itself.
   */
  forPlugin(args: { owner: { pluginId: string } }): {
    defineEntity: DefineEntity;
    declareNonReactiveState(input: DeclareNonReactiveStateInput): void;
  };

  /**
   * Bind the DB-backed transition store once init has resolved the database.
   * The transition store owns the tx + transition log for every kind.
   */
  setStore(args: { store: EntityStore }): void;
  /** Whether a store has been bound yet. */
  readonly hasStore: boolean;

  /** Every recorded escape-hatch declaration (for the lint rule). */
  getNonReactiveDeclarations(): ReadonlyArray<NonReactiveDeclaration>;
  /** Registered entity kinds, in registration order. */
  getKinds(): ReadonlyArray<string>;
  /**
   * The kind-agnostic read resolver behind the reactive `wait_until` wake
   * re-eval + scope enrichment (reactive automation engine §3.6, §8): routes
   * each kind to its plugin `read` accessor. Returns `undefined` for an
   * unknown kind (enrichment leaves it unresolved, fail-open).
   */
  entityResolverFor(kind: string): EntityKindResolver | undefined;
  /**
   * What reading one entity needs of a service account (`readRequires` of its
   * `defineEntityType`). Undefined when the kind is unknown, declares nothing,
   * or the state is not one of its states: nobody may be shown it then.
   */
  readRequirements(args: EntityReadArgs): readonly RunAsRequirement[] | undefined;
}

/** One entity and the state somebody wants to see. */
export interface EntityReadArgs {
  kind: string;
  id: string;
  state: Record<string, unknown>;
  deleted: boolean;
}

/** Hard-fail validation for a malformed registration (§6.3). */
function validateInput<TState extends Record<string, unknown>>(args: {
  input: DefineEntityInput<TState>;
}): void {
  const { input } = args;
  const { kind, state, read } = input;

  if (typeof kind !== "string" || kind.trim().length === 0) {
    throw new Error("defineEntity: `kind` must be a non-empty string");
  }
  // Model B: every kind owns its state and exposes it through a plugin `read`
  // accessor.
  if (typeof read !== "function") {
    throw new TypeError(
      `defineEntity: kind "${kind}" — \`read\` must be a function`,
    );
  }
  // The state schema MUST be a z.object: scope projection, UI introspection,
  // and per-field transitions all rely on enumerable top-level fields. The
  // static type says `state` is a ZodObject, but callers reaching us through
  // the extension point are untyped, so this guard is a real runtime check —
  // read through `unknown` since TS narrows the failing branch to `never`.
  if (!(state instanceof z.ZodObject)) {
    const received: unknown = state;
    const describe =
      received == null
        ? String(received)
        : ((received as { constructor?: { name?: string } }).constructor
            ?.name ?? typeof received);
    throw new Error(
      `defineEntity: kind "${kind}" — \`state\` must be a z.object (got ${describe})`,
    );
  }
}

/**
 * Whether `pluginId` may own the entity kind `kind`: the kind is qualified by
 * the plugin (`incident.severity-change`), or it is the plugin id itself, or
 * starts with it plus a hyphen (`catalog-system`), or is a leading part of the
 * plugin id (`health` for `healthcheck`, the historical short name).
 */
export function isEntityKindOwnedBy({
  kind,
  pluginId,
}: {
  kind: string;
  pluginId: string;
}): boolean {
  return (
    kind === pluginId ||
    kind.startsWith(`${pluginId}.`) ||
    kind.startsWith(`${pluginId}-`) ||
    pluginId.startsWith(kind)
  );
}

const PLATFORM_OWNER_ID = "automation";

export function createEntityRegistry(args: {
  secretRegistry: RunSecretRegistry;
  emitter: ChangeEmitter;
}): EntityRegistry {
  const { secretRegistry, emitter } = args;

  // An entity kind is also the user-facing scope key (`state.incident.<id>`,
  // `state.health.<id>`) and is persisted in transition history, wake refs and
  // stored conditions, so the first-party kinds keep their short names and the
  // registry stays "global". What it adds is ownership: a kind must name its
  // owner (see `isEntityKindOwnedBy`), so a plugin cannot squat another
  // plugin's kind. A duplicate kind throws naming both plugins; an
  // uninstalled plugin's kinds (and their per-kind `read` accessor, which
  // backs `entityResolverFor`) leave with it.
  const kinds = createOwnedRegistry<{
    id: string;
    read: EntityKindResolver;
    readRequirements: (
      args: Omit<EntityReadArgs, "kind">,
    ) => readonly RunAsRequirement[] | undefined;
  }>({
    name: "automation.entityKind",
    idMode: "global", notNamespaced: "a kind is a scope key in conditions, checked against the plugin in validate",
    validate: ({ id, owner }) => {
      // The platform's own unbound `defineEntity` (host code and tests) owns
      // any kind; a plugin goes through its bound extension-point handle.
      if (owner.pluginId === PLATFORM_OWNER_ID) return;
      if (!isEntityKindOwnedBy({ kind: id, pluginId: owner.pluginId })) {
        throw new Error(
          `defineEntity: plugin '${owner.pluginId}' cannot register entity kind "${id}". A kind must be qualified (\`${owner.pluginId}.<noun>\`) or start with the owning plugin's id (\`${owner.pluginId}\`, \`${owner.pluginId}-<noun>\`).`,
        );
      }
    },
  });
  const nonReactive = createOwnedList<NonReactiveDeclaration>({
    name: "automation.nonReactiveState",
  });
  const PLATFORM_OWNER = { pluginId: PLATFORM_OWNER_ID } as const;

  // The transition store is bound lazily at init. Handles created during
  // `register` capture this mutable indirection so a mutation issued before
  // init throws a clear error rather than a cryptic
  // "undefined.runInTransaction" (mutations realistically only happen from
  // `init` onward, by which point the store is bound).
  let store: EntityStore | undefined;

  function requireStore(): EntityStore {
    if (!store) {
      throw new Error(
        "entity store not initialized yet — defineEntity handles can only mutate from init() onward",
      );
    }
    return store;
  }
  const storeProxy: EntityStore = {
    runInTransaction: (fn) => requireStore().runInTransaction(fn),
    appendTransitions: (a) => requireStore().appendTransitions(a),
    inStateSince: (a) => requireStore().inStateSince(a),
    transitionCount: (a) => requireStore().transitionCount(a),
  };

  const defineEntityFor =
    ({ owner }: { owner: { pluginId: string } }): DefineEntity =>
    <TState extends Record<string, unknown>>(
      input: DefineEntityInput<TState>,
    ): EntityHandle<TState> => {
    validateInput({ input });

    // Every kind exposes its current state through a plugin `read` accessor
    // (its own table, an in-memory map, or a computed value). `defineEntity`
    // owns no current-state storage.
    const read: EntityRead<TState> = input.read;

    // Register the kind (throws on a duplicate) with its read accessor so
    // `entityResolverFor` can route scope enrichment + wake re-eval to it
    // (cast: the resolver is untyped record).
    kinds.register({
      owner,
      definition: {
        id: input.kind,
        read: (ids) =>
          read(ids) as Promise<Record<string, Record<string, unknown>>>,
        readRequirements: ({ id, state, deleted }) => {
          const parsed = input.state.safeParse(state);
          return parsed.success
            ? input.readRequires?.({ id, state: parsed.data, deleted })
            : undefined;
        },
      },
    });

    return createEntityHandle<TState>({
      kind: input.kind,
      schema: input.state,
      stateVersion: input.stateVersion ?? 1,
      store: storeProxy,
      emitter,
      secretRegistry,
      read,
    });
  };

  const defineEntity = defineEntityFor({ owner: PLATFORM_OWNER });

  return {
    defineEntity,

    declareNonReactiveState(input) {
      nonReactive.add({ owner: PLATFORM_OWNER, item: { ...input } });
    },

    forPlugin({ owner }) {
      return {
        defineEntity: defineEntityFor({ owner }),
        declareNonReactiveState(input) {
          nonReactive.add({ owner, item: { ...input } });
        },
      };
    },

    setStore({ store: nextStore }) {
      store = nextStore;
    },
    get hasStore() {
      return store !== undefined;
    },

    getNonReactiveDeclarations() {
      return nonReactive.list();
    },
    getKinds() {
      return kinds.ids();
    },

    entityResolverFor(kind) {
      // Plugin-backed kinds resolve through their own `read` immediately.
      return kinds.get(kind)?.read;
    },

    readRequirements({ kind, ...entity }) {
      return kinds.get(kind)?.readRequirements(entity);
    },
  };
}
