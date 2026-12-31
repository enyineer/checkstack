import { createOwnedRegistry } from "@checkstack/backend-api";
import type { AutomationHealthStateExtensionPoint, AutomationHealthStateProvider } from "@checkstack/automation-backend-api/host";

/**
 * Holds the contributed provider (load-order independent). `current()` is
 * `undefined` on installs with no health-check plugin, which makes the sensing
 * layer fail open to an empty `health` namespace.
 *
 * There is exactly ONE provider: the extension point is single-owner (a second
 * contributing plugin fails its boot), and this registry throws naming both
 * plugins if a second provider is registered anyway. The provider leaves with
 * its plugin on uninstall.
 */
export class AutomationHealthStateRegistry {
  private readonly slot = createOwnedRegistry<{
    id: string;
    provider: AutomationHealthStateProvider;
  }>({
    name: "automation.healthState",
    // One slot, not a namespaced id.
    idMode: "global", notNamespaced: "one slot",
  });

  /** The extension-point handle bound to the contributing plugin. */
  forPlugin({
    owner,
  }: {
    owner: { pluginId: string };
  }): AutomationHealthStateExtensionPoint {
    return {
      register: (provider) => {
        this.slot.register({ owner, definition: { id: "provider", provider } });
      },
    };
  }

  current(): AutomationHealthStateProvider | undefined {
    return this.slot.list()[0]?.provider;
  }
}
