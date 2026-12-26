import { legacyGone, legacyRename, type LegacyApi } from "@checkstack/backend-api";

/** 0.x calls to the unversioned API path (see `LegacyApi` in backend-api). */
export const legacyApi: LegacyApi = {
  getSystems: legacyRename({ to: "listSystems" }),
  getGroups: legacyRename({ to: "listGroups" }),
  getSystemContacts: legacyRename({ to: "listSystemContacts" }),
  getSystemLinks: legacyRename({ to: "listSystemLinks" }),
  getSystemGroups: legacyRename({ to: "listSystemGroups" }),
  getSystemEnvironments: legacyRename({ to: "listSystemEnvironments" }),
  // Saved views had no screen and are gone; a reader sees none, a writer is told.
  getViews: async () => [],
  createView: legacyGone({
    message:
      "catalog.createView was removed in Checkstack 1.0: saved catalog views no longer exist. Link to a filtered systems page instead, or build a dashboard.",
  }),
};
