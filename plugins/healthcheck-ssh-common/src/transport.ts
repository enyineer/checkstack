import { defineTransportPlugin, type TransportClient } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

// ============================================================================
// SSH TRANSPORT TYPES
// ============================================================================

/**
 * SSH command execution result.
 */
export interface SshResult {
  /** Exit code from the command (0 = success) */
  exitCode: number;
  /** Standard output from the command */
  stdout: string;
  /** Standard error from the command */
  stderr: string;
}

/**
 * SSH transport client type.
 * Commands are strings (shell commands), results include exit code and output.
 */
export type SshTransportClient = TransportClient<string, SshResult>;

/**
 * The SSH strategy plugin, typed by its transport client. Collectors list
 * it in `supportedPlugins`; the strategy declares it as its `transport`.
 */
export const sshTransportPlugin = defineTransportPlugin<SshTransportClient>({
  pluginMetadata,
});
