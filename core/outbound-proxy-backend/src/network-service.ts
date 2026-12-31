import {
  createExternalFetch,
  resolveEgressProxy,
} from "@checkstack/backend-api/host";
import { type SecretResolverService } from "@checkstack/backend-api";
import net from "node:net";
import tls from "node:tls";
import { X509Certificate } from "node:crypto";
import {
  DEFAULT_EGRESS_DENY_CIDRS,
  resolveAndValidateAddresses,
} from "@checkstack/backend-api";
import {
  type ExternalFetchOptions,
  type FetchVerifiedInput,
  type OutboundNetworkService,
} from "@checkstack/outbound-proxy-backend-api";
import type { PinnedArtifactRegistration } from "./artifact-registry";
import {
  PinnedArtifactSchema,
  artifactFilename,
  buildOfflineManifest,
  buildOfflineScript,
  downloadErrorHint,
  type DownloadPlan,
  type MirrorRule,
  type OfflineArtifact,
  type OfflineBundleExport,
  type ProbeResult,
  type TestDownloadResult,
  type TlsTestResult,
} from "@checkstack/outbound-proxy-common";
import { isMessageRef, resolveText, unknownName } from "@checkstack/common";
import { describeX509 } from "./certificates";
import {
  CredentialError,
  createDownloader,
  credentialHeader,
  DEFAULT_TUNING,
  type DownloadTuning,
} from "./download";
import type { ConfigLoader, NetworkConfig } from "./network-config";
import { candidatesFor, createTransport, type Transport } from "./transport";

/** Everything the service needs from the host. */
export interface NetworkServiceDeps {
  loadConfig: ConfigLoader;
  secrets: Pick<SecretResolverService, "resolveSecret">;
  /** The CURRENT registrations (read per call: an uninstalled plugin's entries leave). */
  listArtifacts: () => readonly PinnedArtifactRegistration[];
  userAgent: () => string;
  transport?: Transport;
  tuning?: DownloadTuning;
  sleep?: (ms: number) => Promise<void>;
  logWarn?: (message: string) => void;
}

/** How long the TLS test waits for the handshake. */
/** How long one pinned-artifact provider gets to list its artifacts. */
const LIST_ARTIFACTS_TIMEOUT_MS = 30_000;

const TLS_TEST_TIMEOUT_MS = 10_000;

/** Open a CONNECT tunnel through a proxy to `host:port`. */
async function connectThroughProxy({
  proxy,
  host,
  port,
}: {
  proxy: URL;
  host: string;
  port: number;
}): Promise<net.Socket> {
  const socket = net.connect({
    host: proxy.hostname,
    port: Number(proxy.port || (proxy.protocol === "https:" ? 443 : 80)),
  });
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("error", reject);
  });
  const auth =
    proxy.username === ""
      ? ""
      : `Proxy-Authorization: Basic ${Buffer.from(
          `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`,
        ).toString("base64")}\r\n`;
  socket.write(
    `CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n${auth}\r\n`,
  );
  const head = await new Promise<string>((resolve, reject) => {
    let buffer = "";
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString("latin1");
      if (buffer.includes("\r\n\r\n")) {
        socket.off("data", onData);
        resolve(buffer);
      }
    };
    socket.on("data", onData);
    socket.once("error", reject);
    socket.once("close", () =>
      reject(new Error("The proxy closed the connection.")),
    );
  });
  const status = /^HTTP\/\d\.\d (\d{3})/.exec(head)?.[1];
  if (status !== "200") {
    socket.destroy();
    const error = new Error(
      `Proxy refused to open a tunnel: ${status ?? "no answer"}`,
    );
    (error as { code?: string }).code = "ERR_PROXY_TUNNEL";
    throw error;
  }
  return socket;
}

/** The outbound network service, plus the admin-facing tests and the export. */
/** Resolve the translatable `title` and `group` of a provider's file, leaving every other field as given. */
function resolveArtifactTexts(item: unknown): unknown {
  if (typeof item !== "object" || item === null) return item;
  const texts = Object.entries(item).flatMap(([key, value]) =>
    (key === "title" || key === "group") && isMessageRef(value)
      ? [[key, resolveText(value)]]
      : [],
  );
  return { ...item, ...Object.fromEntries(texts) };
}

/** Keep the first file of every key. */
function firstOfEach({
  artifacts,
  keyOf,
}: {
  artifacts: readonly OfflineArtifact[];
  keyOf: (artifact: OfflineArtifact) => string;
}): OfflineArtifact[] {
  const seen = new Set<string>();
  return artifacts.filter((artifact) => {
    const key = keyOf(artifact);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function createNetworkService({
  loadConfig,
  secrets,
  listArtifacts,
  userAgent,
  transport = createTransport(),
  tuning = DEFAULT_TUNING,
  sleep,
  logWarn = () => {},
}: NetworkServiceDeps): OutboundNetworkService & {
  testDownload: (input: {
    url: string;
    onlyRuleId?: string;
  }) => Promise<TestDownloadResult>;
  testMirrorRule: (input: {
    ruleId: string;
    sampleUrl?: string;
  }) => Promise<TestDownloadResult>;
  testTlsHost: (input: {
    host: string;
    port: number;
  }) => Promise<TlsTestResult>;
  listOfflineArtifacts: () => Promise<OfflineArtifact[]>;
  exportOfflineBundle: () => Promise<OfflineBundleExport>;
} {
  const resolveCredential = async ({ rule }: { rule: MirrorRule }) => {
    try {
      const value = await secrets.resolveSecret({
        name: rule.credentialsSecretName!,
      });
      return credentialHeader({ rule, secretValue: value });
    } catch {
      throw new CredentialError(
        `The secret "${rule.credentialsSecretName}" of the mirror rule "${rule.name || unknownName({ thing: "rule" })}" could not be read. Check that it exists.`,
      );
    }
  };
  const downloader = createDownloader({
    loadConfig,
    transport,
    userAgent,
    tuning,
    ...(sleep === undefined ? {} : { sleep }),
    resolveCredential,
  });

  /** A small-call fetch: proxy + trusted certificates, optional mirrors. */
  function externalFetch({
    userAgent: agent,
    timeoutMs,
    maxResponseBytes,
    useMirrors = false,
  }: ExternalFetchOptions): (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => Promise<Response> {
    return async (input, init = {}) => {
      const config = await loadConfig();
      const original =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const method = (init.method ?? "GET").toUpperCase();
      const candidates =
        useMirrors && method === "GET"
          ? candidatesFor({ url: original, config })
          : [{ url: original, ruleId: undefined, direct: true }];
      const base = createExternalFetch({
        proxyUrl: config.proxyUrl,
        noProxy: config.noProxy,
        userAgent: agent,
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
        ...(maxResponseBytes === undefined ? {} : { maxResponseBytes }),
      });
      let lastError: unknown;
      for (const [index, candidate] of candidates.entries()) {
        const last = index === candidates.length - 1;
        try {
          const headers = new Headers(init.headers);
          const rule = config.rules.find((r) => r.id === candidate.ruleId);
          if (rule?.credentialsSecretName !== undefined) {
            const credential = await resolveCredential({ rule });
            headers.set(credential.name, credential.value);
          }
          const response = await base(candidate.url, { ...init, headers });
          if (!last && (response.status >= 500 || response.status === 404)) {
            await response.body?.cancel();
            continue;
          }
          return response;
        } catch (error) {
          lastError = error;
          if (last) throw error;
        }
      }
      throw lastError;
    };
  }

  function buildPlan({
    url,
    config,
  }: {
    url: string;
    config: NetworkConfig;
  }): DownloadPlan {
    const candidates = candidatesFor({ url, config });
    let proxyHost: string | undefined;
    let source: "settings" | "environment" | "none" = "none";
    try {
      const resolved = resolveEgressProxy({
        url: new URL(url),
        proxyUrl: config.proxyUrl,
        noProxy: config.noProxy,
      });
      source = resolved.source;
      if (resolved.proxy !== undefined)
        proxyHost = new URL(resolved.proxy).host;
    } catch {
      // An invalid URL has no proxy; the candidates are empty-ish below.
    }
    return {
      original: url,
      candidates: candidates.map((candidate) => {
        const rule = config.rules.find((r) => r.id === candidate.ruleId);
        return {
          url: candidate.url,
          ...(rule === undefined ? {} : { mirrorRuleId: rule.id }),
          ...(rule === undefined || rule.name === ""
            ? {}
            : { mirrorRuleName: rule.name }),
          direct: candidate.direct,
          sendsCredentials: rule?.credentialsSecretName !== undefined,
        };
      }),
      proxy: {
        used: proxyHost !== undefined,
        ...(proxyHost === undefined ? {} : { host: proxyHost }),
        source,
      },
      trustedCertificateCount: config.trustedPem.length,
      allowDirectFallback: config.allowDirectFallback,
    };
  }

  async function probeAll({
    url,
    config,
    only,
  }: {
    url: string;
    config: NetworkConfig;
    only?: (candidate: { ruleId: string | undefined }) => boolean;
  }): Promise<TestDownloadResult> {
    const plan = buildPlan({ url, config });
    const probes: ProbeResult[] = [];
    for (const candidate of candidatesFor({ url, config })) {
      if (only && !only(candidate)) continue;
      const started = performance.now();
      const outcome = await downloader.probe({ candidate, config });
      probes.push({
        url: candidate.url,
        ...(candidate.ruleId === undefined
          ? {}
          : { mirrorRuleId: candidate.ruleId }),
        direct: candidate.direct,
        ok: outcome.ok,
        ...(outcome.status === undefined ? {} : { status: outcome.status }),
        durationMs: Math.round(performance.now() - started),
        ...(outcome.error === undefined
          ? {}
          : {
              kind: outcome.error.kind,
              message: outcome.error.message,
              hint: downloadErrorHint({ kind: outcome.error.kind }),
            }),
      });
    }
    return { plan, probes };
  }

  async function testDownload({
    url,
  }: {
    url: string;
  }): Promise<TestDownloadResult> {
    return probeAll({ url, config: await loadConfig() });
  }

  async function testMirrorRule({
    ruleId,
    sampleUrl,
  }: {
    ruleId: string;
    sampleUrl?: string;
  }): Promise<TestDownloadResult> {
    const config = await loadConfig();
    const rule = config.rules.find((r) => r.id === ruleId);
    if (rule === undefined) {
      throw new Error(
        "That mirror rule is not saved yet. Save the settings first.",
      );
    }
    // Test THIS rule even when it is disabled or shadowed: only it, no fallback.
    const isolated: NetworkConfig = {
      ...config,
      rules: [{ ...rule, enabled: true }],
      allowDirectFallback: false,
    };
    const url = sampleUrl ?? rule.match;
    return probeAll({
      url,
      config: isolated,
      only: (candidate) => candidate.ruleId === rule.id,
    });
  }

  async function testTlsHost({
    host,
    port,
  }: {
    host: string;
    port: number;
  }): Promise<TlsTestResult> {
    const config = await loadConfig();
    const { proxy } = resolveEgressProxy({
      url: new URL(`https://${host}:${port}`),
      proxyUrl: config.proxyUrl,
      noProxy: config.noProxy,
    });
    const ca = [...tls.rootCertificates, ...config.trustedPem];
    let tunnel: net.Socket | undefined;
    const targets: Array<string | undefined> = [];
    try {
      if (proxy === undefined) {
        // Direct: resolve once, refuse cloud-metadata / link-local targets.
        const { addresses } = await resolveAndValidateAddresses({
          host,
          denyCidrs: DEFAULT_EGRESS_DENY_CIDRS,
        });
        targets.push(...addresses.map((entry) => entry.address));
      } else {
        tunnel = await connectThroughProxy({
          proxy: new URL(proxy),
          host,
          port,
        });
        targets.push(undefined);
      }
      const handshake = (target: string | undefined) =>
        new Promise<tls.TLSSocket>((resolve, reject) => {
          const connection = tls.connect({
            ...(tunnel === undefined
              ? { host: target ?? host, port }
              : { socket: tunnel }),
            servername: net.isIP(host) === 0 ? host : undefined,
            ca,
            // Capture the chain even when it does not validate: the verdict is
            // read from `authorized` below.
            rejectUnauthorized: false,
          });
          connection.setTimeout(TLS_TEST_TIMEOUT_MS, () => {
            connection.destroy(
              new Error("Timed out during the TLS handshake."),
            );
          });
          connection.once("secureConnect", () => resolve(connection));
          connection.once("error", reject);
        });
      let socket: tls.TLSSocket | undefined;
      let lastError: unknown;
      for (const target of targets) {
        try {
          socket = await handshake(target);
          break;
        } catch (error) {
          lastError = error;
        }
      }
      if (socket === undefined) throw lastError;
      const chain: X509Certificate[] = [];
      const seen = new Set<string>();
      let current: tls.DetailedPeerCertificate | undefined =
        socket.getPeerCertificate(true);
      while (current && current.raw && !seen.has(current.fingerprint256)) {
        seen.add(current.fingerprint256);
        chain.push(new X509Certificate(current.raw));
        const next: tls.DetailedPeerCertificate | undefined =
          current.issuerCertificate;
        current = next === current ? undefined : next;
      }
      const authorized = socket.authorized;
      const reason = socket.authorizationError;
      socket.destroy();
      const error = authorized ? undefined : String(reason ?? "unknown");
      return {
        host,
        port,
        validates: authorized,
        ...(error === undefined ? {} : { error }),
        ...(authorized
          ? {}
          : { hint: downloadErrorHint({ kind: "tls-untrusted" }) }),
        chain: chain.map((certificate) => describeX509({ certificate })),
        viaProxy: proxy !== undefined,
      };
    } finally {
      tunnel?.destroy();
    }
  }

  async function listOfflineArtifacts(): Promise<OfflineArtifact[]> {
    const config = await loadConfig();
    const result: OfflineArtifact[] = [];
    for (const { id: providerId, owner, provider } of listArtifacts()) {
      let listed: readonly unknown[];
      try {
        listed = await provider.list({
          signal: AbortSignal.timeout(LIST_ARTIFACTS_TIMEOUT_MS),
        });
      } catch (error) {
        logWarn(
          `Pinned artifacts of ${providerId} could not be listed: ${String(error)}`,
        );
        continue;
      }
      for (const item of listed) {
        const parsed = PinnedArtifactSchema.safeParse(
          resolveArtifactTexts(item),
        );
        if (!parsed.success) {
          logWarn(`Ignoring an invalid pinned artifact of ${providerId}.`);
          continue;
        }
        const first = candidatesFor({ url: parsed.data.url, config })[0];
        result.push({
          ...parsed.data,
          owner,
          ownerLabel: resolveText(provider.label),
          filename: artifactFilename({
            id: parsed.data.id,
            url: parsed.data.url,
          }),
          effectiveUrl: first?.url ?? parsed.data.url,
        });
      }
    }
    // Several entries of one group can pin the same file: list it once there.
    const unique = firstOfEach({
      artifacts: result,
      keyOf: (artifact) =>
        `${artifact.owner}/${artifact.group ?? artifact.ownerLabel}:${artifact.sha256}:${artifact.url}`,
    });
    return unique.toSorted((a, b) =>
      `${a.owner}/${a.id}`.localeCompare(`${b.owner}/${b.id}`),
    );
  }

  async function exportOfflineBundle(): Promise<OfflineBundleExport> {
    // A file two groups share is downloaded once.
    const list = firstOfEach({
      artifacts: await listOfflineArtifacts(),
      keyOf: (artifact) => `${artifact.sha256}:${artifact.url}`,
    });
    const manifest = buildOfflineManifest({ artifacts: list });
    return {
      manifest: JSON.stringify(manifest, null, 2),
      script: buildOfflineScript({ manifest }),
      artifactCount: list.length,
    };
  }

  return {
    fetchVerified: (input: FetchVerifiedInput) =>
      downloader.fetchVerified(input),
    planDownload: async ({ url }) =>
      buildPlan({ url, config: await loadConfig() }),
    externalFetch,
    testDownload,
    testMirrorRule,
    testTlsHost,
    listOfflineArtifacts,
    exportOfflineBundle,
  };
}
