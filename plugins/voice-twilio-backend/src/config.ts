/**
 * Provider configuration for the Twilio voice provider.
 *
 * The auth token and API key secret are declared with `secret()`: stored
 * encrypted, redacted on reads, and may be `${{ secrets.NAME }}` references
 * resolved at run time. They are never logged.
 */
import { configString, secret } from "@checkstack/backend-api";
import { field } from "@checkstack/common";
import { z } from "zod";

export const twilioConfigSchema = z
  .object({
    accountSid: configString({})
      .trim()
      .max(34)
      .regex(
        /^AC[\da-fA-F]{32}$/,
        "The Account SID starts with AC followed by 32 characters",
      )
      .describe("Account SID (Twilio console, Account info)"),
    authToken: secret({})
      .min(16, "The auth token is at least 16 characters")
      .max(128)
      .describe(
        "Auth token. Signs every webhook Twilio sends, so it is always required",
      ),
    apiKeySid: configString({})
      .trim()
      .max(34)
      .regex(
        /^SK[\da-fA-F]{32}$/,
        "An API key SID starts with SK followed by 32 characters",
      )
      .optional()
      .describe(
        "Optional API key SID. When set, calls are created with the API key instead of the auth token",
      ),
    apiKeySecret: secret({})
      .max(128)
      .optional()
      .describe("Secret of the API key"),
    fromNumber: configString({})
      .trim()
      .max(16)
      .regex(
        /^\+[1-9]\d{6,14}$/,
        "Use international form, for example +14155550100",
      )
      .describe("Twilio phone number calls come from (E.164)"),
    publicBaseUrl: configString({})
      .trim()
      .max(2048)
      .url("Enter the public https address of this Checkstack instance")
      .refine(
        (value) => value.startsWith("https://"),
        "Twilio only calls https webhooks",
      )
      .describe(
        "Public https address of this instance, for example https://checkstack.example.com. Twilio posts its webhooks to it.",
      ),
    sayVoice: configString({})
      .trim()
      .max(64)
      .optional()
      .describe(
        "Twilio voice for spoken prompts, for example Polly.Joanna. Defaults to a voice that matches the language",
      ),
    ringTimeoutSeconds: field
      .duration({
        label: "Ring timeout",
        description: "Give up when nobody answers within this time",
        storedAs: "s",
        integer: true,
        min: "5s",
        max: "2m",
        presets: ["15s", "30s", "1m"],
      })
      .default(30),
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
  });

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
  const message = parsed.error.issues
    .map((issue) => {
      const path = issue.path.join(".");
      return path.length > 0 ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");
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
