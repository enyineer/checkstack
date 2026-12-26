import {
  installGlobalFetchTrust,
  setOutboundProxyProvider,
  setOutboundTrustProvider,
} from "@checkstack/backend-api/host";
import { ORPCError } from "@orpc/server";
import {
  coreServices,
  createBackendPlugin,
  resolveCallerReadScope,
} from "@checkstack/backend-api";
import {
  outboundProxyCapabilities,
  outboundProxySettings,
  outboundProxyContract,
  pluginMetadata,
} from "@checkstack/outbound-proxy-common";
import {
  outboundNetworkRef,
  pinnedArtifactExtensionPoint,
} from "@checkstack/outbound-proxy-backend-api";
import { createPinnedArtifactRegistry } from "./artifact-registry";
import { SecretsApi, secretsAccess } from "@checkstack/secrets-common";
import { describePem } from "./certificates";
import {
  decideMirrorSecrets,
  mirrorCallerOf,
  mirrorSecretDenial,
} from "./mirror-secret-access";
import { readNetworkConfig } from "./network-config";
import { createNetworkService } from "./network-service";

type NetworkService = ReturnType<typeof createNetworkService>;
import { createOutboundProxyRouter } from "./router";
import { createTrustProvider } from "./trust-provider";

export {
  decideMirrorSecrets,
  addedSecretNames,
  mirrorCallerOf,
  mirrorSecretDenial,
} from "./mirror-secret-access";
export { createNetworkService } from "./network-service";
export { createDownloader, backoffDelay, credentialHeader } from "./download";
export { createTransport } from "./transport";
export { readNetworkConfig, type NetworkConfig } from "./network-config";
export { classifyStatus, classifyTransportError } from "./classify";
export { describePem, inspectPemText } from "./certificates";

/**
 * The outbound network backend. It owns the network settings (proxy, trusted
 * certificates, mirror rules, upstream fallback), serves the admin tests and
 * the offline bundle export, and provides:
 *
 * - `outboundNetworkRef`: the verified download service features depend on;
 * - the platform-wide extra TLS trust (`setOutboundTrustProvider`), read per
 *   request from the shared settings so every pod applies a change at once;
 * - `pinnedArtifactExtensionPoint`: features list the artifacts they pin.
 */
const noInvalidation = async (): Promise<void> => {};
const noSecretNames = async (): Promise<string[]> => [];

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerCapabilities(Object.values(outboundProxyCapabilities));

    const artifactRegistry = createPinnedArtifactRegistry();
    env.registerExtensionPoint({
      ref: pinnedArtifactExtensionPoint,
      create: artifactRegistry.extensionPoint,
    });

    // Registered here (not in `init`) so the host orders every consumer of the
    // service after this plugin. The real service is built in `init` and the
    // methods delegate to it (a consumer only calls them at run time).
    const bound: { current: NetworkService | undefined } = {
      current: undefined,
    };
    const ready = (): NetworkService => {
      if (bound.current === undefined) {
        throw new Error("The outbound network service is not initialized yet.");
      }
      return bound.current;
    };
    env.registerService({
      ref: outboundNetworkRef,
      impl: {
        fetchVerified: (input) => ready().fetchVerified(input),
        planDownload: (input) => ready().planDownload(input),
        externalFetch: (options) => (input, init) =>
          ready().externalFetch(options)(input, init),
      },
    });

    // The trust cache is created in `init` (it needs the cache manager); the
    // settings hook below only needs a late-bound invalidator.
    let invalidateTrust: () => Promise<void> = noInvalidation;
    let listSecretNames: () => Promise<string[]> = noSecretNames;

    env.registerSettings({
      definition: outboundProxySettings,
      onChange: async () => {
        await invalidateTrust();
      },
      beforeChange: async ({ patch, previous, user, context }) => {
        // Certificates: every PEM must really parse (the schema only checks the shape).
        for (const certificate of patch.trustedCertificates ?? []) {
          try {
            describePem({ pem: certificate.pem });
          } catch {
            throw new ORPCError("BAD_REQUEST", {
              message: `The certificate "${certificate.name}" could not be parsed. Check that it is a complete X.509 certificate.`,
            });
          }
        }
        // Mirror credentials: naming a secret is using it.
        if (patch.mirrorRules === undefined) return;
        const secretReadScope = await resolveCallerReadScope({
          context,
          rule: secretsAccess.secret.read,
        });
        const existing = await listSecretNames();
        const verdict = decideMirrorSecrets({
          caller: mirrorCallerOf(user),
          previous: previous.mirrorRules,
          next: patch.mirrorRules,
          secretReadScope,
          existingSecretNames: existing,
        });
        if (!verdict.allowed) {
          const message = mirrorSecretDenial({ verdict });
          throw new ORPCError(
            verdict.reason === "unknown-secret" ? "BAD_REQUEST" : "FORBIDDEN",
            { message },
          );
        }
      },
    });

    env.registerInit({
      deps: {
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        logger: coreServices.logger,
        settings: coreServices.settings,
        secrets: coreServices.secrets,
        cacheManager: coreServices.cacheManager,
        platformInfo: coreServices.platformInfo,
      },
      init: async ({
        rpc,
        rpcClient,
        logger,
        settings,
        secrets,
        cacheManager,
        platformInfo,
      }) => {
        listSecretNames = () =>
          rpcClient.forPlugin(SecretsApi).listSecretNames();
        const loadConfig = () => readNetworkConfig({ settings });

        const service = createNetworkService({
          loadConfig,
          secrets: secrets.resolver,
          listArtifacts: () => artifactRegistry.registrations(),
          userAgent: () => `checkstack-download/${platformInfo.releaseVersion}`,
          logWarn: (message) => logger.warn(message),
        });
        bound.current = service;

        const trust = createTrustProvider({ loadConfig, cacheManager, logger });
        invalidateTrust = trust.invalidate;
        setOutboundTrustProvider(trust.provider);
        // Bare `fetch` (AI SDKs, sign-in metadata, integrations, ...) trusts them too.
        const restoreFetch = installGlobalFetchTrust();
        env.registerCleanup({
          name: "restore-global-fetch",
          run: async () => {
            restoreFetch();
            setOutboundTrustProvider(undefined);
            setOutboundProxyProvider(undefined);
          },
        });
        setOutboundProxyProvider(async () => {
          const config = await loadConfig();
          return { proxyUrl: config.proxyUrl, noProxy: config.noProxy };
        });

        rpc.registerRouter({
          router: createOutboundProxyRouter({
            service,
            loadConfig,
            loadCertificates: async () => {
              const current = await settings.get(outboundProxySettings);
              return current.trustedCertificates;
            },
          }),
          contract: outboundProxyContract,
        });
      },
    });
  },
});
