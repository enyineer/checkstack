import type { IntegrationProvider } from "@checkstack/integration-backend-api";
import { extractErrorMessage, type ConnectionTestOutcome } from "@checkstack/common";
import {
  GOALERT_CONNECTION_CONFIG,
  GOALERT_READ_QUERY,
  type GoAlertConnectionConfig,
} from "./connection-config";
import { createGoAlertClient, GoAlertError } from "./goalert-client";
import { GOALERT_PROVIDER_ID } from "./schedule-provider";

/**
 * GoAlert as an integration connection: the base URL and credentials live
 * where every other provider's do (connection management, secrets platform),
 * and the on-call schedule provider reads them from there.
 */
export function createGoAlertIntegrationProvider({
  fetchImpl,
}: {
  fetchImpl?: typeof fetch;
} = {}): IntegrationProvider<GoAlertConnectionConfig> {
  return {
    id: GOALERT_PROVIDER_ID,
    label: "GoAlert",
    description: "Read on-call schedules from GoAlert",
    icon: "PhoneCall",
    usedBy: "On-call schedules",
    config: GOALERT_CONNECTION_CONFIG,
    documentation: {
      setupGuide: `
## GoAlert connection

Checkstack reads schedules and shifts from GoAlert's GraphQL API.

### API key (recommended)
1. In GoAlert open **Admin > API Keys** and choose **Create**.
2. Role: **User**. Query: paste exactly the query below. GoAlert binds a key to one query, so Checkstack sends only this one.
3. Copy the token GoAlert shows once and paste it as the API key.

\`\`\`graphql
${GOALERT_READ_QUERY}
\`\`\`

### Username and password
Create a GoAlert user with the **User** role and basic sign-in, then enter its username and password.

To page through GoAlert, add a **Generic API** integration key to the GoAlert service and use that key as the service id on the escalation step.
      `.trim(),
    },
    testConnection: async ({ config }): Promise<ConnectionTestOutcome> => {
      try {
        const schedules = await createGoAlertClient({
          config,
          fetchImpl,
        }).listSchedules();
        return {
          ok: true,
          message: `Connected. ${schedules.length} schedule${schedules.length === 1 ? "" : "s"} visible.`,
        };
      } catch (error) {
        return {
          ok: false,
          message:
            error instanceof GoAlertError
              ? error.message
              : extractErrorMessage(error, "Could not connect to GoAlert."),
        };
      }
    },
  };
}
