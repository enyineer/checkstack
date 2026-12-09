import { createExtensionPoint } from "@checkstack/backend-api";
import type { PluginMetadata, AccessRule } from "@checkstack/common";

/**
 * The access rules that gate acting on a "system" (the unit a `system`-scoped
 * AI memory is attached to).
 *
 * ai-backend OWNS this contract; the plugin that owns systems (catalog-backend)
 * SUPPLIES the rules by registering against {@link aiSystemScopeExtensionPoint}.
 * This inverts the dependency so the AI platform never imports a domain
 * package (see dependencies.md).
 */
export interface AiSystemScope {
  /** Rule needed to read a system (and recall / save its memories). */
  read: AccessRule;
  /** Rule needed to manage a system (and plant always-applied memories). */
  manage: AccessRule;
}

export interface AiSystemScopeExtensionPoint {
  registerSystemScope(scope: AiSystemScope, pluginMetadata: PluginMetadata): void;
}

export const aiSystemScopeExtensionPoint =
  createExtensionPoint<AiSystemScopeExtensionPoint>("ai.systemScope");

/**
 * Holds the contributed {@link AiSystemScope}. Registration is buffered here,
 * so plugin load order does not matter; the scope is only read when a
 * `system`-scoped memory is actually accessed.
 */
export class AiSystemScopeRegistry implements AiSystemScopeExtensionPoint {
  private scope: AiSystemScope | undefined;

  registerSystemScope(scope: AiSystemScope): void {
    this.scope = scope;
  }

  /** The access rule gating `action` on a system. */
  ruleFor({ action }: { action: "read" | "operate" | "manage" }): AccessRule {
    if (!this.scope) {
      throw new Error(
        "No plugin registered an AI system scope; system-scoped memories are unavailable.",
      );
    }
    // Systems carry read and manage rules only; operate needs the manage rule.
    return this.scope[action === "read" ? "read" : "manage"];
  }
}
