import type { EntityEnvelope, KindSpecIssue } from "@checkstack/gitops-common";
import { extractErrorMessage } from "@checkstack/common";
import type { InternalEntityKindRegistry } from "../kind-registry";

/** A semantic issue with the full path (`spec.` prefixed). */
export interface SemanticIssue {
  path: string;
  message: string;
  fix?: string;
}

function qualify({
  prefix,
  issue,
}: {
  prefix: string;
  issue: KindSpecIssue;
}): SemanticIssue {
  const relative = issue.path ?? "";
  const path =
    relative === ""
      ? prefix
      : relative.startsWith("[")
        ? `${prefix}${relative}`
        : `${prefix}.${relative}`;
  return { path, message: issue.message, fix: issue.fix };
}

/**
 * Run the read-only semantic checks a kind (and its extensions) declares, on a
 * spec that already passed the schema. The reconciler calls this before
 * `reconcile` and the manifest validator calls it too, so a sync and a
 * validation can never disagree. A check that throws is reported as an issue.
 */
export async function runKindValidation({
  kindRegistry,
  entity,
  existingEntityId,
}: {
  kindRegistry: InternalEntityKindRegistry;
  entity: EntityEnvelope;
  /** Platform id of the object the manifest already manages, if any. */
  existingEntityId?: string;
}): Promise<SemanticIssue[]> {
  const issues: SemanticIssue[] = [];
  const definition = kindRegistry.getKind({
    apiVersion: entity.apiVersion,
    kind: entity.kind,
  });
  if (!definition) return issues;

  if (definition.validate) {
    try {
      const found = await definition.validate({
        entity: entity as EntityEnvelope & { spec: never },
        existingEntityId,
      });
      for (const issue of found) issues.push(qualify({ prefix: "spec", issue }));
    } catch (error) {
      issues.push({
        path: "spec",
        message: `Validation of ${entity.kind} failed: ${extractErrorMessage(error, "unknown error")}`,
      });
    }
  }

  const spec = (entity.spec ?? {}) as Record<string, unknown>;
  for (const extension of kindRegistry.getExtensions({
    apiVersion: entity.apiVersion,
    kind: entity.kind,
  })) {
    const extensionSpec = spec[extension.namespace];
    if (extensionSpec === undefined || !extension.validate) continue;
    try {
      const found = await extension.validate({
        entity,
        extensionSpec,
        existingEntityId,
      });
      for (const issue of found) {
        issues.push(
          qualify({ prefix: `spec.${extension.namespace}`, issue }),
        );
      }
    } catch (error) {
      issues.push({
        path: `spec.${extension.namespace}`,
        message: `Validation of ${extension.namespace} failed: ${extractErrorMessage(error, "unknown error")}`,
      });
    }
  }
  return issues;
}
