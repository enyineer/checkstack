import { defineMessages, toStoredText, type StoredText } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { catalogResourceTypes } from "./access";

/** The problem-story link namespace the catalog plugin resolves ("catalog"). */
export const CATALOG_STORY_NAMESPACE = "catalog";

/** The `kindId` of a story link to a system. */
export const CATALOG_STORY_SYSTEM_KIND = "system";

const storyMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    storySystem: "System",
  },
});

/**
 * A story link to a system, for a problem kind's story. The catalog frontend
 * resolves its current name and page (and hides it when the viewer may not
 * read the system), so a kind only names the system id.
 */
export function catalogSystemStoryLink({
  systemId,
  role = "related",
  label,
}: {
  systemId: string;
  role?: "subject" | "primary" | "related";
  /** Defaults to "System". */
  label?: StoredText;
}): {
  namespace: string;
  kindId: string;
  label: StoredText;
  resourceType: string;
  resourceId: string;
  role: "subject" | "primary" | "related";
} {
  return {
    namespace: CATALOG_STORY_NAMESPACE,
    kindId: CATALOG_STORY_SYSTEM_KIND,
    label: label ?? toStoredText({ ref: storyMessages.storySystem }),
    resourceType: catalogResourceTypes.system,
    resourceId: systemId,
    role,
  };
}
