---
title: Outbound network and verified downloads
description: "How a backend plugin downloads a pinned file or calls the public internet: the verified download service, TLS trust and the pinned artifact list."
---

A backend plugin never downloads a file with its own `fetch`. It uses the outbound network service of the `outbound-proxy` plugin, which applies the admin's mirror rules, proxy, trusted certificates and mirror credentials, retries with backoff, resumes interrupted transfers, streams the body, and verifies the pinned SHA-256 and size.

## The service

```ts
import { outboundNetworkRef, DownloadError } from "@checkstack/outbound-proxy-backend-api";

env.registerInit({
  deps: { network: outboundNetworkRef },
  init: async ({ network }) => {
    env.registerWorker({
      id: "download-model",
      label: "Download a speech model",
      payload: z.object({}),
      staleAfterSeconds: "never",
      handler: async () => {
        const stream = await network.fetchVerified({
          url: "https://huggingface.co/ggml/resolve/main/ggml-small.bin",
          sha256: "<64 lower-case hex characters>",
          size: 487_601_967,
          onProgress: ({ receivedBytes, totalBytes }) => report(receivedBytes, totalBytes),
        });
        // Pipe to a temporary file; keep it only when the stream ends without an error.
      },
    });
  },
});
```

The contract:

```ts
interface OutboundNetworkService {
  fetchVerified(input: {
    url: string;
    sha256: string;
    size?: number;
    onProgress?: (progress: { receivedBytes: number; totalBytes: number | undefined }) => void;
    signal?: AbortSignal;
  }): Promise<ReadableStream<Uint8Array>>;
  planDownload(input: { url: string }): Promise<DownloadPlan>;
  externalFetch(options: {
    userAgent: string;
    timeoutMs?: number;
    useMirrors?: boolean;
  }): (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}
```

- `fetchVerified` resolves once a candidate URL answered successfully, so an unreachable host, an untrusted certificate or a 404 rejects with a `DownloadError`. A mismatch found at the end (checksum, size) errors the stream with a `DownloadError`: treat a stream error as "discard what you wrote". A body that grows past the pinned size is cut at once.
- The first enabled mirror rule that matches wins; the original URL follows only when **Use the original address when a mirror fails** is on.
- `planDownload` returns the URLs a download would try, without fetching anything (used by the UI preview).
- `externalFetch` is for small, unpinned calls (an update check, a usage report). It applies the proxy and trusted certificates, and with `useMirrors` rewrites a GET.

### Errors

`DownloadError` carries what an admin needs: `kind`, `effectiveUrl` (the last URL tried), `originalUrl`, `mirrorRuleId` (when a mirror was used), `status`, every `attempts` entry, and a `hint`.

| `kind` | Meaning |
| --- | --- |
| `dns`, `connect`, `timeout` | The host could not be reached |
| `tls-untrusted` | The certificate is not trusted: add the CA under Trusted certificates |
| `tls-other` | Expired certificate, name mismatch, handshake failure |
| `proxy`, `proxy-auth` | The proxy is unreachable or refused (407) |
| `unauthorized`, `forbidden`, `not-found`, `http` | The server's answer (401, 403, 404/410, other) |
| `checksum-mismatch`, `size-mismatch` | Bytes received are not the pinned file; discarded |
| `config` | Bad pin or URL, or the mirror credential secret cannot be read |
| `aborted` | The caller canceled |

Transient failures (connection errors, 429, 5xx, a proxy 502 to 504) are retried with exponential backoff and jitter; 401, 403, 404, TLS and checksum failures are not.

## Pinned artifacts and the offline bundle

A feature lists the files it downloads so an admin can export them:

```ts
import { pinnedArtifactExtensionPoint } from "@checkstack/outbound-proxy-backend-api";

env.getExtensionPoint(pinnedArtifactExtensionPoint).register({
  id: "speech-models",
  label: "Speech models", // shown in the offline bundle export
  list: () => [
    {
      id: "whisper-small",
      url: "https://huggingface.co/ggml/resolve/main/ggml-small.bin",
      sha256: "<64 lower-case hex characters>",
      size: 487_601_967,
      license: "MIT",
      title: "Whisper small", // in words, never a file name
      group: "Whisper", // optional: one row per group on the page
    },
  ],
});
```

A provider has a local `id` (qualified as `<pluginId>.<id>`, unique per plugin: a duplicate throws naming both plugins), a `label` and a `list({ signal })` that may be async. A feature with several catalogs registers one provider per catalog; every provider leaves when its plugin is uninstalled. The contract package (`@checkstack/outbound-proxy-backend-api`) carries the provider and extension-point types only; the registry that holds the providers lives in `@checkstack/outbound-proxy-backend`. `title` is required and says in words what the file is. `group` says what it belongs to when one provider lists files of several things (the provider's `label` when absent); the page shows one row per group. Both are `Text` (a plain string or a message reference); the listing and the export carry the resolved string. An artifact may also carry `platform` (`linux-x64`), `archive` (`{ format, extractPath? }`) and `signatureUrl`.

The export is `{ format: "checkstack-offline-bundle", version: 1, generatedAt, artifacts: [...] }` plus a POSIX shell script that downloads and verifies every file. The schemas are in `@checkstack/outbound-proxy-common` (`PinnedArtifactSchema`, `OfflineManifestSchema`).

## TLS trust for all outbound HTTPS

The outbound-proxy plugin installs a trust provider in `@checkstack/backend-api/host` (`setOutboundTrustProvider`). On every HTTPS request the guarded fetch, `createExternalFetch` and the process-wide `fetch` add the configured certificates to the system roots. The certificates are public data and are read through the platform cache, so a change applies on every instance without a restart; a failing provider falls back to the system roots only.

A client that builds its own TLS (database, LDAP, SMTP, gRPC, health-check collectors) does not get this automatically: it needs its own option, or `NODE_EXTRA_CA_CERTS`.

## Answer size limits

The other server decides how much it sends, so every shared client limits what you can read: `boundedFetch`, `createExternalFetch`, `createGuardedFetch` and the service's `externalFetch` allow 32 MiB by default. Set `maxResponseBytes` when an answer is rightly larger, and use `readTruncatedText` for an answer you only record. Server code never calls the global `fetch`; `scripts/unbounded-response.test.ts` enforces it.

```ts
import { createBoundedFetch } from "@checkstack/backend-api";

const catalogFetch = createBoundedFetch({ maxResponseBytes: 128 * 1024 * 1024 });
```

## Settings and secrets

The settings (`outbound-proxy`, version 2) hold the proxy, `trustedCertificates`, ordered `mirrorRules` and `allowDirectFallback`. A rule's `credentialsSecretName` names a platform secret; naming one is authorized like a `${{ secrets.NAME }}` reference (the outbound network manage rule or the secret-reference rule, plus the caller's read scope on the secret), in the settings `beforeChange` hook, pinned by `mirror-secret-access.test.ts`.

See [Running in a corporate network](/checkstack/user-guide/guides/running-in-a-corporate-network/) for the admin side.


## Test it

Give your plugin a fake network service. A stream that errors stands for a file that does not match its pin:

```ts
import { createTestPlugin, provideService } from "@checkstack/test-utils-backend";
import { outboundNetworkRef } from "@checkstack/outbound-proxy-backend-api";

const t = createTestPlugin({
  plugin,
  services: [
    provideService(outboundNetworkRef, {
      fetchVerified: async () => new Blob(["model"]).stream(),
      planDownload: async () => {
        throw new Error("not used here");
      },
      externalFetch: () => fetch,
    }),
  ],
});
```
