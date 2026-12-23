import type { PluginMetadata } from "@checkstack/common";
import { createOwnedRegistry } from "@checkstack/backend-api";
import { toJsonSchema } from "@checkstack/common";
import type {
  ArtifactTypeDefinition,
  RegisteredArtifactType,
} from "@checkstack/automation-backend-api";

/**
 * Registry for artifact types — typed payloads that actions produce and
 * consume. Used by the dispatch engine to validate artifact `data` against
 * the declaring plugin's schema (see `dispatch/artifact-validation.ts`), and by the editor to surface field-aware
 * intellisense for `artifacts.<type>.*` references.
 */
export interface ArtifactTypeRegistry {
  register<T>(
    definition: ArtifactTypeDefinition<T>,
    pluginMetadata: PluginMetadata,
  ): void;

  getArtifactTypes(): RegisteredArtifactType[];
  getArtifactType(qualifiedId: string): RegisteredArtifactType | undefined;
  hasArtifactType(qualifiedId: string): boolean;
}

export function createArtifactTypeRegistry(): ArtifactTypeRegistry {
  // Ids are `<pluginId>.<localId>` ("prefix"): the contributor passes its local
  // id. A duplicate throws naming both plugins; uninstall removes the entries.
  const types = createOwnedRegistry<RegisteredArtifactType>({
    name: "automation.artifactType",
    idMode: "prefix",
  });

  return {
    register<T>(
      definition: ArtifactTypeDefinition<T>,
      pluginMetadata: PluginMetadata,
    ): void {
      const qualifiedId = `${pluginMetadata.pluginId}.${definition.id}`;
      const jsonSchema = toJsonSchema(definition.schema.schema);
      // An artifact is read as `artifacts.<actionId>.<name>.<field>` and
      // stored as a JSON object, and the engine validates every produced
      // artifact against this schema before recording it. A non-object
      // schema (`z.unknown()`, a scalar) would make that check meaningless,
      // so it fails boot rather than silently accepting anything.
      if (jsonSchema.type !== "object") {
        throw new Error(
          `Artifact type ${qualifiedId} must declare a zod object schema (z.object(...)); got JSON schema type ${JSON.stringify(jsonSchema.type ?? "unknown")}.`,
        );
      }

      const registered: RegisteredArtifactType<T> = {
        ...definition,
        qualifiedId,
        ownerPluginId: pluginMetadata.pluginId,
        jsonSchema,
      };

      types.register({
        owner: pluginMetadata,
        definition: registered as RegisteredArtifactType,
      });
    },

    getArtifactTypes(): RegisteredArtifactType[] {
      return types.list();
    },

    getArtifactType(qualifiedId: string): RegisteredArtifactType | undefined {
      return types.get(qualifiedId);
    },

    hasArtifactType(qualifiedId: string): boolean {
      return types.has(qualifiedId);
    },
  };
}
