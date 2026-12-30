import type { AccessRule, PluginMetadata, Text } from "@checkstack/common";

/** One saved object that runs as an API application, as its owner reports it. */
export interface ApplicationUse {
  /** Id the read rule of the contributor is checked against. */
  objectId: string;
  /** Name people know it by. */
  objectName: string;
  /** Where it is changed. */
  href?: string;
}

/**
 * A plugin that stores application ids reports what runs as an application, so
 * that nobody deletes one that is still needed. Auth DEFINES this contract; each
 * owning plugin contributes an implementation, so auth imports none of them.
 *
 * `listUses` MUST read shared storage, so every pod answers the same, and
 * returns EVERY use: auth names only those the caller may read (`access.rule`,
 * or a team grant on `objectId`) and counts the rest.
 */
export interface ApplicationUsageContributor {
  /** The contributing plugin's id, or `<pluginId>.<name>` for one of several kinds. */
  id: string;
  /** What the objects are, e.g. "Automation". */
  label: Text;
  /** The read rule guarding the objects (by `objectId`). */
  access: {
    pluginMetadata: Pick<PluginMetadata, "pluginId">;
    rule: Pick<AccessRule, "qualifiedId" | "resource" | "level">;
  };
  listUses(input: { applicationId: string }): Promise<ApplicationUse[]>;
}

export interface ApplicationUsageExtensionPoint {
  register(contributor: ApplicationUsageContributor): void;
}
