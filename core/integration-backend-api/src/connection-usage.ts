import { createExtensionPoint } from "@checkstack/backend-api";
import type { AccessRule, PluginMetadata, Text } from "@checkstack/common";
import { pluginMetadata } from "@checkstack/integration-common";

/** One saved object that uses a connection, as its owning plugin reports it. */
export interface ConnectionUse {
  /** Id the read rule of the contributor is checked against. */
  objectId: string;
  /** Name people know it by. */
  objectName: string;
  /** Where it is changed. */
  href?: string;
}

/**
 * A plugin that stores connection ids reports what uses a connection, so that
 * nobody deletes one that is still needed. The integration platform DEFINES
 * this contract; each owning plugin (automations, on-call, voice calls)
 * CONTRIBUTES an implementation, so the platform imports none of them.
 *
 * `listUses` MUST read shared storage, so every pod answers the same, and
 * returns EVERY use: the platform names only those the caller may read
 * (`access.rule`, or a team grant on `objectId`) and counts the rest.
 */
export interface ConnectionUsageContributor {
  /** The contributing plugin's id, or `<pluginId>.<name>` for one of several kinds. */
  id: string;
  /** What the objects are, e.g. "Automation". */
  label: Text;
  /** The read rule guarding the objects (by `objectId`). */
  access: {
    pluginMetadata: Pick<PluginMetadata, "pluginId">;
    rule: Pick<AccessRule, "qualifiedId" | "resource" | "level">;
  };
  listUses(input: { connectionId: string }): Promise<ConnectionUse[]>;
}

export interface ConnectionUsageExtensionPoint {
  register(contributor: ConnectionUsageContributor): void;
}

/** Report what uses an integration connection, so it is shown before one is deleted. */
export const connectionUsageExtensionPoint =
  createExtensionPoint<ConnectionUsageExtensionPoint>({
    plugin: pluginMetadata,
    id: "connection-usage",
    contributions: { register: { ids: "given" } },
    description:
      "Report what uses an integration connection, so it is shown before one is deleted.",
    since: "1.0.0",
  });
