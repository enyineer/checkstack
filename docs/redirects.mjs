// @ts-check
/**
 * Old docs addresses, by slug, with the page that replaced each of them.
 * People keep links to these pages, so never delete an entry. `docs-links.test.ts`
 * checks that every target is a page and that no page still uses an old address.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const movedPages = {
  "developer-guide/backend/logstream": "developer-guide/internals/logstream",
  "developer-guide/backend/metricstream": "developer-guide/internals/metricstream",
  "developer-guide/backend/tracestream": "developer-guide/internals/tracestream",
  "developer-guide/backend/voice-sip-provider": "developer-guide/internals/voice-sip-provider",
  "developer-guide/backend/voice-twilio-provider": "developer-guide/internals/voice-twilio-provider",
  "developer-guide/backend/notifications/webhook-channel":
    "user-guide/guides/receive-webhook-notifications",
  "developer-guide/frontend/infrastructure-config": "developer-guide/backend/cache-system",
  "developer-guide/frontend/ia-migration": "developer-guide/frontend/routing",
  "developer-guide/getting-started/upgrading-to-1-0":
    "developer-guide/getting-started/plugin-api-overview",
};
