import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { z } from "zod";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";
import { toJsonSchema } from "../core/common/src/schema-utils.ts";
import { createHealthCheckActions } from "../core/healthcheck-backend/src/automations.ts";
import {
  notifyUserAction,
  notifyUserArtifactType,
} from "../core/automation-backend/src/builtin-actions.ts";
import {
  aiAnalyzeAction,
  aiAnalysisArtifactType,
} from "../core/automation-backend/src/ai-action.ts";

/**
 * Every produced automation artifact is validated against its type's zod
 * schema before the engine records it (`dispatch/artifact-validation.ts`).
 * That check is only as good as the registrations behind it, so this guard
 * loads every backend plugin against the recording harness and asserts, for
 * the whole repository:
 *
 * - every artifact type declares a zod OBJECT schema that exports to a JSON
 *   schema of `type: "object"` (a `z.unknown()` schema would make validation a
 *   silent no-op; the registry also refuses it at boot);
 * - every action that declares `produces` names a type its own plugin
 *   registers (an unregistered type fails every run of that action);
 * - every type with a lifecycle (`closesWhen`) names a REQUIRED string field
 *   of its schema as the entity id: an optional or non-string id would leave
 *   artifacts without a lifecycle marker, so they would never close.
 */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** `automationArtifactTypeExtensionPoint.register(defineArtifactType(...))`. */
function isArtifactType(arg: unknown): arg is {
  id: string;
  label: string;
  schema: z.ZodType | { schema: z.ZodType };
  lifecycle?: { entityKind: string; idField: string };
} {
  return (
    isRecord(arg) &&
    typeof arg.id === "string" &&
    typeof arg.label === "string" &&
    // A versioned artifact schema wraps the zod schema of its current version.
    (arg.schema instanceof z.ZodType ||
      (isRecord(arg.schema) && arg.schema.schema instanceof z.ZodType)) &&
    !("execute" in arg) &&
    !("config" in arg) &&
    // Other registries that also carry an id + label + zod schema.
    !("payloadSchema" in arg) &&
    !("kind" in arg)
  );
}

function isProducingAction(arg: unknown): arg is {
  id: string;
  produces: { id: string };
} {
  return (
    isRecord(arg) &&
    typeof arg.id === "string" &&
    typeof arg.execute === "function" &&
    isRecord(arg.config) &&
    isRecord(arg.produces) &&
    typeof arg.produces.id === "string"
  );
}

describe("automation artifact types", () => {
  test("every artifact type is a zod object and every produced type is registered", async () => {
    const captured = await captureRegistrations({
      root: join(import.meta.dir, ".."),
      // Most plugins register their automation actions in afterPluginsReady.
      afterPluginsReady: true,
    });

    const types = new Map<
      string,
      { schema: z.ZodType; lifecycle?: { entityKind: string; idField: string } }
    >();
    const producers: Array<{ pluginId: string; actionId: string; produces: string }> = [];
    const addType = (
      pluginId: string,
      type: {
        id: string;
        schema: z.ZodType | { schema: z.ZodType };
        lifecycle?: { entityKind: string; idField: string };
      },
    ) =>
      types.set(`${pluginId}.${type.id}`, {
        schema: type.schema instanceof z.ZodType ? type.schema : type.schema.schema,
        lifecycle: type.lifecycle,
      });
    const addProducer = (pluginId: string, action: unknown) => {
      if (!isProducingAction(action)) return;
      producers.push({
        pluginId,
        actionId: `${pluginId}.${action.id}`,
        produces: `${pluginId}.${action.produces.id}`,
      });
    };

    for (const { pluginId, arg } of captured.calls) {
      if (isArtifactType(arg)) addType(pluginId, arg);
      else addProducer(pluginId, arg);
    }
    // Registered by automation-backend straight into its own registries (not
    // through an extension point), so the harness does not record them.
    addType("automation", notifyUserArtifactType);
    addType("automation", aiAnalysisArtifactType);
    addProducer("automation", notifyUserAction);
    addProducer("automation", aiAnalyzeAction);
    // Registered behind database work the harness cannot run (see
    // automation-templates.test.ts).
    for (const action of createHealthCheckActions({
      service: {} as never,
      queueManager: {} as never,
      catalogClient: {} as never,
      emitHook: async () => {},
      afterAssignmentToggle: async () => {},
    })) {
      addProducer("healthcheck", action);
    }

    // Sanity: the harness found the plugins' types and producers at all.
    expect(types.size).toBeGreaterThan(10);
    expect(producers.length).toBeGreaterThan(10);

    const nonObject = [...types.entries()]
      .filter(([, { schema }]) => {
        if (!(schema instanceof z.ZodObject)) return true;
        return toJsonSchema(schema).type !== "object";
      })
      .map(([id]) => id);
    expect(nonObject).toEqual([]);

    const unregistered = producers
      .filter((producer) => !types.has(producer.produces))
      .map((producer) => `${producer.actionId} -> ${producer.produces}`);
    expect(unregistered).toEqual([]);

    // The incident and maintenance artifacts declare one; the check below
    // must not pass vacuously.
    const withLifecycle = [...types.entries()].filter(([, type]) => type.lifecycle);
    expect(withLifecycle.map(([id]) => id)).toEqual(
      expect.arrayContaining(["incident.incident", "maintenance.window"]),
    );
    const badIdField = withLifecycle
      .filter(([, { schema, lifecycle }]) => {
        const json = toJsonSchema(schema) as {
          properties?: Record<string, { type?: unknown }>;
          required?: string[];
        };
        const field = lifecycle!.idField;
        return json.properties?.[field]?.type !== "string" || !json.required?.includes(field);
      })
      .map(([id, { lifecycle }]) => `${id} -> ${lifecycle!.idField}`);
    expect(badIdField).toEqual([]);
  }, 60_000);
});
