/**
 * Provider configuration for the direct-SIP voice provider.
 *
 * The password is declared with `secret()`: it is stored encrypted, redacted on
 * reads, and may be a `${{ secrets.NAME }}` reference resolved at run time. It
 * is never logged (see `describeConfig`).
 */
import { configNumber, configString, secret } from "@checkstack/backend-api";
import { field } from "@checkstack/common";
import { z } from "zod";

export const sipConfigSchema = z
  .object({
    host: configString({})
      .trim()
      .min(1, "Trunk host is required")
      .max(253)
      .regex(
        /^[A-Za-z0-9._:-]+$/,
        "Trunk host must be a hostname or IP address, without scheme or port",
      )
      .describe("SIP trunk hostname or IP address"),
    port: configNumber({})
      .int()
      .min(1)
      .max(65_535)
      .default(5060)
      .describe("SIP trunk port"),
    transport: field
      .enum(["udp", "tcp"], {
        label: "Transport",
        labels: {
          udp: {
            label: "UDP",
            description: "The usual choice for trunks and PBXes.",
          },
          tcp: { label: "TCP", description: "For providers that require it." },
        },
        style: "segmented",
      })
      .default("udp")
      .describe("Transport used to reach the SIP trunk"),
    domain: configString({})
      .trim()
      .max(253)
      .optional()
      .describe("SIP domain for From and Request-URI (defaults to the host)"),
    username: configString({})
      .trim()
      .max(128)
      .optional()
      .describe("Digest username (leave empty for IP-authenticated trunks)"),
    password: secret({}).max(256).optional().describe("Digest password"),
    fromNumber: configString({})
      .trim()
      .min(1, "A caller number is required")
      .max(64)
      .describe("Caller number (user part of From)"),
    fromDisplayName: configString({})
      .trim()
      .max(64)
      .optional()
      .describe("Caller display name"),
    stripPlus: z
      .boolean()
      .default(false)
      .describe("Remove the leading + from dialled numbers"),
    register: z
      .boolean()
      .default(false)
      .describe("Register with the trunk before placing calls"),
    registerExpiresSeconds: field
      .duration({
        label: "Registration lifetime",
        description: "How long a registration lasts before it is renewed",
        storedAs: "s",
        integer: true,
        min: "30s",
        max: "1h",
        presets: ["1m", "5m", "15m"],
      })
      .default(300),
    publicAddress: configString({})
      .trim()
      .max(253)
      .optional()
      .describe(
        "Address advertised in Contact and SDP. Defaults to the local interface address.",
      ),
    localSipPort: configNumber({})
      .int()
      .min(0)
      .max(65_535)
      .default(0)
      .describe("Local SIP port; 0 picks any free port"),
    rtpPortMin: configNumber({})
      .int()
      .min(1024)
      .max(65_534)
      .default(20_000)
      .describe("First local UDP port used for RTP audio"),
    rtpPortMax: configNumber({})
      .int()
      .min(1024)
      .max(65_535)
      .default(20_099)
      .describe("Last local UDP port used for RTP audio"),
    preferredCodec: field
      .enum(["ulaw", "alaw"], {
        label: "Preferred codec",
        labels: {
          ulaw: {
            label: "G.711 u-law (PCMU)",
            description: "North America and Japan.",
          },
          alaw: {
            label: "G.711 A-law (PCMA)",
            description: "Europe and most of the world.",
          },
        },
        style: "segmented",
      })
      .default("ulaw")
      .describe("Audio codec offered first in the SDP"),
    ringTimeoutSeconds: field
      .duration({
        label: "Ring timeout",
        description: "Give up (CANCEL) when nobody answers within this time",
        storedAs: "s",
        integer: true,
        min: "5s",
        max: "2m",
        presets: ["15s", "30s", "1m"],
      })
      .default(30),
    maxCallSeconds: field
      .duration({
        label: "Maximum call length",
        description: "Hang up calls running longer than this",
        storedAs: "s",
        integer: true,
        min: "10s",
        max: "1h",
        presets: ["5m", "10m", "30m"],
      })
      .default(600),
  })
  .superRefine((value, context) => {
    if (value.rtpPortMin > value.rtpPortMax) {
      context.addIssue({
        code: "custom",
        path: ["rtpPortMax"],
        message: "rtpPortMax must be greater than or equal to rtpPortMin",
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
        message: "A username is required when a password is set",
      });
    }
    if (value.register && !value.username) {
      context.addIssue({
        code: "custom",
        path: ["register"],
        message: "Registration needs a username (and usually a password)",
      });
    }
  });

export type SipConfig = z.infer<typeof sipConfigSchema>;

export type ConfigResult =
  { ok: true; config: SipConfig } | { ok: false; message: string };

/** Validate unknown input and return a readable single-line error instead of throwing. */
export function resolveSipConfig({ input }: { input: unknown }): ConfigResult {
  const parsed = sipConfigSchema.safeParse(input);
  if (parsed.success) return { ok: true, config: parsed.data };
  const message = parsed.error.issues
    .map((issue) => {
      const path = issue.path.join(".");
      return path.length > 0 ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");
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
  let number = trimmed.replaceAll(/[\s()-]/g, "");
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
