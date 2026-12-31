/**
 * Provider configuration for the direct-SIP phone provider.
 *
 * The password is declared with `secret()`: it is stored encrypted, redacted on
 * reads, and may be a `${{ secrets.NAME }}` reference resolved at run time. It
 * is never logged (see `describeConfig`).
 */
import {
  defineForm,
  field,
  configNumber,
  configString,
  migrationChain,
  secret,
  Versioned,
} from "@checkstack/common";
import { z } from "zod";
import { cleanPhoneNumber } from "./phone-number";

/**
 * The longest a call may be set to last. The platform ends every call after 15
 * minutes, ringing included (`CALL_DEADLINE_MS`), so ring time plus this must
 * stay below it.
 */
export const MAX_CALL_SECONDS = 12 * 60;

export const sipConfigSchema = defineForm(
  z
    .object({
      host: field.ui(
        configString({ "x-destination": true })
          .trim()
          .min(1, "Enter the server address of your phone provider.")
          .max(253)
          .regex(
            /^[A-Za-z0-9._:-]+$/,
            "Enter just the address, without sip: or a port number",
          ),
        {
          label: "Provider address",
          description:
            "The server address your phone provider gave you, for example sip.example.com.",
          section: "provider",
        },
      ),
      port: field.ui(
        configNumber({ "x-destination": true }).int().min(1).max(65_535).default(5060),
        {
          label: "Provider port",
          description: "Leave at 5060 unless your provider gave you another port.",
          section: "provider",
          advanced: true,
        },
      ),
      transport: field.enum(["udp", "tcp"], {
        label: "Connection type",
        description: "How Checkstack connects to your provider.",
        labels: {
          udp: {
            label: "UDP",
            description: "The usual choice for phone providers and PBXes.",
          },
          tcp: { label: "TCP", description: "For providers that require it." },
        },
        style: "segmented",
        section: "provider",
        advanced: true,
      }).default("udp"),
      username: field.ui(configString({}).trim().max(128).optional(), {
        label: "Username",
        description:
          "The account name your phone provider gave you. Leave empty if your provider recognizes your server by its IP address.",
        section: "account",
      }),
      password: field.ui(secret({}).max(256).optional(), {
        label: "Password",
        description: "The password your phone provider gave you.",
        section: "account",
      }),
      register: field.ui(z.boolean().default(false), {
        label: "Sign in to the provider before calling",
        description: "Turn on if your provider requires your server to sign in first.",
        section: "account",
      }),
      fromNumber: field.ui(
        configString({})
          .trim()
          .min(1, "Enter the phone number to call from.")
          .max(64),
        {
          label: "Caller number",
          description: "The phone number people see when Checkstack calls them.",
          section: "calls",
        },
      ),
      fromDisplayName: field.ui(configString({}).trim().max(64).optional(), {
        label: "Caller name",
        description: "The name shown next to the number, if your provider allows it.",
        section: "calls",
      }),
      stripPlus: field.ui(z.boolean().default(false), {
        label: "Dial numbers without the leading +",
        description: "Turn on if your provider rejects numbers that start with +.",
        section: "calls",
      }),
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
      maxCallSeconds: field
        .duration({
          label: "Maximum call length",
          description: "Hang up calls running longer than this.",
          storedAs: "s",
          integer: true,
          min: "10s",
          max: "12m",
          presets: ["2m", "5m", "10m"],
          section: "calls",
        })
        .default(600),
      domain: field.ui(configString({}).trim().max(253).optional(), {
        label: "Provider domain",
        description:
          "Usually leave empty. Only needed if your provider gave you a separate domain from the address above.",
        section: "network",
        advanced: true,
      }),
      publicAddress: field.ui(configString({}).trim().max(253).optional(), {
        label: "Public address of this server",
        description:
          "The address your provider should send audio to. Leave empty to use this server's own address; set it when Checkstack runs behind a router (NAT).",
        section: "network",
        advanced: true,
      }),
      localSipPort: field.ui(
        configNumber({}).int().min(0).max(65_535).default(0),
        {
          label: "Local SIP port",
          description: "The port Checkstack listens on for the phone provider. 0 picks any free port.",
          section: "network",
          advanced: true,
        },
      ),
      rtpPortMin: field.ui(
        configNumber({}).int().min(1024).max(65_534).default(20_000),
        {
          label: "Lowest audio port",
          description: "The first UDP port Checkstack may use for call audio.",
          section: "network",
          advanced: true,
        },
      ),
      rtpPortMax: field.ui(
        configNumber({}).int().min(1024).max(65_535).default(20_099),
        {
          label: "Highest audio port",
          description: "The last UDP port Checkstack may use for call audio.",
          section: "network",
          advanced: true,
        },
      ),
      preferredCodec: field.enum(["ulaw", "alaw"], {
        label: "Audio format",
        description: "Which audio format to prefer. Most providers accept either.",
        labels: {
          ulaw: {
            label: "u-law (North America and Japan)",
            description: "The usual choice in North America and Japan.",
          },
          alaw: {
            label: "A-law (Europe and most of the world)",
            description: "The usual choice in Europe and most of the world.",
          },
        },
        style: "segmented",
        section: "network",
        advanced: true,
      }).default("ulaw"),
      registerExpiresSeconds: field
        .duration({
          label: "Renew sign-in every",
          description: "How often Checkstack signs in to the provider again.",
          storedAs: "s",
          integer: true,
          min: "30s",
          max: "1h",
          presets: ["1m", "5m", "15m"],
          section: "network",
          advanced: true,
        })
        .default(300),
    })
    .superRefine((value, context) => {
      if (value.rtpPortMin > value.rtpPortMax) {
        context.addIssue({
          code: "custom",
          path: ["rtpPortMax"],
          message: "The highest audio port must not be lower than the lowest",
        });
      }
      if (
        value.password !== undefined &&
        value.password.length > 0 &&
        !value.username
      ) {
        context.addIssue({
          code: "custom",
          path: ["username"],
          message: "Enter a username, or clear the password",
        });
      }
      if (value.register && !value.username) {
        context.addIssue({
          code: "custom",
          path: ["register"],
          message: "Signing in needs a username (and usually a password)",
        });
      }
    }),
  {
    sections: [
      {
        id: "provider",
        title: "Phone provider",
        description: "Where Checkstack places calls.",
      },
      {
        id: "account",
        title: "Account",
        description: "How Checkstack signs in to your provider.",
      },
      {
        id: "calls",
        title: "Calls",
        description: "What the person who answers sees and how long calls last.",
      },
      {
        id: "network",
        title: "Advanced settings",
        description: "Only change these if your provider or network team asks you to.",
      },
    ],
  },
).schema;

export type SipConfig = z.infer<typeof sipConfigSchema>;

type StoredSipConfig = Record<string, unknown>;

/** The stored settings, and how older ones are read. */
export const sipVersionedConfig = new Versioned({
  version: 2,
  schema: sipConfigSchema,
  migrations: migrationChain<StoredSipConfig>({
    examples: [
      { host: "sip.example.com", fromNumber: "+4930123456", maxCallSeconds: 3600 },
    ],
  }).step({
    fromVersion: 1,
    toVersion: 2,
    description: "Shorten a maximum call length the platform cannot keep",
    migrate: (old: StoredSipConfig): z.input<typeof sipConfigSchema> => {
      const { maxCallSeconds } = old;
      // Validated against the schema right after the chain.
      return {
        ...old,
        ...(typeof maxCallSeconds === "number" && maxCallSeconds > MAX_CALL_SECONDS
          ? { maxCallSeconds: MAX_CALL_SECONDS }
          : {}),
      } as z.input<typeof sipConfigSchema>;
    },
  }),
});

export type ConfigResult =
  { ok: true; config: SipConfig } | { ok: false; message: string };

/** Validate unknown input and return a readable single-line error instead of throwing. */
export function resolveSipConfig({ input }: { input: unknown }): ConfigResult {
  const parsed = sipConfigSchema.safeParse(input);
  if (parsed.success) return { ok: true, config: parsed.data };
  // The issue messages are plain sentences; the raw field key is not shown.
  const message = parsed.error.issues.map((issue) => issue.message).join("; ");
  return { ok: false, message: `Invalid SIP configuration: ${message}` };
}

/** Log-safe description of a config: never includes the password. */
export function describeConfig({ config }: { config: SipConfig }): string {
  return `${config.transport}://${config.host}:${config.port} as ${config.fromNumber}${
    config.username ? ` (auth user ${config.username})` : " (no auth)"
  }`;
}

/** Turn a dial target into a SIP URI for this trunk. */
export function buildTargetUri({
  to,
  config,
}: {
  to: string;
  config: SipConfig;
}): string {
  const trimmed = to.trim();
  if (/^sips?:/i.test(trimmed)) return trimmed;
  let number = cleanPhoneNumber({ number: trimmed });
  if (config.stripPlus) number = number.replace(/^\+/, "");
  const domain = config.domain ?? config.host;
  const host =
    domain.includes(":") && !domain.startsWith("[") ? `[${domain}]` : domain;
  const port =
    config.domain === undefined && config.port !== 5060
      ? `:${config.port}`
      : "";
  return `sip:${number}@${host}${port}`;
}
