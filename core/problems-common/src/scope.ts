import {
  readScopeAllows,
  isEmptyReadScope,
  EMPTY_READ_SCOPE,
  type AccessRule,
  type ReadScope,
  type ResourceType,
} from "@checkstack/common";
import type { ProblemGate, ProblemKey } from "./kind";

/**
 * What a caller is, for evaluating problem gates. Resolved ONCE per request:
 * the rules the caller holds and the read scope of every resource type any
 * registered gate names (`resolveReadScope` per distinct type).
 */
export interface ProblemGateFacts {
  /** Service principals read every problem. */
  isService: boolean;
  hasRule(rule: AccessRule): boolean;
  /** The caller's read scope over a resource type (from `resolveReadScope`). */
  scopeOf(resourceType: ResourceType): ReadScope;
}

/**
 * What a gate admits: no problem at all, or every gate id inside EVERY listed
 * scope (an empty list admits every gate id).
 */
export type GateAdmission = { kind: "none" } | { kind: "scopes"; scopes: ReadScope[] };

const ADMIT_ALL: GateAdmission = { kind: "scopes", scopes: [] };
const ADMIT_NONE: GateAdmission = { kind: "none" };

/** Evaluate one gate against the caller. Pure. */
export function evaluateProblemGate({
  gate,
  facts,
}: {
  gate: ProblemGate;
  facts: ProblemGateFacts;
}): GateAdmission {
  if (facts.isService) return ADMIT_ALL;
  if ("all" in gate) {
    const scopes: ReadScope[] = [];
    for (const sub of gate.all) {
      const admission = evaluateProblemGate({ gate: sub, facts });
      if (admission.kind === "none") return ADMIT_NONE;
      scopes.push(...admission.scopes);
    }
    return { kind: "scopes", scopes };
  }
  if (gate.by === "rule") {
    return facts.hasRule(gate.rule) ? ADMIT_ALL : ADMIT_NONE;
  }
  // `resource`: the read scope already folds in the global rule (all but the
  // team-private objects) or, without it, the caller's team grants.
  const scope = facts.scopeOf(gate.resourceType);
  if (isEmptyReadScope({ scope })) return ADMIT_NONE;
  return { kind: "scopes", scopes: [scope] };
}

/** Whether an admission lets one gate id through. */
export function admissionAllows({
  admission,
  gateId,
}: {
  admission: GateAdmission;
  gateId: string;
}): boolean {
  if (admission.kind === "none") return false;
  return admission.scopes.every((scope) => readScopeAllows({ scope, id: gateId }));
}

/** One clause of the per-kind list predicate: these kinds, gate ids inside these scopes. */
export interface ProblemScopeClause {
  kindIds: string[];
  scopes: ReadScope[];
}

/**
 * The list predicate, built PER KIND (never per gate type): one clause per
 * readable kind, kinds the caller cannot read are left out entirely. Kinds
 * whose admission is identical share one clause. An empty result means the
 * caller can read no problem at all.
 *
 * The backend turns it into
 * `(kind_id = ANY(:kinds) AND gate_id <scope> ...) OR ...`.
 */
export function buildProblemScopeClauses({
  kinds,
  facts,
}: {
  kinds: ReadonlyArray<{ id: string; gate: ProblemGate }>;
  facts: ProblemGateFacts;
}): ProblemScopeClause[] {
  const byAdmission = new Map<string, ProblemScopeClause>();
  for (const kind of kinds) {
    const admission = evaluateProblemGate({ gate: kind.gate, facts });
    if (admission.kind === "none") continue;
    const signature = JSON.stringify(admission.scopes);
    const existing = byAdmission.get(signature);
    if (existing) existing.kindIds.push(kind.id);
    else byAdmission.set(signature, { kindIds: [kind.id], scopes: admission.scopes });
  }
  return [...byAdmission.values()];
}

/** In-memory evaluation of the clauses for one row (tests, single reads). */
export function scopeClausesAllow({
  clauses,
  row,
}: {
  clauses: readonly ProblemScopeClause[];
  row: { kindId: string; gateId: string };
}): boolean {
  return clauses.some(
    (clause) =>
      clause.kindIds.includes(row.kindId) &&
      clause.scopes.every((scope) => readScopeAllows({ scope, id: row.gateId })),
  );
}

/**
 * Whether the caller may read one referenced object (a link's other side).
 * The ONE check behind "the incident link on a problem is shown only to
 * incident readers" and "linked problems on an incident are filtered by each
 * kind's gate".
 */
export function canReadRef({
  gate,
  gateId,
  facts,
}: {
  gate: ProblemGate;
  gateId: string;
  facts: ProblemGateFacts;
}): boolean {
  return admissionAllows({ admission: evaluateProblemGate({ gate, facts }), gateId });
}

/**
 * Facts for a caller described by hand: the global rules it holds and its read
 * scope per resource type (a type not listed reads nothing). For per-kind
 * read-leak tests in the owning plugin:
 *
 * ```ts
 * const facts = staticGateFacts({ rules: [catalogAccess.system.read] });
 * expect(canReadProblemOfKind({ kind: queueLagProblem, key: { scope: "platform" }, facts })).toBe(false);
 * ```
 */
export function staticGateFacts({
  isService = false,
  rules = [],
  scopes = [],
}: {
  isService?: boolean;
  rules?: readonly AccessRule[];
  scopes?: ReadonlyArray<{ resourceType: ResourceType; scope: ReadScope }>;
}): ProblemGateFacts {
  const held = new Set(rules.map((rule) => rule.qualifiedId));
  return {
    isService,
    hasRule: (rule) => held.has(rule.qualifiedId),
    scopeOf: (resourceType) =>
      scopes.find((entry) => entry.resourceType === resourceType)?.scope ?? EMPTY_READ_SCOPE,
  };
}

/** Whether a caller (facts) may read the problem of `key` of `kind`. */
export function canReadProblemOfKind<TKey extends ProblemKey>({
  kind,
  key,
  facts,
}: {
  kind: { gate: ProblemGate; gateId: (key: TKey) => string };
  key: TKey;
  facts: ProblemGateFacts;
}): boolean {
  return canReadRef({ gate: kind.gate, gateId: kind.gateId(key), facts });
}
