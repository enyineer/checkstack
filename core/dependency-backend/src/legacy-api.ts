import { legacyRename, type LegacyApi } from "@checkstack/backend-api";

/** 0.x calls to the unversioned API path (see `LegacyApi` in backend-api). */
export const legacyApi: LegacyApi = {
  getDependencies: legacyRename({ to: "listSystemDependencies" }),
  getAllDependencies: legacyRename({ to: "listDependencies" }),
  getWarnings: legacyRename({ to: "getBulkWarnings" }),
};
