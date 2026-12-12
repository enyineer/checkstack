import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import {
  findUnsafeDeliveryTargets,
  hostOf,
  isSafeHost,
  type UnsafeDeliveryTarget,
} from "./seed-delivery-targets.logic.ts";

/**
 * Guard: a fake delivery endpoint in a seed or e2e fixture must never resolve.
 *
 * The screenshot pipeline boots a real backend that can deliver notifications,
 * and a capture run once resolved `alerts.acme.example` off the machine. Every
 * notification delivery target (webhook, Slack, Discord, SMTP, sender) in the
 * screenshot seeds and e2e fixtures must therefore point at a host that cannot
 * resolve: the reserved `.invalid` TLD, `localhost`, or `127.0.0.1`.
 *
 * Display-only URLs (markdown links in seeded incident text, a catalog
 * custom-field value) are never contacted and stay out of scope.
 */

const ROOT = path.resolve(import.meta.dir, "..");

const SCAN_GLOBS = ["core/screenshots/src/**/*.ts", "core/e2e/**/*.ts"];

/** Skip build output, reports and dependencies; scan source and fixtures. */
function isScannedFile({ file }: { file: string }): boolean {
  if (!/\.ts$/.test(file)) return false;
  return !/(^|\/)(node_modules|dist|generated|playwright-report|test-results)\//.test(
    file,
  );
}

describe("hostOf", () => {
  it("extracts the host from a URL", () => {
    expect(
      hostOf({ value: "https://alerts.acme.invalid/checkstack/notify" }),
    ).toBe("alerts.acme.invalid");
    expect(hostOf({ value: "http://127.0.0.1:8080/hook" })).toBe("127.0.0.1");
  });

  it("extracts the domain from an email address", () => {
    expect(hostOf({ value: "alerts@acme.invalid" })).toBe("acme.invalid");
  });

  it("extracts a bare host and drops the port", () => {
    expect(hostOf({ value: "smtp.acme.invalid" })).toBe("smtp.acme.invalid");
    expect(hostOf({ value: "smtp.acme.invalid:587" })).toBe("smtp.acme.invalid");
  });

  it("rejects values that are not hosts", () => {
    expect(hostOf({ value: "/incidents" })).toBeUndefined();
    expect(hostOf({ value: "instant" })).toBeUndefined();
    expect(hostOf({ value: "" })).toBeUndefined();
  });
});

describe("isSafeHost", () => {
  it("accepts reserved and loopback names", () => {
    expect(isSafeHost({ host: "alerts.acme.invalid" })).toBe(true);
    expect(isSafeHost({ host: "localhost" })).toBe(true);
    expect(isSafeHost({ host: "127.0.0.1" })).toBe(true);
  });

  it("rejects resolvable-looking names", () => {
    expect(isSafeHost({ host: "alerts.acme.example" })).toBe(false);
    expect(isSafeHost({ host: "hooks.slack.example" })).toBe(false);
    expect(isSafeHost({ host: "checkout.acme.dev" })).toBe(false);
  });
});

describe("findUnsafeDeliveryTargets", () => {
  it("flags a webhook URL on a resolvable host", () => {
    const findings = findUnsafeDeliveryTargets({
      file: "x.ts",
      source: 'webhook: "https://alerts.acme.example/checkstack/notify",',
    });
    expect(findings).toHaveLength(1);
    expect(findings[0]?.host).toBe("alerts.acme.example");
    expect(findings[0]?.key).toBe("webhook");
  });

  it("flags a resolvable SMTP host and sender domain", () => {
    const findings = findUnsafeDeliveryTargets({
      file: "x.ts",
      source: [
        'smtpHost: "smtp.acme.example",',
        'fromAddress: "alerts@acme.example",',
      ].join("\n"),
    });
    expect(findings.map((finding) => finding.host)).toEqual([
      "smtp.acme.example",
      "acme.example",
    ]);
  });

  it("allows .invalid, localhost and 127.0.0.1 delivery targets", () => {
    expect(
      findUnsafeDeliveryTargets({
        file: "x.ts",
        source: [
          'smtpHost: "smtp.acme.invalid",',
          'slackWebhook: "https://hooks.slack.invalid/services/x",',
          'webhookUrl: "http://127.0.0.1:9000/hook",',
          'discordWebhook: "http://localhost/hook",',
        ].join("\n"),
      }),
    ).toEqual([]);
  });

  it("ignores display-only URLs that are never contacted", () => {
    expect(
      findUnsafeDeliveryTargets({
        file: "x.ts",
        source: [
          "const FIELD_VALUE = `https://payments-x.example.com`;",
          'description: "See [runbook](https://example.com/runbook).",',
          'message: "Rolling restart; see [plan](https://example.com/plan).",',
        ].join("\n"),
      }),
    ).toEqual([]);
  });

  it("does not treat a non-host delivery value as a target", () => {
    expect(
      findUnsafeDeliveryTargets({ file: "x.ts", source: 'notify: "instant",' }),
    ).toEqual([]);
  });
});

describe("seed delivery targets never leave the machine", () => {
  it("every delivery endpoint in the screenshot seeds and e2e fixtures is reserved or loopback", () => {
    const findings: UnsafeDeliveryTarget[] = [];
    for (const pattern of SCAN_GLOBS) {
      for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
        if (!isScannedFile({ file })) continue;
        const source = readFileSync(path.join(ROOT, file), "utf8");
        findings.push(...findUnsafeDeliveryTargets({ file, source }));
      }
    }
    const report = findings.map(
      (finding) =>
        `${finding.file}:${finding.line} [${finding.key}] host=${finding.host} ${finding.text}`,
    );
    expect(report).toEqual([]);
  });
});
