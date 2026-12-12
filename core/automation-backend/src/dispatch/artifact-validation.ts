import type { ArtifactTypeRegistry } from "../artifact-type-registry";

/**
 * Outcome of checking an action's produced artifact against its declared type.
 * `data` is the payload exactly as the action returned it (validation is a
 * check, not a transform, so a field the schema does not declare still reaches
 * templates that already read it).
 */
export type ProducedArtifactCheck =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

/**
 * Validate the artifact an action returned against the zod schema of the
 * artifact type it declares in `produces`, BEFORE it is recorded or exposed as
 * `artifacts.<id>.<name>`.
 *
 * A failure means the ACTION is wrong (it produced something its own declared
 * type rejects), so the step fails with an error naming the type and every zod
 * issue. An undeclared type fails too: without a registered schema nothing can
 * be validated, and silently skipping the check is exactly the bug this exists
 * to prevent.
 */
export function checkProducedArtifact({
  artifactTypes,
  actionId,
  artifactType,
  data,
}: {
  artifactTypes: Pick<ArtifactTypeRegistry, "getArtifactType">;
  /** The provider action id (`plugin.action`), for the error message. */
  actionId: string;
  /** The qualified artifact type the action declares in `produces`. */
  artifactType: string;
  data: unknown;
}): ProducedArtifactCheck {
  const registered = artifactTypes.getArtifactType(artifactType);
  if (!registered) {
    return {
      ok: false,
      error: `Action "${actionId}" produces artifact type "${artifactType}", which is not registered. The owning plugin must register it through automationArtifactTypeExtensionPoint.`,
    };
  }
  // A plain zod object schema (not a `Versioned`): artifacts are produced
  // fresh by the action, never migrated from a stored version.
  const { schema } = registered;
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => {
        const path = issue.path.map(String).join(".");
        return path ? `${path}: ${issue.message}` : issue.message;
      })
      .join("; ");
    return {
      ok: false,
      error: `Action "${actionId}" produced a "${artifactType}" artifact that its type rejects: ${issues}`,
    };
  }
  // The type's schema is an object schema (enforced at registration), so a
  // value that passed it is a plain object.
  return { ok: true, data: data as Record<string, unknown> };
}
