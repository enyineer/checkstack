import { createExtensionPoint } from "@checkstack/backend-api";
import type { AccessRule } from "@checkstack/common";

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

/** Reaction to a system being deleted. */
export type AiSystemDeletedListener = (args: { systemId: string }) => Promise<void>;

export interface AiSystemScopeExtensionPoint {
  register(scope: AiSystemScope): void;
  /**
   * The plugin that owns systems contributes their deletions: `system`-scoped
   * memories of a deleted system are deleted with it. `subscribe` is handed the
   * listener once ai-backend is initialised; the owner calls it (once per
   * cluster) whenever a system is deleted.
   */
  provideSystemDeletions(subscribe: (listener: AiSystemDeletedListener) => void): void;
}

/**
 * Supply the access rules that gate acting on a system, and the system
 * deletions that remove its memories, so system-scoped AI memories can be
 * authorized and cleaned up without ai-backend importing the catalog.
 */
export const aiSystemScopeExtensionPoint =
  createExtensionPoint<AiSystemScopeExtensionPoint>("ai.systemScope");

/**
 * Holds the contributed {@link AiSystemScope}. Registration is buffered here,
 * so plugin load order does not matter; the scope is only read when a
 * `system`-scoped memory is actually accessed.
 */
export class AiSystemScopeRegistry implements AiSystemScopeExtensionPoint {
  private scope: AiSystemScope | undefined;
  private readonly deletionSubscribers: Array<
    (listener: AiSystemDeletedListener) => void
  > = [];

  register(scope: AiSystemScope): void {
    this.scope = scope;
  }

  provideSystemDeletions(
    subscribe: (listener: AiSystemDeletedListener) => void,
  ): void {
    this.deletionSubscribers.push(subscribe);
  }

  /** Hand `listener` to every contributed subscriber (called once, in init). */
  connectSystemDeletions(listener: AiSystemDeletedListener): void {
    for (const subscribe of this.deletionSubscribers) subscribe(listener);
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
