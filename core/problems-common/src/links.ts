import type { PluginMetadata, Text } from "@checkstack/common";
import type { ProblemGate } from "./kind";

/**
 * A kind of object other plugins link to problems (an incident, a deploy, an
 * upstream problem). The OWNING plugin defines it with its own read gate, so a
 * link is shown on a problem only to callers who can read the linked object,
 * and problems linked to an object are listed only to callers who can read
 * both sides.
 */
export interface ProblemLinkType {
  readonly linkTypeId: string;
  readonly ownerPluginId: string;
  readonly label: Text;
  /** Who may read the linked object; `gateId` is the object id itself. */
  readonly gate: ProblemGate;
  /** Path of the linked object's page. */
  href(objectId: string): string | null;
}

export interface ProblemLinkTypeInput {
  /** The owning plugin (its `pluginMetadata`). */
  plugin: Pick<PluginMetadata, "pluginId">;
  /** Id within the plugin (no dots). The link type id is `<pluginId>.<localId>`. */
  localId: string;
  /** Sentence-case name ("Incident"). */
  label: Text;
  gate: ProblemGate;
  href?: (objectId: string) => string | null;
}

/** Define a link type in the owning plugin's `*-common`. */
export function defineProblemLinkType(
  input: ProblemLinkTypeInput,
): ProblemLinkType {
  const pluginMetadata = input.plugin;
  if (input.localId.length === 0 || input.localId.includes(".")) {
    throw new Error(
      `Problem link type localId must be non-empty and contain no '.', got ${JSON.stringify(input.localId)}`,
    );
  }
  const href = input.href;
  return {
    linkTypeId: `${pluginMetadata.pluginId}.${input.localId}`,
    ownerPluginId: pluginMetadata.pluginId,
    label: input.label,
    gate: input.gate,
    href: (objectId) => (href ? href(objectId) : null),
  };
}
