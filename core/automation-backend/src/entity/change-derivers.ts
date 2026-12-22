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
import { createOwnedList } from "@checkstack/backend-api";

import type {
  EntityChangeDeriver,
  EntityChangePayloadBuilder,
  EntityTriggerPayloadResult,
  MaybePromise,
} from "@checkstack/automation-backend-api";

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
    /** The contributing plugin; its derivers leave on uninstall. */
    owner: { pluginId: string };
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
  }): MaybePromise<EntityTriggerPayloadResult> | undefined;

  /** Kinds that have at least one registered deriver. */
  kinds(): ReadonlyArray<string>;
}

interface DeriverRegistration {
  kind: string;
  derive: EntityChangeDeriver;
  toPayload?: EntityChangePayloadBuilder;
  triggerPayloads?: ReadonlyMap<string, EntityChangePayloadBuilder>;
}

export function createChangeDeriverRegistry(): ChangeDeriverRegistry {
  // Owner-tracked list (`automation.changeDeriver`): derivers have no id of
  // their own, but an uninstalled plugin's derivers and payload builders must
  // leave with it. The lookup structures are derived from the list on read
  // (a handful of registrations), so removal needs no secondary state.
  const registrations = createOwnedList<DeriverRegistration>({
    name: "automation.changeDeriver",
  });

  return {
    register({ owner, kind, derive, toPayload, triggerPayloads }) {
      if (typeof kind !== "string" || kind.trim().length === 0) {
        throw new Error("registerChangeDeriver: `kind` must be a non-empty string");
      }
      const all = registrations.list();
      if (toPayload) {
        const existing = all.find(
          (entry) => entry.kind === kind && entry.toPayload !== undefined,
        )?.toPayload;
        if (existing && existing !== toPayload) {
          throw new Error(
            `registerChangeDeriver: a payload mapper is already registered for kind "${kind}"`,
          );
        }
      }
      // Registering the same deriver twice for a kind is harmless: keep one.
      const duplicate = all.some(
        (entry) =>
          entry.kind === kind &&
          entry.derive === derive &&
          entry.toPayload === toPayload &&
          entry.triggerPayloads === triggerPayloads,
      );
      if (duplicate) return;
      registrations.add({
        owner,
        item: { kind, derive, toPayload, triggerPayloads },
      });
    },

    derive(changed) {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const registration of registrations.list()) {
        if (registration.kind !== changed.kind) continue;
        let ids: ReadonlyArray<string>;
        try {
          ids = registration.derive(changed);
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
      // Later registrations win, as the previous map-based store did.
      const all = registrations.list().toReversed();
      let build: EntityChangePayloadBuilder | undefined;
      if (triggerId !== undefined) {
        for (const entry of all) {
          build = entry.triggerPayloads?.get(triggerId);
          if (build) break;
        }
      }
      build ??= all.find(
        (entry) => entry.kind === changed.kind && entry.toPayload !== undefined,
      )?.toPayload;
      return build ? build(changed) : undefined;
    },

    kinds() {
      return [...new Set(registrations.list().map((entry) => entry.kind))];
    },
  };
}
