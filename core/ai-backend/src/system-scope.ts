import { createOwnedRegistry } from "@checkstack/backend-api";
import type { AccessRule } from "@checkstack/common";
import type {
  AiScopeRules,
  AiSystemScopeExtensionPoint,
} from "@checkstack/ai-backend-api";

/**
 * The scope kind system-scoped AI memories use. A scope kind has ONE owning
 * plugin (the one that owns the resource), which supplies its access rules by
 * registering against `aiSystemScopeExtensionPoint`; ai-backend never imports a
 * domain package.
 */
export const SYSTEM_SCOPE_KIND = "system";

/** The owner of a contribution registered without one (the AI platform). */
const PLATFORM_OWNER: { pluginId: string } = { pluginId: "ai" };

/**
 * Holds the contributed scope rules. Registration is buffered here, so plugin
 * load order does not matter; a scope is only read when a scoped memory is
 * actually accessed.
 */
export class AiSystemScopeRegistry implements AiSystemScopeExtensionPoint {
  /**
   * One entry per scope kind. A second plugin claiming a kind throws, naming
   * both (it used to silently replace the first), and a kind leaves with its
   * owner on uninstall.
   */
  private readonly scopes = createOwnedRegistry<AiScopeRules & { id: string }>({
    name: "ai.systemScope",
    // A scope kind is a platform noun ("system"), not a plugin-qualified id.
    idMode: "global", notNamespaced: "a scope kind is a word of the platform's vocabulary",
  });

  /** The extension-point handle bound to the contributing plugin. */
  forOwner({ pluginId }: { pluginId: string }): AiSystemScopeExtensionPoint {
    return {
      register: ({ scopes }) => this.register({ scopes, owner: { pluginId } }),
    };
  }

  register({
    scopes,
    owner = PLATFORM_OWNER,
  }: {
    scopes: Readonly<Record<string, AiScopeRules>>;
    owner?: { pluginId: string };
  }): void {
    for (const [kind, rules] of Object.entries(scopes)) {
      this.scopes.register({ owner, definition: { ...rules, id: kind } });
    }
  }

  /** The access rule gating `action` on a resource of scope `kind`. */
  ruleFor({
    kind,
    action,
  }: {
    kind: string;
    action: "read" | "operate" | "manage";
  }): AccessRule {
    const scope = this.scopes.get(kind);
    if (!scope) {
      throw new Error(
        `No plugin registered an AI scope for "${kind}"; ${kind}-scoped memories are unavailable.`,
      );
    }
    // A scope carries read and manage rules only; operate needs the manage rule.
    return scope[action === "read" ? "read" : "manage"];
  }
}
