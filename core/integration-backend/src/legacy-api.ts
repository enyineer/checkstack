import {
  legacyInputFields,
  legacyOutput,
  withFields,
  withItemFields,
  type LegacyApi,
} from "@checkstack/backend-api";

const fields = { connectionId: "id" };
const tested = withFields(({ ok }) => ({ success: ok }));

/** 0.x calls to the unversioned API path (see `LegacyApi` in backend-api). */
export const legacyApi: LegacyApi = {
  getConnection: legacyInputFields({ to: "getConnection", fields }),
  updateConnection: legacyInputFields({ to: "updateConnection", fields }),
  deleteConnection: legacyInputFields({ to: "deleteConnection", fields }),
  testConnection: async (args) =>
    tested(await legacyInputFields({ to: "testConnection", fields })(args)),
  testProviderConnection: legacyOutput({ to: "testProviderConnection", add: tested }),
  listProviders: legacyOutput({
    to: "listProviders",
    // A provider has only a connection schema since automations replaced subscriptions.
    add: withItemFields(({ connectionSchema }) => ({
      configSchema: { type: "object", properties: {} },
      hasConnectionSchema: connectionSchema !== undefined,
      supportedEvents: [],
    })),
  }),
};
