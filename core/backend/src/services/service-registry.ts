import { ServiceRef } from "@checkstack/backend-api";
import type { PluginIdentity } from "@checkstack/common";

type ServiceFactory<T> = (metadata: PluginIdentity) => T | Promise<T>;

export class ServiceRegistry {
  private services = new Map<string, unknown>();
  private factories = new Map<string, ServiceFactory<unknown>>();
  /**
   * Plugins installed at runtime from outside the platform release. They never
   * resolve a host-scope service (`hostServices`): that surface is for the
   * platform plugins that ship with the host.
   */
  private readonly hostServiceDenied = new Set<string>();

  /** Refuse every host-scope service to `pluginId` (a runtime-installed plugin). */
  denyHostServices({ pluginId }: { pluginId: string }): void {
    this.hostServiceDenied.add(pluginId);
  }

  /** Forget the denial (the plugin was uninstalled). */
  allowHostServices({ pluginId }: { pluginId: string }): void {
    this.hostServiceDenied.delete(pluginId);
  }

  register<T>(ref: ServiceRef<T>, impl: T) {
    this.services.set(ref.id, impl);
  }

  registerFactory<T>(ref: ServiceRef<T>, factory: ServiceFactory<T>) {
    this.factories.set(ref.id, factory as ServiceFactory<unknown>);
  }

  /**
   * The scoped factory currently registered for `ref`, if any. Lets a
   * dev-only override wrap the production service it replaces instead of
   * re-implementing it.
   */
  getFactory<T>(ref: ServiceRef<T>): ServiceFactory<T> | undefined {
    return this.factories.get(ref.id) as ServiceFactory<T> | undefined;
  }

  /** Whether `ref` can be resolved (a global service or a scoped factory). */
  has<T>(ref: ServiceRef<T>): boolean {
    return this.factories.has(ref.id) || this.services.has(ref.id);
  }

  async get<T>(ref: ServiceRef<T>, metadata: PluginIdentity): Promise<T> {
    if (ref.scope === "host" && this.hostServiceDenied.has(metadata.pluginId)) {
      throw new Error(
        `Service '${ref.id}' is a host service and is not available to the runtime-installed plugin '${metadata.pluginId}'`,
      );
    }
    // 1. Try Factory (Scoped)
    const factory = this.factories.get(ref.id);
    if (factory) {
      return (await factory(metadata)) as T;
    }

    // 2. Try Global Service
    const service = this.services.get(ref.id);
    if (service) {
      return service as T;
    }

    throw new Error(
      `Service '${ref.id}' not found for plugin '${metadata.pluginId}'`
    );
  }
}
