import { z } from "zod";
import { field, configBoolean, configString, secret, requiredMessage } from "@checkstack/common";
import {
  MAX_CREDENTIAL_CHARS,
  MAX_IDENTIFIER_CHARS,
  MAX_LIST_ENTRIES,
  MAX_URL_CHARS,
} from "@checkstack/backend-api";
import { allowedHostsConfig, baseStrategyConfigSchema } from "@checkstack/healthcheck-backend-api";
import { DEVICE_VIEWPORTS } from "@checkstack/healthcheck-browser-common";
import { isAddressOrCidrText } from "./cidr";
import { SCREENSHOT_MODES, type WorkerOptionsInput } from "./protocol";
import { normalizeBlockEntry } from "./worker/domain-block";

/**
 * Strategy-level settings of a browser check: where the browser "is" (device,
 * locale), what it may reach (blocked ranges, proxy, trusted certificates) and
 * how it records (screenshots). The steps themselves are the collector's
 * config.
 */

export const DEVICE_PRESETS = ["desktop", "desktop-hd", "tablet", "mobile"] as const;
export type DevicePreset = (typeof DEVICE_PRESETS)[number];

interface DeviceProfile {
  viewport: { width: number; height: number };
  deviceScaleFactor: number;
  isMobile: boolean;
  hasTouch: boolean;
  userAgent?: string;
}

/** What each device preset emulates. */
export const DEVICE_PROFILES: Record<DevicePreset, DeviceProfile> = {
  desktop: {
    viewport: DEVICE_VIEWPORTS.desktop,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  },
  "desktop-hd": {
    viewport: DEVICE_VIEWPORTS["desktop-hd"],
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  },
  tablet: {
    viewport: DEVICE_VIEWPORTS.tablet,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  },
  mobile: {
    viewport: DEVICE_VIEWPORTS.mobile,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  },
};

/** Schemes a proxy URL may use. */
function proxyProblem({ proxyUrl }: { proxyUrl: string }): string | undefined {
  if (!/^https?:\/\//i.test(proxyUrl)) {
    return "Proxy URL must be absolute and start with http:// or https://, e.g. http://proxy.internal:3128";
  }
  try {
    if (!new URL(proxyUrl).hostname) return "Proxy URL must include a host";
  } catch {
    return "Proxy URL must be an absolute URL, e.g. http://proxy.internal:3128";
  }
  return undefined;
}

export const browserStrategyConfigSchema = baseStrategyConfigSchema
  .extend({
    device: field
      .enum(DEVICE_PRESETS, {
        label: "Device",
        description: "The screen the page is rendered for",
        labels: {
          desktop: { label: "Desktop", description: "1280 x 720" },
          "desktop-hd": { label: "Desktop (full HD)", description: "1920 x 1080" },
          tablet: { label: "Tablet", description: "820 x 1180, touch" },
          mobile: { label: "Phone", description: "390 x 844, touch" },
        },
      })
      .default("desktop"),
    locale: configString({})
      .max(35)
      .regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, "Use a language tag such as en-US or de-DE")
      .optional()
      .describe(
        "Language the browser asks websites for, such as de-DE. Pages that follow the browser language render in it.",
      )
      .meta({ title: "Language" }),
    timezone: configString({})
      .max(64)
      .regex(/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/, "Use an IANA time zone such as Europe/Berlin")
      .optional()
      .describe("Time zone of the browser, such as Europe/Berlin.")
      .meta({ title: "Time zone" }),
    stepTimeoutMs: field
      .duration({
        label: "Step timeout",
        description:
          "How long one step may wait for its element or assertion before it fails. A step can set its own.",
        storedAs: "ms",
        presets: ["5s", "10s", "30s", "1m"],
        min: "500ms",
        max: "2m",
        integer: true,
      })
      .default(10_000),
    retryOnFailure: configBoolean({})
      .default(true)
      .describe(
        "When the flow fails, run it once more in a fresh browser before reporting it. A run that only passes on the second try is marked as retried.",
      )
      .meta({ title: "Retry once before failing" }),
    screenshots: field
      .enum(SCREENSHOT_MODES, {
        label: "Screenshots",
        description: "Which step screenshots a run keeps",
        labels: {
          off: { label: "None", description: "Keep no screenshots" },
          failure: {
            label: "On failure",
            description: "Every step of a failing run, the last page of a passing one",
          },
          all: { label: "Every step", description: "Every step of every run (larger)" },
        },
      })
      .default("failure"),
    blockTrackers: configBoolean({})
      .default(false)
      .describe(
        "Block well-known analytics and advertising domains so they cannot slow the page or skew its measurements.",
      )
      .meta({ title: "Block trackers" }),
    blockedDomains: z
      .array(
        z
          .string()
          .min(3)
          .max(253)
          .describe("A domain such as ads.example.com; its subdomains are blocked too."),
      )
      .max(MAX_LIST_ENTRIES)
      .optional()
      .describe(
        "Third-party domains the browser must not contact. Requests to them (and their subdomains) are blocked and counted.",
      )
      .meta({ title: "Blocked domains" }),
    egressDenyCidrs: z
      .array(
        z
          .string()
          .min(1)
          .max(64)
          .describe("An IP range such as 10.0.0.0/8 or fd00::/8"),
      )
      .max(MAX_LIST_ENTRIES)
      .optional()
      .describe(
        "IP ranges such as 10.0.0.0/8 that the browser must never connect to. Cloud metadata and local network addresses are always blocked; these ranges are added on top. They apply to everything the page does, including redirects.",
      )
      .meta({ title: "Blocked IP ranges" }),
    proxyUrl: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "http://proxy.internal:3128" })
      .max(MAX_URL_CHARS)
      .optional()
      .describe(
        "Send the browser's traffic through an HTTP proxy, for example http://proxy.internal:3128. The blocked ranges then apply to the proxy's address, and the proxy reaches the target.",
      )
      .meta({ title: "Proxy URL" }),
    proxyUsername: configString({ "x-hidden-when": { proxyUrl: [""] } })
      .max(MAX_IDENTIFIER_CHARS)
      .optional()
      .describe("Username for the proxy, if it requires one")
      .meta({ title: "Proxy username" }),
    proxyPassword: secret({
      id: "proxyPassword",
      "x-hidden-when": { proxyUrl: [""] },
    })
      .max(MAX_CREDENTIAL_CHARS)
      .optional()
      .describe("Password for the proxy, if it requires one")
      .meta({ title: "Proxy password" }),
    trustCheckstackCertificates: configBoolean({})
      .default(true)
      .describe(
        "Also trust the certificates added under Settings > Outbound network > Trusted certificates when the browser verifies a site's certificate. The system root certificates stay trusted.",
      )
      .meta({ title: "Trust Checkstack's certificates" }),
    allowedHosts: allowedHostsConfig.allowedHosts.describe(
      "The only hosts the browser may open pages from, such as app.example.com or *.example.com. Covers redirects, clicks and new tabs, but not the files and frames a page loads. Required when the check uses secrets and an environment or system field decides the address of a page.",
    ),
  })
  .superRefine((data, ctx) => {
    if (data.proxyUrl !== undefined && data.proxyUrl.trim().length > 0) {
      const issue = proxyProblem({ proxyUrl: data.proxyUrl });
      if (issue) {
        ctx.addIssue({ code: "custom", message: issue, path: ["proxyUrl"] });
      }
    }
    if (data.proxyPassword && !data.proxyUsername) {
      ctx.addIssue({
        code: "custom",
        message: requiredMessage({ field: "the proxy username" }),
        path: ["proxyUsername"],
      });
    }
    for (const [index, cidr] of (data.egressDenyCidrs ?? []).entries()) {
      if (!isAddressOrCidrText({ value: cidr })) {
        ctx.addIssue({
          code: "custom",
          message: `"${cidr}" is not an IP address or CIDR range such as 10.0.0.0/8`,
          path: ["egressDenyCidrs", index],
        });
      }
    }
    for (const [index, domain] of (data.blockedDomains ?? []).entries()) {
      if (normalizeBlockEntry({ entry: domain }) === undefined) {
        ctx.addIssue({
          code: "custom",
          message: `"${domain}" is not a domain name such as ads.example.com`,
          path: ["blockedDomains", index],
        });
      }
    }
  });

export type BrowserStrategyConfig = z.infer<typeof browserStrategyConfigSchema>;

/** The worker options a strategy config implies (without the per-run parts). */
export function workerOptionsFor({
  config,
  blocklist,
}: {
  config: BrowserStrategyConfig;
  /** The tracker list, injected so this stays a pure mapping. */
  blocklist: readonly string[];
}): Pick<
  WorkerOptionsInput,
  | "viewport"
  | "deviceScaleFactor"
  | "isMobile"
  | "hasTouch"
  | "userAgent"
  | "locale"
  | "timezoneId"
  | "blockedDomains"
  | "stepTimeoutMs"
> {
  const profile = DEVICE_PROFILES[config.device];
  const blocked = [
    ...(config.blockTrackers ? blocklist : []),
    ...(config.blockedDomains ?? []),
  ]
    .map((entry) => normalizeBlockEntry({ entry }))
    .filter((entry): entry is string => entry !== undefined);
  return {
    viewport: profile.viewport,
    deviceScaleFactor: profile.deviceScaleFactor,
    isMobile: profile.isMobile,
    hasTouch: profile.hasTouch,
    ...(profile.userAgent ? { userAgent: profile.userAgent } : {}),
    ...(config.locale ? { locale: config.locale } : {}),
    ...(config.timezone ? { timezoneId: config.timezone } : {}),
    blockedDomains: [...new Set(blocked)],
    stepTimeoutMs: config.stepTimeoutMs,
  };
}
