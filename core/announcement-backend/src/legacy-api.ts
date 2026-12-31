import { legacyInputFields, type LegacyApi } from "@checkstack/backend-api";

/** 0.x calls to the unversioned API path (see `LegacyApi` in backend-api). */
export const legacyApi: LegacyApi = {
  dismissAnnouncement: legacyInputFields({
    to: "dismissAnnouncement",
    fields: { announcementId: "id" },
  }),
};
