import type { AccessRule } from "@checkstack/common";

/**
 * The access rules that gate acting on one kind of resource a memory can be
 * scoped to (for example a catalog system).
 */
export interface AiScopeRules {
  /** Rule needed to read the resource (and recall / save its memories). */
  read: AccessRule;
  /** Rule needed to manage the resource (and plant always-applied memories). */
  manage: AccessRule;
}

export interface AiSystemScopeExtensionPoint {
  /**
   * Contribute the access rules per scope kind (`system` today). A kind has
   * exactly ONE owning plugin: a second plugin claiming the same kind throws,
   * naming both.
   */
  register(args: { scopes: Readonly<Record<string, AiScopeRules>> }): void;
}
