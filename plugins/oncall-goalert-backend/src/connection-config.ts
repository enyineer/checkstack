import { z } from "zod";
import {
  defineForm,
  field,
  configString,
  secret,
  Versioned,
  requiredMessage,
} from "@checkstack/common";

/** How Checkstack signs in to GoAlert. */
export const GOALERT_AUTH_MODES = ["apiKey", "password"] as const;
export type GoAlertAuthMode = (typeof GOALERT_AUTH_MODES)[number];

/**
 * The ONE GraphQL document Checkstack sends to GoAlert for reads.
 *
 * A GoAlert GraphQL API key is bound to a single query text (a request with any
 * other document is refused with "wrong query for API key"), so every read -
 * listing schedules and listing a schedule's shifts - is the same document and
 * the `$schedules` / `$shifts` switches select the part that runs. An admin
 * creates ONE key with exactly this text (Admin > API Keys), role "user". The
 * text is shown in the connection form so it can be copied.
 */
export const GOALERT_READ_QUERY = `query CheckstackOnCall($scheduleId: ID!, $start: ISOTimestamp!, $end: ISOTimestamp!, $after: String, $schedules: Boolean!, $shifts: Boolean!) {
  schedules(input: {first: 100, after: $after}) @include(if: $schedules) {
    nodes { id name }
    pageInfo { hasNextPage endCursor }
  }
  schedule(id: $scheduleId) @include(if: $shifts) {
    shifts(start: $start, end: $end) {
      start
      end
      truncated
      user { id name email }
    }
  }
}`;

/** Connection (integration) config of a GoAlert server. */
export const GoAlertConnectionSchema = defineForm(
  z
    .object({
      baseUrl: field.ui(configString({ "x-destination": true }).url().max(2048), {
        label: "GoAlert URL",
        description: "The address you open GoAlert with, for example https://goalert.example.com.",
        placeholder: "https://goalert.example.com",
        section: "connection",
      }),
      authMode: field.ui(
        field
          .enum(GOALERT_AUTH_MODES, {
            labels: {
              apiKey: {
                label: "API key",
                description:
                  "A GraphQL API key created for Checkstack's query (recommended: read-only)",
              },
              password: {
                label: "Username and password",
                description: "A GoAlert user with basic (password) sign-in",
              },
            },
          })
          .default("apiKey"),
        {
          label: "Sign in with",
          description: "An API key can only read, so it is the safer choice.",
          section: "auth",
        },
      ),
      apiKey: field.ui(
        secret({ id: "apiKey", "x-hidden-when": { authMode: ["password"] } })
          .max(4096)
          .optional(),
        {
          label: "API key",
          description: "The token GoAlert shows once when you create the key.",
          help: {
            summary:
              "In GoAlert open Admin > API Keys > Create, role User, and paste the query below exactly. Copy the token it shows once.",
            example: GOALERT_READ_QUERY,
          },
          section: "auth",
        },
      ),
      username: field.ui(
        configString({ "x-hidden-when": { authMode: ["apiKey"] } })
          .max(200)
          .optional(),
        {
          label: "Username",
          description: "The user Checkstack signs in as. Use one made for it.",
          help: {
            summary: "A dedicated GoAlert user with the User role is enough.",
          },
          section: "auth",
        },
      ),
      password: field.ui(
        secret({ id: "password", "x-hidden-when": { authMode: ["apiKey"] } })
          .max(4096)
          .optional(),
        {
          label: "Password",
          description: "The password of that user.",
          section: "auth",
        },
      ),
    })
    .superRefine((data, ctx) => {
      if (data.authMode === "apiKey" && !data.apiKey) {
        ctx.addIssue({
          code: "custom",
          message: requiredMessage({ field: "the API key" }),
          path: ["apiKey"],
        });
      }
      if (data.authMode === "password") {
        if (!data.username) {
          ctx.addIssue({
            code: "custom",
            message: requiredMessage({ field: "the username" }),
            path: ["username"],
          });
        }
        if (!data.password) {
          ctx.addIssue({
            code: "custom",
            message: requiredMessage({ field: "the password" }),
            path: ["password"],
          });
        }
      }
    }),
  {
    sections: [
      {
        id: "connection",
        title: "Connection",
        description: "Which GoAlert server Checkstack reads schedules from.",
      },
      {
        id: "auth",
        title: "Authentication",
        description:
          "How Checkstack signs in. Read access to schedules is enough.",
      },
    ],
  },
).schema;

export type GoAlertConnectionConfig = z.infer<typeof GoAlertConnectionSchema>;

/**
 * The stored shape of a GoAlert connection, versioned. ONE definition serves
 * the integration connection kind and the schedule provider (the connection a
 * schedule reads through is parsed with it), so the two cannot drift.
 */
export const GOALERT_CONNECTION_CONFIG = new Versioned({
  version: 1,
  schema: GoAlertConnectionSchema,
});
