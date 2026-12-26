import { declaringPluginId } from "./plugin-arguments";

/**
 * Generic transport client interface for remote command execution.
 *
 * Transport strategies (SSH, SNMP, WinRM) implement this interface to provide
 * a consistent abstraction for collectors.
 *
 * @template TCommand - Command type (e.g., string for SSH, OidRequest for SNMP)
 * @template TResult - Result type (e.g., { stdout, stderr, exitCode } for SSH)
 */
export interface TransportClient<TCommand, TResult> {
  /**
   * Execute a command on the remote host.
   * The command and result types are defined by the transport implementation.
   */
  exec(command: TCommand): Promise<TResult>;
}

/**
 * Compile-time carrier of a transport client type. Never read at runtime: the
 * field only exists so two {@link TransportPluginRef}s with different client
 * types are not assignable to each other.
 */
export interface TransportClientType<TClient> {
  readonly client?: TClient;
}

/**
 * A health-check STRATEGY plugin, typed by the transport client its strategy
 * hands to collectors. Collectors list these refs in `supportedPlugins`, so a
 * collector cannot claim a strategy whose client it does not accept: a
 * `TransportPluginRef<SshTransportClient>` is not assignable to the
 * `supportedPlugins` of a collector that expects an HTTP client.
 *
 * Create it ONCE, next to the transport client type (the strategy plugin's
 * `*-common` package when other plugins' collectors use it), with
 * {@link defineTransportPlugin}; the strategy declares the same ref as its
 * `transport`.
 */
export interface TransportPluginRef<TClient> {
  readonly pluginId: string;
  readonly transportClient: TransportClientType<TClient>;
}

/**
 * Declare the {@link TransportPluginRef} of a strategy plugin:
 *
 * ```ts
 * export const sshTransportPlugin = defineTransportPlugin<SshTransportClient>({
 *   pluginMetadata,
 * });
 * ```
 */
export function defineTransportPlugin<TClient>({
  pluginMetadata,
}: {
  pluginMetadata: { pluginId: string };
}): TransportPluginRef<TClient> {
  const pluginId = declaringPluginId({
    plugin: pluginMetadata,
    argument: "pluginMetadata",
    what: "defineTransportPlugin",
  });
  return { pluginId, transportClient: {} };
}
