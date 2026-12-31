import { legacyOutput, withItemFields, type LegacyApi } from "@checkstack/backend-api";

/** 0.x calls to the unversioned API path (see `LegacyApi` in backend-api). */
export const legacyApi: LegacyApi = {
  getPlugins: legacyOutput({
    to: "getPlugins",
    add: withItemFields(({ label }) => ({ displayName: label })),
  }),
};
