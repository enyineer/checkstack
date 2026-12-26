import type { AuthService, AuthUser } from "@checkstack/backend-api";
import {
  EMPTY_READ_SCOPE,
  isRuleGranted,
  UNRESTRICTED_READ_SCOPE,
  type ReadScope,
  type ResourceType,
} from "@checkstack/common";
import {
  gateResourceTypes,
  gateRules,
  type ProblemGate,
  type ProblemGateFacts,
} from "@checkstack/problems-common";

/**
 * Resolve the caller's gate facts ONCE per request: the rules they hold and
 * the read scope of each distinct resource type the given gates name (one
 * `resolveReadScope` per type, reused across kinds). Fails CLOSED: a scope
 * that cannot be resolved is empty.
 */
export async function resolveGateFacts({
  auth,
  user,
  gates,
}: {
  auth: Pick<AuthService, "resolveReadScope">;
  user: AuthUser | undefined;
  gates: readonly ProblemGate[];
}): Promise<ProblemGateFacts> {
  if (user?.type === "service") {
    return {
      isService: true,
      hasRule: () => true,
      scopeOf: () => UNRESTRICTED_READ_SCOPE,
    };
  }
  const granted = user?.accessRules ?? [];
  const types = new Map<string, { type: ResourceType; ruleIds: Set<string> }>();
  for (const gate of gates) {
    collectResourceGates({ gate, into: types });
  }
  const scopes = new Map<string, ReadScope>();
  await Promise.all(
    [...types.values()].map(async ({ type, ruleIds }) => {
      if (!user) {
        scopes.set(type, EMPTY_READ_SCOPE);
        return;
      }
      const hasGlobalAccess = [...ruleIds].some((rule) => isRuleGranted({ granted, rule }));
      try {
        scopes.set(
          type,
          await auth.resolveReadScope({
            userId: user.id,
            userType: user.type,
            objectType: type,
            action: "read",
            hasGlobalAccess,
          }),
        );
      } catch {
        // SECURITY: fail closed.
        scopes.set(type, EMPTY_READ_SCOPE);
      }
    }),
  );
  return {
    isService: false,
    hasRule: (rule) => user !== undefined && isRuleGranted({ granted, rule: rule.qualifiedId }),
    scopeOf: (type) => scopes.get(type) ?? EMPTY_READ_SCOPE,
  };
}

function collectResourceGates({
  gate,
  into,
}: {
  gate: ProblemGate;
  into: Map<string, { type: ResourceType; ruleIds: Set<string> }>;
}): void {
  if ("all" in gate) {
    for (const sub of gate.all) collectResourceGates({ gate: sub, into });
    return;
  }
  if (gate.by !== "resource") return;
  const entry = into.get(gate.resourceType) ?? { type: gate.resourceType, ruleIds: new Set() };
  entry.ruleIds.add(gate.rule.qualifiedId);
  into.set(gate.resourceType, entry);
}

/** Every rule and resource type a set of gates names (boot guard input). */
export function gateRequirements({ gates }: { gates: readonly ProblemGate[] }) {
  return {
    ruleIds: [...new Set(gates.flatMap((gate) => gateRules({ gate }).map((r) => r.qualifiedId)))],
    resourceTypes: [...new Set(gates.flatMap((gate) => gateResourceTypes({ gate })))],
  };
}
