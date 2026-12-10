/**
 * Entity-change → trigger-event derivation registry (reactive automation
 * engine §7, Stage-1 routing).
 *
 * Stage 1 turns an `ENTITY_CHANGED` into the set of qualified trigger event
 * ids to route to fresh runs (via `findEnabledByTriggerEvent`). The mapping
 * from "this kind changed like THIS" to "these trigger events fired" is
 * DOMAIN knowledge — incident's `incident.created`/`.resolved`, health's
 * `system.degraded`, etc. — so it can't live in the kind-agnostic engine.
 *
 * This is the generic registry the engine owns: domains register a per-kind
 * deriver in Phase 4 (their migration). In Phase 5 no real domains are
 * migrated, so this routes nothing in production yet — that is expected and
 * correct. The engine calls every deriver registered for the changed kind
 * and unions their results.
 *
 * A deriver receives the validated `EntityChanged` payload and returns the
 * trigger event id(s) the change should fire (e.g. `["healthcheck.system.degraded"]`).
 * It returns an empty array when the change fires nothing.
 */
import type { EntityChanged } from "@checkstack/automation-common";

import type { EntityChangeOf } from "./entity-type";
import type { EntityTriggerPayloadResult } from "./entity-triggers";

/**
 * Derive the qualified trigger event id(s) a change of one entity kind
 * should route to. Pure + synchronous. Returns `[]` for "no trigger event".
 */
export type EntityChangeDeriver = (
  changed: EntityChanged,
) => ReadonlyArray<string>;

/**
 * Map an entity change (typed as the entity's state) to the kind's DOMAIN
 * payload: the domain-named keys (`incidentId`, `systemId`, ...) an OUTCOME
 * trigger's `trigger.payload` carries next to its outcome fields (the outcome
 * payload schema is open). Pure + synchronous. Plain entity triggers declare
 * their own typed `toPayload` (see `defineEntityTrigger`).
 */
export type EntityChangePayloadMapper<
  TState extends Record<string, unknown> = Record<string, unknown>,
> = (changed: EntityChangeOf<TState>) => Record<string, unknown>;

/**
 * Build a payload from a raw change, validating as it goes (see
 * `entityTriggerPayload`). What the registry stores per trigger and per kind.
 */
export type EntityChangePayloadBuilder = (
  changed: EntityChanged,
) => EntityTriggerPayloadResult;

export interface ChangeDeriverRegistry {
  /**
   * Register a deriver (and optional payload builders) for an entity `kind`.
   * Multiple derivers may be registered per kind (their outputs union);
   * registering the same deriver twice is harmless.
   *
   * `toPayload` builds the kind's domain payload (used for outcome triggers
   * and for any trigger of the kind without its own builder). At most one may
   * be registered per kind — a second distinct one throws (the domain payload
   * of a kind must be unambiguous). `triggerPayloads` maps a QUALIFIED trigger
   * id to that trigger's own validated payload builder.
   */
  register(args: {
    kind: string;
    derive: EntityChangeDeriver;
    toPayload?: EntityChangePayloadBuilder;
    triggerPayloads?: ReadonlyMap<string, EntityChangePayloadBuilder>;
  }): void;

  /**
   * Derive the union of qualified trigger event ids for a change, across
   * every deriver registered for `changed.kind`. De-duplicated, stable
   * order (registration order, first-seen wins).
   */
  derive(changed: EntityChanged): ReadonlyArray<string>;

  /**
   * Build the `trigger.payload` a change produces for `triggerId`: the
   * trigger's own builder when it has one, else the kind's domain payload.
   * `undefined` when neither is registered (the caller falls back to the
   * generic change shape); `{ ok: false, reason }` when the change or the
   * mapped payload failed validation (the caller logs and skips).
   */
  payload(args: {
    changed: EntityChanged;
    triggerId?: string;
  }): EntityTriggerPayloadResult | undefined;

  /** Kinds that have at least one registered deriver. */
  kinds(): ReadonlyArray<string>;
}

export function createChangeDeriverRegistry(): ChangeDeriverRegistry {
  const byKind = new Map<string, EntityChangeDeriver[]>();
  const payloadByKind = new Map<string, EntityChangePayloadBuilder>();
  const payloadByTrigger = new Map<string, EntityChangePayloadBuilder>();

  return {
    register({ kind, derive, toPayload, triggerPayloads }) {
      if (typeof kind !== "string" || kind.trim().length === 0) {
        throw new Error("registerChangeDeriver: `kind` must be a non-empty string");
      }
      const list = byKind.get(kind);
      if (list) {
        if (!list.includes(derive)) list.push(derive);
      } else {
        byKind.set(kind, [derive]);
      }
      if (toPayload) {
        const existing = payloadByKind.get(kind);
        if (existing && existing !== toPayload) {
          throw new Error(
            `registerChangeDeriver: a payload mapper is already registered for kind "${kind}"`,
          );
        }
        payloadByKind.set(kind, toPayload);
      }
      for (const [triggerId, build] of triggerPayloads ?? []) {
        payloadByTrigger.set(triggerId, build);
      }
    },

    derive(changed) {
      const derivers = byKind.get(changed.kind);
      if (!derivers || derivers.length === 0) return [];
      const seen = new Set<string>();
      const out: string[] = [];
      for (const derive of derivers) {
        let ids: ReadonlyArray<string>;
        try {
          ids = derive(changed);
        } catch {
          // A misbehaving deriver must not wedge routing for the others.
          continue;
        }
        for (const id of ids) {
          if (typeof id !== "string" || id.length === 0 || seen.has(id)) continue;
          seen.add(id);
          out.push(id);
        }
      }
      return out;
    },

    payload({ changed, triggerId }) {
      const build =
        (triggerId === undefined ? undefined : payloadByTrigger.get(triggerId)) ??
        payloadByKind.get(changed.kind);
      return build ? build(changed) : undefined;
    },

    kinds() {
      return [...byKind.keys()];
    },
  };
}
