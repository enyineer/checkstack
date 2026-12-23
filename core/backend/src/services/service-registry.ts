import { ServiceRef } from "@checkstack/backend-api";
import { parseQualifiedId, type PluginIdentity } from "@checkstack/common";
import { corePluginMetadata, pluginError } from "@checkstack/common/host";

type ServiceFactory<T> = (metadata: PluginIdentity) => T | Promise<T>;

type Provision = { owner: string } & (
  | { kind: "service"; impl: unknown }
  | { kind: "factory"; factory: ServiceFactory<unknown> }
);

export class ServiceRegistry {
  private readonly provisions = new Map<string, Provision>();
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

  /**
   * Provide a service. One id has one provider: a plugin can never replace a
   * service of the platform or of another plugin. Only the host itself may
   * provide an id again (the development auth wraps the production service).
   */
  register<T>(
    ref: ServiceRef<T>,
    impl: T,
    { owner = corePluginMetadata.pluginId }: { owner?: string } = {},
  ): void {
    this.assertProvidable({ id: ref.id, owner });
    this.provisions.set(ref.id, { kind: "service", impl, owner });
  }

  registerFactory<T>(
    ref: ServiceRef<T>,
    factory: ServiceFactory<T>,
    { owner = corePluginMetadata.pluginId }: { owner?: string } = {},
  ): void {
    this.assertProvidable({ id: ref.id, owner });
    this.provisions.set(ref.id, {
      kind: "factory",
      factory: factory as ServiceFactory<unknown>,
      owner,
    });
  }

  private assertProvidable({ id, owner }: { id: string; owner: string }): void {
    const existing = this.provisions.get(id);
    if (!existing) return;
    if (existing.owner !== owner) {
      throw pluginError({
        code: "CSP211",
        message: `Service '${id}' is already provided by ${existing.owner === corePluginMetadata.pluginId ? "the platform" : `plugin '${existing.owner}'`}, so plugin '${owner}' cannot provide it too. Use an id that starts with '${owner}.'.`,
      });
    }
    if (owner === corePluginMetadata.pluginId) return;
    throw pluginError({
      code: "CSP211",
      message: `Plugin '${owner}' provides the service '${id}' twice. Call registerService once per ref.`,
    });
  }

  /** Remove every service `owner` provides (its plugin left this process). */
  unregisterByOwner({ owner }: { owner: string }): string[] {
    const removed: string[] = [];
    for (const [id, provision] of this.provisions) {
      if (provision.owner !== owner) continue;
      this.provisions.delete(id);
      removed.push(id);
    }
    return removed;
  }

  /**
   * The scoped factory currently registered for `ref`, if any. Lets a
   * dev-only override wrap the production service it replaces instead of
   * re-implementing it.
   */
  getFactory<T>(ref: ServiceRef<T>): ServiceFactory<T> | undefined {
    const provision = this.provisions.get(ref.id);
    return provision?.kind === "factory"
      ? (provision.factory as ServiceFactory<T>)
      : undefined;
  }

  /** The plugin that provides `ref` (`"core"` for the platform), if any. */
  ownerOf<T>(ref: ServiceRef<T>): string | undefined {
    return this.provisions.get(ref.id)?.owner;
  }

  /** Whether `ref` can be resolved (a global service or a scoped factory). */
  has<T>(ref: ServiceRef<T>): boolean {
    return this.provisions.has(ref.id);
  }

  async get<T>(ref: ServiceRef<T>, metadata: PluginIdentity): Promise<T> {
    if (ref.scope === "host" && this.hostServiceDenied.has(metadata.pluginId)) {
      throw pluginError({
        code: "CSP213",
        message: `Service '${ref.id}' is a host service and is not available to the runtime-installed plugin '${metadata.pluginId}'. Use the services in coreServices, or an extension point.`,
      });
    }
    const provision = this.provisions.get(ref.id);
    if (provision) {
      return (provision.kind === "factory"
        ? await provision.factory(metadata)
        : provision.impl) as T;
    }
    const provider = parseQualifiedId({ id: ref.id })?.pluginId;
    throw pluginError({
      code: "CSP210",
      message:
        `Service '${ref.id}' not found for plugin '${metadata.pluginId}': no loaded plugin provides it. ` +
        (metadata.pluginId === corePluginMetadata.pluginId
          ? "The platform registers it before it loads plugins; this start left it out."
          : provider === undefined || provider === metadata.pluginId
          ? `Provide it with env.registerService in '${metadata.pluginId}' before it is used.`
          : `The id says it belongs to plugin '${provider}': install that plugin, and list the service in registerInit({ deps }) so '${provider}' is initialized first.`),
    });
  }
}
