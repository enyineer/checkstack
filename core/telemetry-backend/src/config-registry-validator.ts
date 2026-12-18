import {
  versionedConfigOf,
  type ConfigRegistryValidator,
} from "@checkstack/backend-api";
import { telemetrySourceTypeRegistry } from "@checkstack/telemetry-common";
import type { z } from "zod";

/** The part of a registry entry the validator reads. */
interface ConfiguredPart {
  qualifiedId: string;
  config?: { readonly schema: z.ZodType };
}

/**
 * The AI dry run's validator of telemetry source configs: the config of
 * `telemetry.createSource` / `updateSource` is checked against the source
 * type's own config schema.
 */
export function createTelemetryConfigValidator({
  sourceRegistry,
  sourceTypeOf,
}: {
  sourceRegistry: {
    get(qualifiedId: string): ConfiguredPart | undefined;
    list(): ConfiguredPart[];
  };
  /** Source type id of an existing source (undefined when it is gone). */
  sourceTypeOf: (sourceId: string) => Promise<string | undefined>;
}): ConfigRegistryValidator {
  return {
    registry: telemetrySourceTypeRegistry,
    schemaOf: ({ typeId }) => {
      const schema: z.ZodType | undefined = sourceRegistry.get(typeId)?.config?.schema;
      return schema;
    },
    configOf: ({ typeId }) =>
      versionedConfigOf({ config: sourceRegistry.get(typeId)?.config }),
    typeIds: () => sourceRegistry.list().map((type) => type.qualifiedId),
    typeOfObject: ({ objectId }) => sourceTypeOf(objectId),
  };
}
