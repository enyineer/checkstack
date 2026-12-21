/**
 * Provider configuration for the Twilio voice provider.
 *
 * The auth token and API key secret are declared with `secret()`: stored
 * encrypted, redacted on reads, and may be `${{ secrets.NAME }}` references
 * resolved at run time. They are never logged.
 */
import { configString, secret } from "@checkstack/backend-api";
import { defineForm, field } from "@checkstack/common";
import { z } from "zod";

export const twilioConfigSchema = defineForm(
  z
    .object({
      accountSid: field.ui(
        configString({})
          .trim()
          .max(34)
          .regex(
            /^AC[\da-fA-F]{32}$/,
            "The Account SID starts with AC followed by 32 characters",
          ),
        {
          label: "Account SID",
          description: "Shown on your Twilio console home page under Account info.",
          section: "account",
        },
      ),
      authToken: field.ui(
        secret({})
          .min(16, "The auth token is at least 16 characters")
          .max(128),
        {
          label: "Auth token",
          description:
            "Shown next to the Account SID. Always required, because it verifies the messages Twilio sends back.",
          section: "account",
        },
      ),
      fromNumber: field.ui(
        configString({})
          .trim()
          .max(16)
          .regex(
            /^\+[1-9]\d{6,14}$/,
            "Use international form, for example +14155550100",
          ),
        {
          label: "Caller number",
          description: "The Twilio phone number calls come from, for example +14155550100.",
          section: "calls",
        },
      ),
      publicBaseUrl: field.ui(
        configString({})
          .trim()
          .max(2048)
          .url("Enter the public https address of this Checkstack instance")
          .refine(
            (value) => value.startsWith("https://"),
            "Twilio only calls https webhooks",
          ),
        {
          label: "Public address of Checkstack",
          description:
            "The https address Twilio can reach this Checkstack on, for example https://checkstack.example.com.",
          section: "calls",
        },
      ),
      ringTimeoutSeconds: field
        .duration({
          label: "Stop ringing after",
          description: "Hang up when nobody answers within this time.",
          storedAs: "s",
          integer: true,
          min: "5s",
          max: "2m",
          presets: ["15s", "30s", "1m"],
          section: "calls",
        })
        .default(30),
      sayVoice: field.ui(configString({}).trim().max(64).optional(), {
        label: "Twilio voice",
        description:
          "Optional. A Twilio voice for spoken prompts, for example Polly.Joanna. Leave empty to match the language.",
        section: "calls",
        advanced: true,
      }),
      apiKeySid: field.ui(
        configString({})
          .trim()
          .max(34)
          .regex(
            /^SK[\da-fA-F]{32}$/,
            "An API key SID starts with SK followed by 32 characters",
          )
          .optional(),
        {
          label: "API key SID",
          description:
            "Optional. When set, calls are placed with this API key instead of the auth token.",
          section: "account",
          advanced: true,
        },
      ),
      apiKeySecret: field.ui(secret({}).max(128).optional(), {
        label: "API key secret",
        description: "The secret that belongs to the API key above.",
        section: "account",
        advanced: true,
      }),
    })
    .superRefine((value, context) => {
      if (
        (value.apiKeySid === undefined) !==
        (value.apiKeySecret === undefined)
      ) {
        context.addIssue({
          code: "custom",
          path: ["apiKeySecret"],
          message: "Set the API key SID and its secret together, or neither",
        });
      }
    }),
  {
    sections: [
      {
        id: "account",
        title: "Twilio account",
        description: "From the Twilio console.",
      },
      {
        id: "calls",
        title: "Calls",
        description: "Where calls come from and how long they ring.",
      },
    ],
  },
).schema;

export type TwilioConfig = z.infer<typeof twilioConfigSchema>;

export type ConfigResult =
  { ok: true; config: TwilioConfig } | { ok: false; message: string };

/** Validate unknown input; a readable single-line error instead of a throw. Never echoes values. */
export function resolveTwilioConfig({
  input,
}: {
  input: unknown;
}): ConfigResult {
  const parsed = twilioConfigSchema.safeParse(input);
  if (parsed.success) return { ok: true, config: parsed.data };
  const message = parsed.error.issues.map((issue) => issue.message).join("; ");
  return { ok: false, message: `Invalid Twilio configuration: ${message}` };
}

/** Log-safe description of a config: never the token or the secret. */
export function describeConfig({ config }: { config: TwilioConfig }): string {
  return `${config.accountSid} from ${config.fromNumber}`;
}

/** `https://h.example///` -> `https://h.example` (a loop, not a regex: no backtracking). */
export function trimTrailingSlashes({ value }: { value: string }): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end -= 1;
  return value.slice(0, end);
}

/** The webhook address Twilio is given for a path under the plugin's hooks. */
export function webhookUrl({
  config,
  hooksPath,
  path,
  query,
}: {
  config: Pick<TwilioConfig, "publicBaseUrl">;
  hooksPath: string;
  path: "twiml" | "gather" | "status";
  query: Record<string, string>;
}): string {
  const base = trimTrailingSlashes({ value: config.publicBaseUrl });
  const search = new URLSearchParams(query).toString();
  return `${base}${hooksPath}/${path}${search ? `?${search}` : ""}`;
}
