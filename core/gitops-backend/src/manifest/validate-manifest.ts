import type { z } from "zod";
import { hasObjectId } from "../sync/provenance-event.logic";
import { extractErrorMessage, toJsonSchema } from "@checkstack/common";
import { collectSecretNames } from "@checkstack/secrets-common";
import {
  allowsDeprecatedSpelling,
  CHECKSTACK_API_VERSION,
  entityKeyOf,
  extractEntityRefsWithPaths,
  namespaceOf,
  normalizeApiVersion,
  qualifiedKindName,
  upgradeDeprecatedSpelling,
  type DeprecatedSpelling,
  type EntityEnvelope,
  type ManifestAction,
  type ManifestDocumentResult,
  type ManifestIssue,
  type ManifestValidationResult,
} from "@checkstack/gitops-common";
import type { InternalEntityKindRegistry } from "../kind-registry";
import { parseDocumentsDetailed } from "../sync/document-parser";
import {
  sortEntitiesByDependency,
  type CollectedEntity,
} from "../sync/sort-entities";
import { findUnknownFields, closestMatch } from "./unknown-fields";
import { runKindValidation } from "./kind-validation";
import { describeIssue, fixForIssue, formatIssuePath } from "./zod-issues";

/** The slice of a provenance row the validator needs. */
export interface ProvenanceFact {
  namespace: string;
  kind: string;
  /** Platform id of the managed object (`pending-...` until the first sync succeeds). */
  entityId: string;
  entityName: string;
  status: "synced" | "error" | "orphaned";
  lastSyncHash: string;
  providerId: string;
  repository: string;
  filePath: string;
  deprecatedSpellingAllowed: boolean;
}

/** An object GitOps stopped tracking, as far as the validator needs it. */
export interface DetachedFact {
  namespace: string;
  kind: string;
  entityName: string;
  deprecatedSpellingAllowed: boolean;
}

/** One object a manifest declares or references. */
export interface IdentityKey {
  namespace: string;
  kind: string;
  name: string;
}

export interface ValidateManifestParams {
  content: string;
  kindRegistry: InternalEntityKindRegistry;
  /** Provenance rows of the given objects (read-only). */
  lookupProvenance: (params: {
    keys: IdentityKey[];
  }) => Promise<ProvenanceFact[]>;
  /** Detached objects of the given identities (read-only). */
  lookupDetached: (params: { keys: IdentityKey[] }) => Promise<DetachedFact[]>;
  /** Whether a secret with this name exists (never returns the value). */
  secretExists: (params: { name: string }) => Promise<boolean>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const identityOf = (entity: EntityEnvelope): IdentityKey => ({
  namespace: namespaceOf(entity.apiVersion),
  kind: entity.kind,
  name: entity.metadata.name,
});

/** A document that parsed and passed the envelope check, before spec checks. */
interface Candidate {
  result: ManifestDocumentResult;
  entity: EntityEnvelope;
  contentHash: string;
  /** Places written the old way. */
  deprecations: DeprecatedSpelling[];
  lineOfPath: (path: ReadonlyArray<string | number>) => number | undefined;
  /** The spec passed the schema, so the kind's semantic checks can run. */
  specValid: boolean;
}

/** `spec.items[0].name` becomes `["spec","items",0,"name"]`. */
function segmentsOfPath(path: string): Array<string | number> {
  return path
    .replaceAll(/\[(\d+)\]/g, ".$1")
    .split(".")
    .filter((part) => part !== "")
    .map((part) => (/^\d+$/.test(part) ? Number(part) : part));
}

function issue(params: Omit<ManifestIssue, "severity"> & {
  severity?: ManifestIssue["severity"];
}): ManifestIssue {
  return { severity: "error", ...params };
}

/** First line of a path that the YAML knows, walking up to a parent otherwise. */
function lineFor({
  lineOfPath,
  path,
  fallback,
}: {
  lineOfPath: (path: ReadonlyArray<string | number>) => number | undefined;
  path: ReadonlyArray<string | number>;
  fallback: number;
}): number {
  for (let length = path.length; length > 0; length--) {
    const line = lineOfPath(path.slice(0, length));
    if (line !== undefined) return line;
  }
  return fallback;
}

/**
 * Validate manifest text with the rules a real sync applies, and report EVERY
 * problem at once. Read-only: provenance and secrets are only read, nothing is
 * written. Each document is checked for: YAML syntax, the envelope, a known
 * kind and apiVersion, the merged `spec` schema (own fields plus extension
 * namespaces), secret templates, references, and duplicates; then the valid
 * documents are ordered by dependency exactly as a sync orders them.
 */
export async function validateManifest(
  params: ValidateManifestParams,
): Promise<ManifestValidationResult> {
  const { content, kindRegistry, lookupProvenance, lookupDetached, secretExists } =
    params;
  const globalIssues: ManifestIssue[] = [];
  const documents: ManifestDocumentResult[] = [];
  const candidates: Candidate[] = [];

  const parsed = parseDocumentsDetailed({ content });
  if (parsed.fatalError !== undefined) {
    globalIssues.push(
      issue({ code: "yaml-syntax", path: "", message: parsed.fatalError }),
    );
  }

  const registeredKinds = kindRegistry
    .getKinds()
    .map((definition) =>
      qualifiedKindName({
        namespace: namespaceOf(definition.apiVersion),
        kind: definition.kind,
      }),
    );
  const isCheckstackKind = (kind: string) =>
    kindRegistry.getKind({ apiVersion: CHECKSTACK_API_VERSION, kind }) !== undefined;
  const seen = new Map<string, number>();

  for (const doc of parsed.documents) {
    if (doc.empty) continue;
    const result: ManifestDocumentResult = {
      index: doc.documentIndex,
      line: doc.line,
      valid: true,
      action: "none",
      references: [],
      secrets: [],
      issues: [],
    };
    documents.push(result);

    if (doc.yamlErrors.length > 0) {
      for (const error of doc.yamlErrors) {
        result.issues.push(
          issue({
            code: "yaml-syntax",
            path: "",
            message: error.message,
            fix: "Fix the YAML syntax (indentation, quotes, a missing colon).",
            line: error.line ?? doc.line,
          }),
        );
      }
      result.valid = false;
      continue;
    }

    const rawRecord =
      typeof doc.raw === "object" && doc.raw !== null && !Array.isArray(doc.raw)
        ? (doc.raw as Record<string, unknown>)
        : undefined;
    if (rawRecord) {
      if (typeof rawRecord.apiVersion === "string")
        result.apiVersion = normalizeApiVersion(rawRecord.apiVersion);
      if (typeof rawRecord.kind === "string") result.kind = rawRecord.kind;
      const metadata = rawRecord.metadata;
      if (
        typeof metadata === "object" &&
        metadata !== null &&
        typeof (metadata as Record<string, unknown>).name === "string"
      ) {
        result.name = (metadata as Record<string, unknown>).name as string;
      }
    }

    if (doc.envelope === undefined) continue;
    if (!doc.envelope.success) {
      for (const zodIssue of doc.envelope.issues) {
        result.issues.push(
          issue({
            code: "envelope-invalid",
            path: formatIssuePath(zodIssue.path),
            message: describeIssue(zodIssue),
            fix: fixForIssue(zodIssue),
            line: lineFor({
              lineOfPath: doc.lineOfPath,
              path: zodIssue.path as Array<string | number>,
              fallback: doc.line,
            }),
          }),
        );
      }
      if (rawRecord === undefined) {
        result.issues.push(
          issue({
            code: "not-a-mapping",
            path: "",
            message: "The document is not a mapping of fields.",
            fix: "Start the document with apiVersion, kind, metadata and spec.",
            line: doc.line,
          }),
        );
      }
      result.valid = false;
      continue;
    }

    // The old spelling is read first, so every check below (and the kinds') sees
    // the current form. Whether it is accepted is decided with the provenance.
    const { entity, deprecations } = upgradeDeprecatedSpelling({
      entity: doc.envelope.entity,
      isCheckstackKind,
    });
    result.apiVersion = entity.apiVersion;
    result.kind = entity.kind;
    result.name = entity.metadata.name;

    const kindName = qualifiedKindName(identityOf(entity));
    const documentKey = entityKeyOf(identityOf(entity));
    const firstSeenAt = seen.get(documentKey);
    if (firstSeenAt === undefined) {
      seen.set(documentKey, doc.documentIndex);
    } else {
      result.issues.push(
        issue({
          code: "duplicate-document",
          path: "metadata.name",
          message: `${kindName} "${entity.metadata.name}" is already defined by document ${firstSeenAt + 1} of this text.`,
          fix: "Give each object of a kind its own metadata.name, or delete the duplicate.",
          line: lineFor({
            lineOfPath: doc.lineOfPath,
            path: ["metadata", "name"],
            fallback: doc.line,
          }),
        }),
      );
    }

    const kindDefinition = kindRegistry.getKind({
      apiVersion: entity.apiVersion,
      kind: entity.kind,
    });
    if (!kindDefinition) {
      // The same kind name in the same namespace, in another version. Without
      // one, a same-named kind elsewhere is the likely intent.
      const sameName = kindRegistry
        .getKinds()
        .filter((definition) => definition.kind === entity.kind);
      const otherVersion =
        sameName.find(
          (definition) =>
            namespaceOf(definition.apiVersion) === namespaceOf(entity.apiVersion),
        ) ?? sameName[0];
      if (otherVersion) {
        result.issues.push(
          issue({
            code: "unsupported-api-version",
            path: "apiVersion",
            message: `Kind ${entity.kind} is not available in ${entity.apiVersion}.`,
            fix: `Use apiVersion: ${otherVersion.apiVersion}.`,
            line: lineFor({ lineOfPath: doc.lineOfPath, path: ["apiVersion"], fallback: doc.line }),
          }),
        );
      } else {
        const suggestion = closestMatch({
          word: entity.kind,
          candidates: registeredKinds,
        });
        result.issues.push(
          issue({
            code: "unknown-kind",
            path: "kind",
            message: `Unknown kind "${kindName}".`,
            fix:
              (suggestion ? `Did you mean ${suggestion}? ` : "") +
              `Registered kinds: ${registeredKinds.toSorted().join(", ")}.`,
            line: lineFor({ lineOfPath: doc.lineOfPath, path: ["kind"], fallback: doc.line }),
          }),
        );
      }
      result.valid = false;
      continue;
    }

    // Spec against the merged schema (own fields + every extension namespace).
    const mergedSchema = kindRegistry.getMergedSpecSchema({
      apiVersion: entity.apiVersion,
      kind: entity.kind,
    });
    const specResult = mergedSchema.safeParse(entity.spec);
    if (!specResult.success) {
      for (const zodIssue of specResult.error.issues) {
        const path = ["spec", ...zodIssue.path] as Array<string | number>;
        result.issues.push(
          issue({
            code: "spec-invalid",
            path: formatIssuePath(path),
            message: describeIssue(zodIssue),
            fix:
              fixForIssue(zodIssue) ??
              (entity.spec === undefined ? "Add a spec section (spec: {} when the kind has no required fields)." : undefined),
            line: lineFor({ lineOfPath: doc.lineOfPath, path, fallback: doc.line }),
          }),
        );
      }
    }

    // Fields the schema does not know are silently dropped by a sync.
    const jsonSchema = toJsonSchema(mergedSchema as z.ZodTypeAny);
    for (const unknown of findUnknownFields({
      schema: jsonSchema,
      value: entity.spec,
      basePath: "spec",
    })) {
      result.issues.push(
        issue({
          severity: "warning",
          code: "unknown-field",
          path: unknown.path,
          message: `"${unknown.key}" is not a field of ${entity.kind}; a sync ignores it.`,
          fix: unknown.suggestion
            ? `Did you mean "${unknown.suggestion}"?`
            : `Known fields here: ${unknown.known.join(", ")}.`,
          line: lineFor({
            lineOfPath: doc.lineOfPath,
            path: segmentsOfPath(unknown.path),
            fallback: doc.line,
          }),
        }),
      );
    }

    // Secrets: never allowed in metadata; every referenced name must exist.
    const metadataSecrets = collectSecretNames({ value: entity.metadata });
    if (metadataSecrets.length > 0) {
      result.issues.push(
        issue({
          code: "secret-in-metadata",
          path: "metadata",
          message: `Secret templates are not allowed in metadata (found: ${metadataSecrets.join(", ")}).`,
          fix: "Reference secrets only inside spec, in fields the schema marks as secret.",
          line: lineFor({ lineOfPath: doc.lineOfPath, path: ["metadata"], fallback: doc.line }),
        }),
      );
    }
    const secretNames = collectSecretNames({ value: entity.spec });
    for (const name of secretNames) {
      const exists = await secretExists({ name });
      result.secrets.push({ name, exists });
      if (!exists) {
        result.issues.push(
          issue({
            code: "secret-missing",
            path: "spec",
            message: `Secret "${name}" does not exist.`,
            fix: "Create it on Settings > Secrets, or correct the name in the ${{ secrets.NAME }} template.",
            line: doc.line,
          }),
        );
      }
    }

    // References (resolved after every document is known).
    result.references = extractEntityRefsWithPaths({
      value: entity.spec,
      basePath: "spec",
    }).map((ref) => ({ ...ref, resolution: "missing" as const }));

    result.valid = result.issues.every((i) => i.severity !== "error");
    candidates.push({
      result,
      entity,
      contentHash: doc.contentHash,
      deprecations,
      lineOfPath: doc.lineOfPath,
      specValid: specResult.success,
    });
  }

  // ─── Cross-document checks ───────────────────────────────────────────────

  const refIdentity = (ref: {
    apiVersion: string;
    kind: string;
    name: string;
  }): IdentityKey => ({
    namespace: namespaceOf(ref.apiVersion),
    kind: ref.kind,
    name: ref.name,
  });

  const inManifest = new Set(
    candidates.map((c) => entityKeyOf(identityOf(c.entity))),
  );
  const wanted = new Map<string, IdentityKey>();
  for (const candidate of candidates) {
    for (const identity of [
      identityOf(candidate.entity),
      ...candidate.result.references.map((ref) => refIdentity(ref)),
    ]) {
      wanted.set(entityKeyOf(identity), identity);
    }
  }
  const keys = [...wanted.values()];
  const facts = await lookupProvenance({ keys });
  const factByKey = new Map<string, ProvenanceFact>();
  // The row that tracks an object stands for it; a conflict or failed-create
  // row only when there is no other.
  for (const fact of facts.toSorted(
    (a, b) => Number(hasObjectId(b.entityId)) - Number(hasObjectId(a.entityId)),
  )) {
    const factKey = entityKeyOf({ ...fact, name: fact.entityName });
    if (!factByKey.has(factKey)) factByKey.set(factKey, fact);
  }
  const detachedByKey = new Map<string, DetachedFact>();
  for (const fact of await lookupDetached({ keys })) {
    const factKey = entityKeyOf({ ...fact, name: fact.entityName });
    if (!detachedByKey.get(factKey)?.deprecatedSpellingAllowed) {
      detachedByKey.set(factKey, fact);
    }
  }

  for (const candidate of candidates) {
    const { result, entity, contentHash, lineOfPath, deprecations } = candidate;
    const identityKey = entityKeyOf(identityOf(entity));
    const existing = factByKey.get(identityKey);

    // The same rule a sync applies to the old spelling.
    const allowed = allowsDeprecatedSpelling({
      row: existing && {
        deprecatedSpellingAllowed: existing.deprecatedSpellingAllowed,
        tracksObject: hasObjectId(existing.entityId),
      },
      detached: detachedByKey.get(identityKey),
    });
    for (const { path, fix } of deprecations) {
      result.issues.push(
        issue({
          severity: allowed ? "warning" : "error",
          code: "deprecated-spelling",
          path,
          message: allowed
            ? "Deprecated spelling. It still works here because this object existed before the upgrade."
            : "Deprecated spelling, which is not accepted for new files.",
          fix: `${fix.charAt(0).toUpperCase()}${fix.slice(1)}.`,
          line: lineFor({
            lineOfPath,
            path: segmentsOfPath(path),
            fallback: result.line,
          }),
        }),
      );
    }

    // Semantic checks the kind declares (strategy exists, config valid, ...):
    // only meaningful on a schema-valid spec, and the very same ones a sync runs.
    // Run them on an invalid spec too (as long as it is an object), so a typo in
    // the strategy is reported together with the missing fields, not after the
    // user fixed those. Findings the schema already reported are not repeated.
    if (candidate.specValid || isPlainObject(entity.spec)) {
      const alreadyReported = new Set(result.issues.map((found) => found.path));
      const semanticIssues = await runKindValidation({
        kindRegistry,
        entity,
        existingEntityId:
          existing && hasObjectId(existing.entityId)
            ? existing.entityId
            : undefined,
      });
      for (const semantic of semanticIssues) {
        if (alreadyReported.has(semantic.path)) continue;
        result.issues.push(
          issue({
            code: "spec-semantic",
            path: semantic.path,
            message: semantic.message,
            fix: semantic.fix,
            line: lineFor({
              lineOfPath,
              path: segmentsOfPath(semantic.path),
              fallback: result.line,
            }),
          }),
        );
      }
    }
    let action: ManifestAction;
    if (!existing) {
      action = "create";
    } else if (existing.status === "synced" && existing.lastSyncHash === contentHash) {
      action = "unchanged";
    } else {
      action = "update";
    }
    if (existing) {
      result.owner = {
        providerId: existing.providerId,
        repository: existing.repository,
        filePath: existing.filePath,
      };
    }

    for (const ref of result.references) {
      const refKey = entityKeyOf(refIdentity(ref));
      const refName = qualifiedKindName(refIdentity(ref));
      const synced = factByKey.get(refKey)?.status === "synced";
      if (inManifest.has(refKey)) ref.resolution = "manifest";
      else if (synced) ref.resolution = "synced";
      else {
        ref.resolution = "missing";
        result.issues.push(
          issue({
            code: "reference-unresolved",
            path: ref.path,
            message: `${refName} "${ref.name}" is neither defined in this text nor synced from a repository yet.`,
            fix: `Add a ${refName} named "${ref.name}" to this or another synced file, or correct the reference. A sync retries until it exists.`,
            line: lineFor({
              lineOfPath,
              path: segmentsOfPath(ref.path),
              fallback: result.line,
            }),
          }),
        );
      }
    }
    result.valid = result.issues.every((i) => i.severity !== "error");
    result.action = result.valid ? action : "none";
  }

  // ─── Apply order ─────────────────────────────────────────────────────────

  let applyOrder: ManifestValidationResult["applyOrder"] = [];
  const validEntities: CollectedEntity[] = candidates
    .filter((c) => c.result.valid)
    .map((c) => ({
      entity: c.entity,
      contentHash: c.contentHash,
      file: { repository: "", filePath: "", content: "", branch: "" },
    }));
  try {
    applyOrder = sortEntitiesByDependency({ entities: validEntities }).map(
      ({ entity }) => ({
        apiVersion: entity.apiVersion,
        kind: entity.kind,
        name: entity.metadata.name,
      }),
    );
  } catch (error) {
    globalIssues.push(
      issue({
        code: "dependency-cycle",
        path: "",
        message: extractErrorMessage(error),
        fix: "Break the cycle: remove one of the references between these objects. A sync applies none of them until then.",
      }),
    );
  }

  // Documents that are invalid in any way are not valid for the summary.
  const summary = {
    documents: documents.length,
    create: documents.filter((d) => d.action === "create").length,
    update: documents.filter((d) => d.action === "update").length,
    unchanged: documents.filter((d) => d.action === "unchanged").length,
    invalid: documents.filter((d) => !d.valid).length,
    warnings:
      documents.reduce(
        (count, d) => count + d.issues.filter((i) => i.severity === "warning").length,
        0,
      ) + globalIssues.filter((i) => i.severity === "warning").length,
  };
  const noDocuments = documents.length === 0 && globalIssues.length === 0;
  if (noDocuments) {
    globalIssues.push(
      issue({
        code: "empty",
        path: "",
        message: "The text contains no document.",
        fix: "Paste a manifest that starts with apiVersion, kind, metadata and spec.",
      }),
    );
  }

  return {
    valid:
      summary.invalid === 0 &&
      globalIssues.every((i) => i.severity !== "error"),
    documents,
    issues: globalIssues,
    applyOrder,
    summary,
  };
}
