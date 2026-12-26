import { describe, expect, it } from "bun:test";
import {
  defineNotificationStrategy,
  type NotificationStrategy,
} from "../core/notification-backend-api/src/index";
import { isChannelConfigured } from "../core/notification-backend/src/channel-state";
import { backstageStrategy } from "../plugins/notification-backstage-backend/src/index";
import { discordStrategy } from "../plugins/notification-discord-backend/src/index";
import { gotifyStrategy } from "../plugins/notification-gotify-backend/src/index";
import { pushoverStrategy } from "../plugins/notification-pushover-backend/src/index";
import { slackStrategy } from "../plugins/notification-slack-backend/src/index";
import { smtpStrategy } from "../plugins/notification-smtp-backend/src/index";
import { teamsStrategy } from "../plugins/notification-teams-backend/src/index";
import { telegramStrategy } from "../plugins/notification-telegram-backend/src/index";
import { webexStrategy } from "../plugins/notification-webex-backend/src/index";
import { webhookStrategy } from "../plugins/notification-webhook-backend/src/index";

/**
 * Guard: every built-in notification channel is a well-formed contract.
 *
 * - it declares a `messageFormat` and that format renders a representative
 *   markdown body (bold, a link) and a list of affected subjects without ever
 *   leaking the internal `checkstack:` mention scheme or an unescaped mention;
 * - its declared capability flags agree with the members it implements
 *   (`defineNotificationStrategy` checks both directions);
 * - its contact resolution carries what it needs (an OAuth link has `oauth`, an
 *   identity has `personal`).
 *
 * A new channel under `plugins/notification-*` must be added here, so a channel
 * that ships a format nobody tested cannot reach a release.
 */
const CHANNELS: Array<{
  name: string;
  strategy: NotificationStrategy<never, never, never, never, never>;
}> = [
  { name: "backstage", strategy: backstageStrategy },
  { name: "discord", strategy: discordStrategy },
  { name: "gotify", strategy: gotifyStrategy },
  { name: "pushover", strategy: pushoverStrategy },
  { name: "slack", strategy: slackStrategy },
  { name: "smtp", strategy: smtpStrategy },
  { name: "teams", strategy: teamsStrategy },
  { name: "telegram", strategy: telegramStrategy },
  { name: "webex", strategy: webexStrategy },
  { name: "webhook", strategy: webhookStrategy },
] as never;

/**
 * The least an admin has to enter for each channel. A channel that is not
 * listed needs nothing: its defaults are enough, so it is set up from the
 * start and never says "Not set up".
 */
const MINIMUM: Record<string, Record<string, unknown>> = {
  backstage: { baseUrl: "https://backstage.example.com", token: "t" },
  gotify: { serverUrl: "https://gotify.example.com" },
  pushover: { apiToken: "t" },
  smtp: { host: "smtp.example.com", fromAddress: "checkstack@example.com" },
  teams: { tenantId: "contoso.onmicrosoft.com", clientId: "c", clientSecret: "s" },
  telegram: { botToken: "t" },
  webex: { botToken: "t" },
};

const BODY =
  "**Checkout down** - see [the runbook](https://x.test/rb) and `kubectl get pods`.";
const SUBJECTS = [
  {
    kind: "catalog.system",
    id: "s1",
    name: "Checkout",
    url: "https://x.test/s1",
    status: "unhealthy" as const,
  },
  {
    kind: "catalog.system",
    id: "s2",
    name: "@everyone <!channel>",
    status: "healthy" as const,
  },
];

describe("built-in notification channels", () => {
  it("covers every notification plugin in the repo", async () => {
    const { readdirSync } = await import("node:fs");
    const dirs = readdirSync(new URL("../plugins", import.meta.url).pathname)
      .filter(
        (dir) => dir.startsWith("notification-") && dir.endsWith("-backend"),
      )
      .map((dir) => dir.replace(/^notification-/, "").replace(/-backend$/, ""));
    expect(CHANNELS.map((c) => c.name).toSorted()).toEqual(dirs.toSorted());
  });

  for (const { name, strategy } of CHANNELS) {
    describe(name, () => {
      it("is a valid strategy: declared capabilities match its members", () => {
        expect(() =>
          defineNotificationStrategy(strategy as NotificationStrategy<unknown>),
        ).not.toThrow();
      });

      it("declares a message format with an id", () => {
        expect(strategy.messageFormat.id.length).toBeGreaterThan(0);
      });

      it("renders a markdown body without leaking the mention scheme", () => {
        const out = strategy.messageFormat.fromMarkdown({ markdown: BODY });
        expect(out.length).toBeGreaterThan(0);
        expect(out).toContain("Checkout down");
        expect(out).not.toContain("checkstack:");
      });

      it("renders links and emphasis in its own syntax", () => {
        const link = strategy.messageFormat.syntax.link({
          name: "Checkout",
          url: "https://x.test/s1",
        });
        expect(link).toContain("https://x.test/s1");
        expect(link).toContain("Checkout");
        expect(
          strategy.messageFormat.syntax.strong({ text: "Affected:" }),
        ).toContain("Affected:");
      });

      it("never lets an untrusted subject name raise a mention in its link syntax", () => {
        const link = strategy.messageFormat.syntax.link({
          name: SUBJECTS[1]!.name,
          url: "https://x.test/s2",
        });
        // Formats that escape do so; formats that cannot be abused (plain
        // text, a JSON field) are safe by construction. Either way a mention
        // never survives as a live control sequence in a LINK LABEL for the
        // formats with a link syntax of their own.
        if (strategy.messageFormat.id.startsWith("slack")) {
          expect(link).not.toContain("<!channel>");
        }
        if (strategy.messageFormat.id.startsWith("discord")) {
          expect(link).not.toContain("@everyone");
        }
        if (strategy.messageFormat.id === "html") {
          expect(link).not.toContain("<!channel>");
        }
      });

      it("has guides that point to a field by its name (DEF-55)", () => {
        const guideOf = (guide: unknown): string =>
          typeof guide === "function"
            ? String((guide as (input: object) => string)({ publicBaseUrl: undefined }))
            : String(guide ?? "");
        const guides = [
          strategy.adminInstructions,
          strategy.userInstructions,
          strategy.team?.instructions,
        ].map(guideOf);
        expect(guides.some((guide) => guide !== "")).toBe(true);
        for (const guide of guides) {
          // The guide can stand anywhere on the page, beside or over the fields.
          expect(guide).not.toMatch(/\b(?:above|below|SSRF|link-local)\b|\u2192|\u2014/i);
          // The page has a title already.
          expect(guide.trimStart()).not.toMatch(/^#/);
        }
      });

      it("is set up with its needed settings, and only then", async () => {
        const stored = strategy.config.schema.parse(MINIMUM[name] ?? {});
        const configured = (saved: unknown) =>
          isChannelConfigured({ strategy: strategy as never, stored: saved });
        expect(configured(stored)).toBe(true);
        // Nothing saved: enough only for a channel that needs nothing.
        expect(configured(undefined)).toBe(!(name in MINIMUM));
      });

      it("keeps its contact resolution's requirements", () => {
        const resolution = strategy.contactResolution;
        if (resolution.type === "oauth-link")
          expect(strategy.oauth).toBeDefined();
        if (resolution.type === "identity")
          expect(strategy.personal).toBeDefined();
      });
    });
  }

  it("message formats have distinct ids unless they intentionally share a built-in", () => {
    const ids = CHANNELS.map((c) => c.strategy.messageFormat.id);
    const builtIns = new Set(["markdown", "plain", "html"]);
    const own = ids.filter((id) => !builtIns.has(id));
    expect(new Set(own).size).toBe(own.length);
  });
});
