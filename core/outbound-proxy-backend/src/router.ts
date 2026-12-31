import { ORPCError } from "@orpc/server";
import { extractErrorMessage } from "@checkstack/common";
import {
  implementContract,
  type ContractRouter,
} from "@checkstack/backend-api";
import {
  outboundProxyContract,
  type DescribedCertificate,
  type OutboundProxySettings,
} from "@checkstack/outbound-proxy-common";
import { describePem, inspectPemText } from "./certificates";
import type { ConfigLoader } from "./network-config";
import type { createNetworkService } from "./network-service";

const os = implementContract(outboundProxyContract);

type NetworkService = ReturnType<typeof createNetworkService>;

/**
 * The outbound network router. The settings get / update procedures are
 * implemented by `env.registerSettings`; everything else is served here.
 */
export function createOutboundProxyRouter({
  service,
  loadConfig,
  loadCertificates,
}: {
  service: NetworkService;
  loadConfig: ConfigLoader;
  loadCertificates: () => Promise<OutboundProxySettings["trustedCertificates"]>;
}): Omit<
  ContractRouter<typeof outboundProxyContract>,
  "getOutboundProxySettings" | "updateOutboundProxySettings"
> {
  void loadConfig;
  return os.router({
    planDownload: os.planDownload.handler(({ input }) =>
      service.planDownload(input),
    ),

    testDownload: os.testDownload.handler(async ({ input }) => {
      assertHttpUrl(input.url);
      return service.testDownload(input);
    }),

    testMirrorRule: os.testMirrorRule.handler(async ({ input }) => {
      if (input.sampleUrl !== undefined) assertHttpUrl(input.sampleUrl);
      try {
        return await service.testMirrorRule(input);
      } catch (error) {
        throw new ORPCError("BAD_REQUEST", {
          message: extractErrorMessage(error),
        });
      }
    }),

    testTlsHost: os.testTlsHost.handler(async ({ input }) => {
      try {
        return await service.testTlsHost(input);
      } catch (error) {
        throw new ORPCError("BAD_REQUEST", {
          message: `Could not connect to ${input.host}:${input.port}: ${extractErrorMessage(error)}`,
        });
      }
    }),

    inspectCertificates: os.inspectCertificates.handler(({ input }) =>
      inspectPemText({ text: input.pem }),
    ),

    describeTrustedCertificates: os.describeTrustedCertificates.handler(
      async () => {
        const stored = await loadCertificates();
        return stored.map((certificate): DescribedCertificate => {
          try {
            return {
              id: certificate.id,
              name: certificate.name,
              info: describePem({ pem: certificate.pem }),
            };
          } catch {
            return {
              id: certificate.id,
              name: certificate.name,
              error: "The stored certificate could not be parsed.",
            };
          }
        });
      },
    ),

    listOfflineArtifacts: os.listOfflineArtifacts.handler(() =>
      service.listOfflineArtifacts(),
    ),

    exportOfflineBundle: os.exportOfflineBundle.handler(() =>
      service.exportOfflineBundle(),
    ),
  });
}

function assertHttpUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ORPCError("BAD_REQUEST", {
      message: "Enter a full URL, for example https://example.com/file.",
    });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ORPCError("BAD_REQUEST", {
      message: "Only http:// and https:// URLs can be tested.",
    });
  }
}
