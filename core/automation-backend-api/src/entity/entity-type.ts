/**
 * The static, module-level description of a reactive entity kind: its branded
 * kind and its state schema. One object per kind, declared next to the state
 * schema with {@link defineEntityType}, is what everything typed against the
 * entity binds to:
 *
 *   - `defineEntity({ ...incidentEntity, read, triggers })` registers it,
 *   - `defineEntityTrigger({ entity: incidentEntity, ... })` types `when` and
 *     `toPayload` from its state,
 *   - `defineOutcome({ entity: incidentEntity, ... })` types `anchor`, `holds`,
 *     `matches`, ... from its state.
 *
 * The `EntityHandle` returned by `defineEntity` carries the same `kind` and
 * `state`, so a handle is accepted wherever an `EntityType` is.
 */
import type { z } from "zod";
import type { EntityKind } from "@checkstack/common";
import type { EntityChanged } from "@checkstack/automation-common";
import type { RunAsRequirement } from "../run-as-access";

/** A reactive entity kind and the schema of its current state. */
export interface EntityType<TState extends Record<string, unknown>> {
  readonly kind: EntityKind;
  /** The state schema: the single source of the entity's state type. */
  readonly state: z.ZodType<TState>;
  /**
   * Version of the state shape (default 1). The kind's field-level history
   * (`entity_transitions`) is persisted and each row records the version it
   * was written at, so renaming or re-meaning a state field is a version bump
   * with a visible boundary in the history, never a silent change.
   */
  readonly stateVersion?: number;
  /**
   * What an automation's service account must be allowed to read to see `state`
   * (the last known one, when the entity was just deleted): its changes start
   * and resume runs, and a condition on `state.<kind>.<id>` reads it, only
   * then. A kind that declares nothing is never put into a condition's scope.
   */
  readRequires?(args: {
    id: string;
    state: TState;
    deleted: boolean;
  }): readonly RunAsRequirement[];
}

/**
 * Declare an entity kind and its state schema. `TState` is inferred from the
 * schema; it MUST be a `z.object` (scope projection and the editor read its
 * shape).
 */
export function defineEntityType<TShape extends z.ZodRawShape>({
  kind,
  state,
  stateVersion,
  readRequires,
}: {
  kind: EntityKind;
  state: z.ZodObject<TShape>;
  /** See {@link EntityType.stateVersion}. */
  stateVersion?: number;
  /** See {@link EntityType.readRequires}. */
  readRequires?: EntityType<z.output<z.ZodObject<TShape>>>["readRequires"];
}): EntityType<z.output<z.ZodObject<TShape>>> & {
  readonly state: z.ZodObject<TShape>;
} {
  return {
    kind,
    state,
    ...(stateVersion === undefined ? {} : { stateVersion }),
    ...(readRequires === undefined ? {} : { readRequires }),
  };
}

/**
 * An entity change whose `prev` / `next` are typed (and were validated) as the
 * entity's state. What typed entity triggers and outcomes receive.
 */
export type EntityChangeOf<TState extends Record<string, unknown>> = Omit<
  EntityChanged,
  "prev" | "next"
> & {
  prev: TState | null;
  next: TState | null;
};

/** Result of validating a raw change against its entity's state schema. */
export type ParsedEntityChange<TState extends Record<string, unknown>> =
  { ok: true; change: EntityChangeOf<TState> } | { ok: false; reason: string };

function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
}

/**
 * Validate a raw `EntityChanged` against the entity's state schema, so typed
 * consumers see `prev` / `next` as the entity's state. The change crossed the
 * event bus (another pod, another release), so it is parsed, never cast.
 */
export function parseEntityChange<TState extends Record<string, unknown>>({
  entity,
  changed,
}: {
  entity: EntityType<TState>;
  changed: EntityChanged;
}): ParsedEntityChange<TState> {
  if (changed.kind !== entity.kind) {
    return {
      ok: false,
      reason: `the change is for entity kind "${changed.kind}", not "${entity.kind}"`,
    };
  }
  const parseSide = (
    side: "prev" | "next",
  ): { ok: true; value: TState | null } | { ok: false; reason: string } => {
    const raw = changed[side];
    if (raw === null) return { ok: true, value: null };
    const parsed = entity.state.safeParse(raw);
    return parsed.success
      ? { ok: true, value: parsed.data }
      : {
          ok: false,
          reason: `\`${side}\` does not match the "${entity.kind}" state schema (${describeIssues(parsed.error)})`,
        };
  };
  const prev = parseSide("prev");
  if (!prev.ok) return prev;
  const next = parseSide("next");
  if (!next.ok) return next;
  return {
    ok: true,
    change: { ...changed, prev: prev.value, next: next.value },
  };
}
