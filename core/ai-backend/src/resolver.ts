import { isRuleGranted } from "@checkstack/common";
import {
  credentialCoversRule,
  isDelegatedCaller,
  type AuthUser,
} from "@checkstack/backend-api";
import type { AiTransport } from "@checkstack/ai-common";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import type { AiToolRegistry } from "./tool-registry";

/**
 * Resolves the subset of registered tools a principal may see / call.
 *
 * The predicate is intentionally IDENTICAL to the global-rule check
 * `autoAuthMiddleware` applies (rpc.ts:258-260): a tool is allowed iff EVERY
 * `requiredAccessRules` entry is satisfied by the principal's `accessRules`,
 * with the `"*"` admin escape. This guarantees the resolver can never surface a
 * tool the handler would then reject for a global rule, and — crucially — can
 * never WIDEN a principal: a scope-narrowed principal carries a smaller
 * `accessRules` set, and the intersection only ever shrinks the visible tools.
 *
 * Team reach is NOT pre-filtered here. Instance (team-scoped) rules are
 * enforced per-call handler-side via the existing S2S `check`,
 * so the resolver filters by the access-rule VOCABULARY only and the surfaced
 * tool set matches exactly what the principal could invoke in the UI.
 */
export interface AiToolResolver {
  /**
   * Async twin of {@link AiToolResolver.resolveTools} that ALSO offers a tool to
   * a caller who lacks the global rule but holds a team grant that authorizes
   * the procedure (the verdict the frontend's `useProcedureAccess` reaches).
   * Every production call site uses this one; the sync form is global-only.
   */
  resolveToolsAsync(
    principal: AuthUser,
    options?: { transport?: AiTransport },
  ): Promise<RegisteredAiTool[]>;
  /** Async twin of {@link AiToolResolver.isAllowed}, team-grant aware. */
  isAllowedAsync(args: {
    principal: AuthUser;
    tool: RegisteredAiTool;
    transport?: AiTransport;
  }): Promise<boolean>;
  /**
   * The tools `principal` may see. When `transport` is given, tools restricted
   * to other transports are filtered out.
   */
  resolveTools(
    principal: AuthUser,
    options?: { transport?: AiTransport },
  ): RegisteredAiTool[];
  /**
   * Whether `principal` may call `tool`. When `transport` is given, a tool
   * restricted to other transports is refused.
   */
  isAllowed(args: {
    principal: AuthUser;
    tool: RegisteredAiTool;
    transport?: AiTransport;
  }): boolean;
}

/**
 * Whether `tool` is offered over `transport`. A tool without a `transports`
 * restriction is offered everywhere.
 */
export function isToolOnTransport({
  tool,
  transport,
}: {
  tool: Pick<RegisteredAiTool, "transports">;
  transport: AiTransport;
}): boolean {
  return !tool.transports || tool.transports.includes(transport);
}

/**
 * Pure predicate mirroring the middleware's global-rule check. Exported so
 * tests can assert it equals `autoAuthMiddleware`'s behavior for an arbitrary
 * (rules, requiredAccessRules) matrix.
 */
export function principalSatisfiesRules({
  principalAccessRules,
  requiredAccessRules,
}: {
  principalAccessRules: readonly string[];
  requiredAccessRules: readonly string[];
}): boolean {
  return requiredAccessRules.every((rule) =>
    isRuleGranted({ granted: principalAccessRules, rule }),
  );
}

/**
 * Single-tool authorization gate. Services bypass the registry entirely (they
 * are trusted S2S callers and never drive the model); a service principal has
 * no access-rule set, so it is never granted a tool here.
 */
export function isToolAllowed({
  principal,
  tool,
  transport,
}: {
  principal: AuthUser;
  tool: RegisteredAiTool;
  transport?: AiTransport;
}): boolean {
  if (transport && !isToolOnTransport({ tool, transport })) return false;
  if (tool.interactiveOnly && isDelegatedCaller(principal)) return false;
  const principalAccessRules =
    "accessRules" in principal ? (principal.accessRules ?? []) : [];
  return principalSatisfiesRules({
    principalAccessRules,
    requiredAccessRules: tool.requiredAccessRules,
  });
}

/** Reads whether a caller holds a team grant of a resource type. */
export interface TeamGrantLookup {
  hasTypeGrant(args: {
    userId: string;
    userType: "user" | "application";
    objectType: string;
    action: "read" | "operate" | "manage";
  }): Promise<boolean>;
}

/**
 * Pure decision for a team-scopable tool: allowed when the only rule the caller
 * lacks globally is the tool's gate rule AND they hold the gating team grant (or
 * the gate's own rule globally, for a `parent` gate).
 */
export async function isAllowedByTeamGrant({
  principal,
  tool,
  hasTypeGrant,
}: {
  principal: AuthUser;
  tool: RegisteredAiTool;
  hasTypeGrant: (args: {
    objectType: string;
    action: "read" | "operate" | "manage";
  }) => Promise<boolean>;
}): Promise<boolean> {
  if (principal.type !== "user" && principal.type !== "application") {
    return false;
  }
  if (tool.interactiveOnly && isDelegatedCaller(principal)) return false;
  // An access token uses its user's team roles only for what it was granted.
  if (
    !tool.requiredAccessRules.every((rule) =>
      credentialCoversRule({ user: principal, rule }),
    )
  ) {
    return false;
  }
  const held = principal.accessRules ?? [];
  const missing = tool.requiredAccessRules.filter(
    (rule) => !principalSatisfiesRules({
      principalAccessRules: held,
      requiredAccessRules: [rule],
    }),
  );
  if (missing.length === 0) return true;
  const gate = tool.teamGate;
  if (!gate) return false;
  // Only the gate's rule may be covered by a grant; any other rule is global.
  if (missing.length !== 1 || missing[0] !== tool.requiredAccessRules[0]) {
    return false;
  }
  if (
    principalSatisfiesRules({
      principalAccessRules: held,
      requiredAccessRules: [gate.ruleId],
    })
  ) {
    return true;
  }
  return hasTypeGrant({ objectType: gate.objectType, action: gate.action });
}

export function createAiToolResolver({
  registry,
  getTeamGrants,
}: {
  registry: AiToolRegistry;
  /** Late-bound (the auth service resolves in init); absent means global-only. */
  getTeamGrants?: () => TeamGrantLookup | undefined;
}): AiToolResolver {
  const allowedAsync = async ({
    principal,
    tool,
    transport,
    memo,
  }: {
    principal: AuthUser;
    tool: RegisteredAiTool;
    transport?: AiTransport;
    memo: Map<string, Promise<boolean>>;
  }): Promise<boolean> => {
    if (isToolAllowed({ principal, tool, transport })) return true;
    if (transport && !isToolOnTransport({ tool, transport })) return false;
    const lookup = getTeamGrants?.();
    if (!lookup || !tool.teamGate) return false;
    if (principal.type !== "user" && principal.type !== "application") {
      return false;
    }
    const { id: userId, type: userType } = principal;
    return isAllowedByTeamGrant({
      principal,
      tool,
      hasTypeGrant: ({ objectType, action }) => {
        const key = `${objectType}:${action}`;
        let pending = memo.get(key);
        if (!pending) {
          pending = lookup
            .hasTypeGrant({ userId, userType, objectType, action })
            .catch(() => false);
          memo.set(key, pending);
        }
        return pending;
      },
    });
  };
  return {
    isAllowedAsync: ({ principal, tool, transport }) =>
      allowedAsync({ principal, tool, transport, memo: new Map() }),
    async resolveToolsAsync(principal, options) {
      const memo = new Map<string, Promise<boolean>>();
      const tools = registry.getTools();
      const verdicts = await Promise.all(
        tools.map((tool) =>
          allowedAsync({ principal, tool, transport: options?.transport, memo }),
        ),
      );
      return tools.filter((_, index) => verdicts[index]);
    },
    isAllowed: isToolAllowed,
    resolveTools(principal, options): RegisteredAiTool[] {
      return registry
        .getTools()
        .filter((tool) =>
          isToolAllowed({ principal, tool, transport: options?.transport }),
        );
    },
  };
}
