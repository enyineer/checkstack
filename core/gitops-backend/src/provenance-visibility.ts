import { and, eq, notLike, or, sql, type SQL } from "drizzle-orm";
import {
  CLAIM_ENTITY_ID_PREFIX,
  hasObjectId,
} from "./sync/provenance-event.logic";
import {
  readScopeSql,
  resolveCallerReadScope,
  type RpcContext,
} from "@checkstack/backend-api";
import {
  isRuleGranted,
  readScopeAllows,
  type AccessRule,
  type ReadScope,
} from "@checkstack/common";
import {
  gitopsAccess,
  parseQualifiedKindName,
  qualifiedKindName,
} from "@checkstack/gitops-common";
import * as schema from "./schema";

/**
 * Which provenance rows a caller may see.
 *
 * Provenance names the managed object (its id and name), the repository and
 * file it comes from, and its sync errors, so a row is shown only to a caller
 * who can READ that object: the kind's `readAccess` rule, globally or through a
 * team grant. Holders of `gitops.provider.read` (the GitOps admin page) and
 * trusted services see every row. A kind that declares no `readAccess`, and a
 * `pending-` placeholder row (no object exists yet), are visible only to them:
 * the filter fails closed.
 *
 * The decision is handler-enforced (it spans several resource types, so no
 * single `listFilter` rule can express it); `provenance-visibility.test.ts`
 * pins it per principal kind.
 */
export type ProvenanceVisibility =
  | { readonly mode: "full" }
  | {
      readonly mode: "scoped";
      /** By `qualifiedKindName`: a same-named kind elsewhere is another kind. */
      readonly byKind: ReadonlyMap<string, ReadScope>;
    };

const PENDING_PREFIX = "pending-";

/** Whether one provenance row is visible (pure). */
export function isProvenanceRowVisible({
  visibility,
  row,
}: {
  visibility: ProvenanceVisibility;
  row: { namespace: string; kind: string; entityId: string };
}): boolean {
  if (visibility.mode === "full") return true;
  // A placeholder or a claim names no object yet: admins only.
  if (!hasObjectId(row.entityId)) return false;
  const scope = visibility.byKind.get(qualifiedKindName(row));
  return scope !== undefined && readScopeAllows({ scope, id: row.entityId });
}

/** The visible subset of `entityIds` of one kind, in input order (pure). */
export function filterVisibleEntityIds({
  visibility,
  namespace,
  kind,
  entityIds,
}: {
  visibility: ProvenanceVisibility;
  namespace: string;
  kind: string;
  entityIds: readonly string[];
}): string[] {
  return entityIds.filter((entityId) =>
    isProvenanceRowVisible({ visibility, row: { namespace, kind, entityId } }),
  );
}

/**
 * The visibility as a drizzle predicate over the provenance table, so list
 * queries filter BEFORE limit/offset and totals count only visible rows.
 * `undefined` means unrestricted.
 */
export function provenanceVisibilitySql({
  visibility,
}: {
  visibility: ProvenanceVisibility;
}): SQL | undefined {
  if (visibility.mode === "full") return undefined;
  const perKind: SQL[] = [];
  for (const [qualified, scope] of visibility.byKind) {
    const scoped = readScopeSql({ scope, column: schema.provenance.entityId });
    const { namespace, kind } = parseQualifiedKindName(qualified);
    const clause = and(
      eq(schema.provenance.namespace, namespace),
      eq(schema.provenance.kind, kind),
      scoped,
    );
    if (clause) perKind.push(clause);
  }
  if (perKind.length === 0) return sql`false`;
  return and(
    notLike(schema.provenance.entityId, `${PENDING_PREFIX}%`),
    notLike(schema.provenance.entityId, `${CLAIM_ENTITY_ID_PREFIX}%`),
    or(...perKind),
  );
}

/**
 * Resolve the caller's visibility. `kinds` limits the kinds resolved (a query
 * filtered to one kind needs only that kind's scope).
 */
export async function resolveProvenanceVisibility({
  context,
  readRules,
  kinds,
}: {
  context: Pick<RpcContext, "auth" | "user">;
  /** `readAccess` of every registered kind that declares one, by `qualifiedKindName`. */
  readRules: ReadonlyMap<string, AccessRule>;
  kinds?: readonly string[];
}): Promise<ProvenanceVisibility> {
  if (await holdsProviderRead({ context })) return { mode: "full" };
  const byKind = new Map<string, ReadScope>();
  const wanted = kinds ?? [...readRules.keys()];
  for (const kind of wanted) {
    const rule = readRules.get(kind);
    // No declared read rule: fail closed (not added => not visible).
    if (!rule) continue;
    byKind.set(kind, await resolveCallerReadScope({ context, rule }));
  }
  return { mode: "scoped", byKind };
}

async function holdsProviderRead({
  context,
}: {
  context: Pick<RpcContext, "auth" | "user">;
}): Promise<boolean> {
  const user = context.user;
  if (user?.type === "service") return true;
  let granted: string[];
  if (user) {
    granted = user.accessRules ?? [];
  } else {
    try {
      granted = await context.auth.getAnonymousAccessRules();
    } catch {
      // Fail closed: an anonymous caller whose rules cannot be read is scoped.
      granted = [];
    }
  }
  return isRuleGranted({
    granted,
    rule: gitopsAccess.provider.read.qualifiedId,
  });
}
