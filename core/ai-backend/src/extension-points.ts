import { createExtensionPoint } from "@checkstack/backend-api";
import type { AuthUser } from "@checkstack/backend-api";
import type { PluginMetadata } from "@checkstack/common";
import type { SystemSignalsMap } from "@checkstack/catalog-common";
import type { AiSkillDefinitionInput } from "@checkstack/ai-common";
import type { RegisteredAiTool } from "./tool-registry";
import type { AiGuidanceSection } from "./guidance";

/**
 * Hand-authored tools.
 *
 * Plugins register coarser/curated tools (e.g. `automation.propose`) here when
 * the model needs a different surface than raw CRUD. The tool name is qualified
 * with the registering plugin id before it reaches the registry. Everything else
 * a user can do is exposed automatically from the procedure's contract `ai`
 * metadata (see `contract-tools.ts`); there is no per-plugin projection call.
 */
export interface AiToolExtensionPoint {
  registerTool<TInput, TOutput>(
    tool: RegisteredAiTool<TInput, TOutput>,
    pluginMetadata: PluginMetadata,
  ): void;
}

export const aiToolExtensionPoint = createExtensionPoint<AiToolExtensionPoint>(
  "ai.toolExtensionPoint",
);

/**
 * Extension point for contributing builtin AI "skills" - reusable prompt
 * templates surfaced in the chat skill picker and the `ai_analyze` action
 * config. A contributor supplies an unqualified `id`; the registry qualifies it
 * with the plugin id and stamps `source: "builtin"`. Builtin skills are
 * read-only (operators author their own GLOBAL skills via the `ai_skill` table).
 */
export interface AiSkillExtensionPoint {
  registerSkill(
    skill: AiSkillDefinitionInput,
    pluginMetadata: PluginMetadata,
  ): void;
}

export const aiSkillExtensionPoint = createExtensionPoint<AiSkillExtensionPoint>(
  "ai.skillExtensionPoint",
);

/**
 * Contribute a domain prompt section (see {@link AiGuidanceSection}). The
 * section is included in the chat / headless system prompt and the MCP
 * `initialize.instructions` only when the principal can use at least one of its
 * `tools`. The section id is qualified with the contributing plugin id.
 *
 * Plugin-owned prose belongs here, not in ai-backend: the plugin that owns a
 * domain knows how its tools are meant to be used together.
 */
export interface AiGuidanceExtensionPoint {
  contribute(section: AiGuidanceSection, pluginMetadata: PluginMetadata): void;
}

export const aiGuidanceExtensionPoint =
  createExtensionPoint<AiGuidanceExtensionPoint>("ai.guidanceExtensionPoint");

/**
 * A single backend contributor of dashboard "needs attention" system signals.
 *
 * This mirrors the FRONTEND `SystemSignalsSlot` concept on the backend: where a
 * frontend plugin's React filler computes per-system `SystemSignal[]` from a
 * bulk RPC and reports via the slot, a backend plugin registers a contributor
 * here that returns problem signals for ALL systems globally (keyed by
 * systemId). The `system.issues` AI tool fans out across every registered
 * contributor and merges their maps into one "what is wrong right now" answer.
 *
 * Access: the `system.issues` tool itself is gated by `catalog.system.read`, but
 * PER-SOURCE access (and per-system/team scoping) is the contributor's own
 * responsibility - `read` receives the originating `AuthUser` principal and MUST
 * return only signals the principal is allowed to see (returning `{}` when the
 * principal lacks access). The aggregator never inspects a source's data to
 * decide visibility.
 *
 * @deprecated Moved to the triage platform plugin: contribute a
 * `TriageIssueSource` to `triageIssuesExtensionPoint` from
 * `@checkstack/triage-backend`. Kept for one release; triage adapts contributors
 * registered here (read per principal, not cached). Removed in the next minor.
 */
export interface SystemSignalsContributor {
  /**
   * Stable id of the contributing source, e.g. "incident" / "slo" /
   * "healthcheck". Surfaced on the aggregated result so the model can attribute
   * each signal, and used to keep one source's failure from affecting others.
   */
  sourceId: string;
  /**
   * Return problem signals for ALL systems globally, keyed by systemId, scoped
   * to what `principal` may see, plus whether the principal could access this
   * source at all. Systems absent from `signals` have no signal from this
   * source. MUST resolve from shared, durable storage so the answer is
   * identical on every pod (state-and-scale rule).
   *
   * When the principal lacks access, return `{ accessible: false, signals: {} }`
   * (NOT a throw) - the aggregator surfaces that as an inaccessible source so
   * the model can say "I could not check X" instead of implying "no issues".
   */
  read(context: {
    principal: AuthUser;
  }): Promise<SystemSignalsContribution>;
}

/**
 * One contributor's reply: the signals it found (empty if none or if access was
 * denied) plus whether the principal could read the source at all. `accessible:
 * false` means "skipped for lack of permission", which the aggregator reports
 * distinctly from "checked and found nothing".
 *
 * @deprecated Moved to the triage platform plugin: contribute a
 * `TriageIssueSource` to `triageIssuesExtensionPoint` from
 * `@checkstack/triage-backend`. Kept for one release; triage adapts contributors
 * registered here (read per principal, not cached). Removed in the next minor.
 */
export interface SystemSignalsContribution {
  accessible: boolean;
  signals: SystemSignalsMap;
}

/**
 * Backend extension point for contributing dashboard "needs attention" system
 * signals to the `system.issues` AI tool. Each plugin that owns a kind of
 * problem state (incidents, breaching/at-risk SLOs, failing health checks,
 * active anomalies, open incidents, active maintenances, dependency problems)
 * registers ONE contributor from its own backend `init`. ai-backend collects
 * every contributor and the `system.issues` tool merges their global maps in a
 * single call - ai-backend imports no plugin's `*-common` to do so.
 *
 * @deprecated Moved to the triage platform plugin: contribute a
 * `TriageIssueSource` to `triageIssuesExtensionPoint` from
 * `@checkstack/triage-backend`. Kept for one release; triage adapts contributors
 * registered here (read per principal, not cached). Removed in the next minor.
 *
 * @deprecated Moved to the triage platform plugin: contribute a
 * `TriageIssueSource` to `triageIssuesExtensionPoint` from
 * `@checkstack/triage-backend`. Kept for one release; triage adapts contributors
 * registered here (read per principal, not cached). Removed in the next minor.
 */
export interface SystemSignalsExtensionPoint {
  contribute(contributor: SystemSignalsContributor): void;
}

export const systemSignalsExtensionPoint =
  createExtensionPoint<SystemSignalsExtensionPoint>(
    "ai.systemSignalsExtensionPoint",
  );

/**
 * The access-rule ids a principal holds, for a {@link SystemSignalsContributor}'s
 * per-source gate. Pass the result to `isAccessRuleSatisfied`.
 *
 * Service principals are trusted backend-to-backend callers - the RPC
 * middleware (`autoAuthMiddleware`) skips access-rule checks for them entirely -
 * so they are treated here as holding the wildcard `*`, matching that behaviour.
 * Real users and applications carry their own `accessRules`. Centralising this
 * keeps every contributor's gate consistent (a service caller sees every source
 * or none, never a per-source split).
 *
 * @deprecated Use `principalGrantedRuleIds` from `@checkstack/triage-backend`.
 */
export function principalGrantedRuleIds(
  principal: AuthUser,
): readonly string[] {
  if (principal.type === "service") return ["*"];
  return principal.accessRules ?? [];
}
