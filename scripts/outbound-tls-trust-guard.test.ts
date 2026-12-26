/**
 * Guard: backend code that opens its OWN TLS connection must honor the
 * platform's Trusted certificates (Settings > Outbound network), because the
 * global `fetch` wrapper only covers HTTP clients that go through `fetch`.
 * A file that constructs TLS options (see `outbound-tls-trust.logic.ts` for the
 * exact signatures) must reference `resolveOutboundCa` / `resolveOutboundCaIf`
 * and expose a per-configuration "Trust Checkstack's certificates" option.
 *
 * `ALLOWED` lists files that match for a legitimate reason (each states why).
 * `PENDING` lists files that must gain the option: the list may only shrink. A
 * stale entry (a file that no longer matches) fails, so the lists cannot rot.
 *
 * Run: `bun run test scripts/outbound-tls-trust-guard.test.ts`
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import { findUntrustedTlsConstruction } from "./outbound-tls-trust.logic";

const SCAN_GLOBS = ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"];

/** file -> why TLS options here legitimately do not use the resolver. */
const ALLOWED: Record<string, string> = {
  "plugins/healthcheck-tls-backend/src/strategy.ts":
    "The TLS check judges the server's certificate against the SYSTEM roots only. Trusting the platform's Trusted certificates would make a private-CA certificate look valid to it.",
  "plugins/healthcheck-kubernetes-backend/src/strategy.ts":
    "The cluster's CA comes from the kubeconfig (or the pod's service account) that the check is configured with; trusting the platform's Trusted certificates on top would let an unrelated private CA vouch for the API server.",
  "plugins/healthcheck-http-backend/src/connect-probe.ts":
    "Timing-only probe; the CA list is resolved by strategy.ts (which references the resolver) and passed in as `ca`.",
  "plugins/auth-ldap-backend/src/test-connection.ts":
    "Delegates the TLS options to buildLdapTlsOptions (ldap-tls.ts), which resolves the trusted CA list.",
  "plugins/auth-ldap-backend/src/index.ts":
    "Declares the `tlsOptions` config field (incl. trustCheckstackCertificates) and calls buildLdapTlsOptions (ldap-tls.ts), which resolves the trusted CA list.",
  "core/outbound-proxy-backend/src/transport.ts":
    "The outbound transport behind the resolver: it receives the already-resolved CA list from its caller (the trust provider is installed by this plugin).",
  "core/test-utils-backend/src/it/services.ts":
    "Integration-test infrastructure: connects to local test services with the test CA.",
  "core/outbound-proxy-backend/src/network-service.ts":
    "The outbound network service itself: it probes a host to LEARN its certificate chain (rejectUnauthorized: false) so an admin can trust it.",
  "core/net-probe-utils/src/guarded-socket.ts":
    "Shared socket helper: the caller passes the trusted CA list in `trust.ca`, resolved per run by each strategy with resolveOutboundCaIf.",
  "plugins/healthcheck-imap-backend/src/imap-session.ts":
    "Receives the already-resolved CA list as `options.ca` from strategy.ts, which calls resolveOutboundCaIf.",
  "plugins/healthcheck-ldap-backend/src/ldap-session.ts":
    "Receives the already-resolved CA list as `options.ca` from strategy.ts, which calls resolveOutboundCaIf.",
  "plugins/healthcheck-mail-roundtrip-backend/src/roundtrip.ts":
    "Receives the already-resolved CA list as `trust.ca` from strategy.ts, which calls resolveOutboundCaIf.",
  "plugins/healthcheck-websocket-backend/src/ws-session.ts":
    "Receives the already-resolved CA list as `options.ca` from strategy.ts, which calls resolveOutboundCaIf.",
};

/** file -> the change that adds the option. Delete the entry in the same commit. */
const PENDING: Record<string, string> = {};

async function scan(): Promise<Array<{ file: string; source: string }>> {
  const files: Array<{ file: string; source: string }> = [];
  for (const pattern of SCAN_GLOBS) {
    for await (const file of new Glob(pattern).scan(".")) {
      if (/\.(test|it\.test|stories)\.tsx?$|\/generated\/|\.d\.ts$/.test(file))
        continue;
      if (
        /(^|\/)(frontend|[a-z-]+-frontend|ui|e2e|scripts|\.tsbuild|node_modules)\//.test(
          file,
        )
      )
        continue;
      files.push({ file, source: readFileSync(file, "utf8") });
    }
  }
  return files;
}

describe("backend TLS clients honor the platform's Trusted certificates", () => {
  test("every TLS construction references the outbound trust resolver, is allowed, or is pending", async () => {
    const found = findUntrustedTlsConstruction({ files: await scan() });
    const known = new Set([...Object.keys(ALLOWED), ...Object.keys(PENDING)]);
    const unreviewed = found.filter((file) => !known.has(file));
    expect(
      unreviewed,
      "These files build TLS options without `resolveOutboundCa`/`resolveOutboundCaIf`. Add a per-configuration 'Trust Checkstack's certificates' option (see plugins/healthcheck-postgres-backend/src/strategy.ts) or list the file in ALLOWED with a reason.",
    ).toEqual([]);
  });

  test("ALLOWED and PENDING entries are not stale", async () => {
    const found = new Set(
      findUntrustedTlsConstruction({ files: await scan() }),
    );
    const stale = [...Object.keys(ALLOWED), ...Object.keys(PENDING)].filter(
      (file) => !found.has(file),
    );
    expect(
      stale,
      "These entries no longer match (the file now references the resolver, or was removed/renamed): delete them.",
    ).toEqual([]);
  });

  test("every entry states its reason", () => {
    for (const reason of [
      ...Object.values(ALLOWED),
      ...Object.values(PENDING),
    ]) {
      expect(reason.length).toBeGreaterThan(20);
    }
  });
});
