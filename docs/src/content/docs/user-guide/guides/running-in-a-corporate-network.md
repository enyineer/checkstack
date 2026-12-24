---
title: Running in a corporate network
description: Reach the internet through a proxy, trust a private certificate, download from Artifactory or Nexus, and seed a mirror for an air-gapped install.
---

Many networks only allow outbound traffic through a proxy, re-sign HTTPS traffic with a corporate certificate, or allow no internet at all. Checkstack handles all three from one page, **Settings > Platform > Outbound network** (`/settings/outbound-proxy`), so you do not need to bake certificates into images or set environment variables on every pod. You need the `outbound-proxy.settings.manage` access rule, which is part of the administrator role.

The page has these sections: **Proxy**, **Trusted certificates**, **Mirrors**, **When a mirror fails**, **Test a connection** and **Offline bundle**. Changes apply on every server within seconds, without a restart.

## What the settings apply to

| Setting | Applies to |
| --- | --- |
| Proxy | Every file download (speech engines and models, plugin tarballs), the update check and usage reports |
| Trusted certificates | All outbound HTTPS the platform makes: downloads, integrations, notification channels and webhooks, AI providers, sign-in metadata (OIDC, SAML), GitOps providers, secrets backends, update checks and usage reports |
| Mirrors and fallback | File downloads that name a pinned URL, and the update check (GET only) |

Software that does not go through the platform keeps its own settings: the npm registry for script packages (**Settings > Platform > Script packages**, set it to your internal registry), a package manager you run yourself, and satellites (see [Satellites](#satellites-and-other-processes)).

## Proxy

Enter the proxy URL, for example `http://proxy.internal:3128`, and a bypass list for hosts that must connect directly. If the proxy needs credentials, put them in the URL (`http://user:password@proxy.internal:3128`). The URL is stored encrypted and never shown again; leave the field empty to keep it.

If no proxy is set on the page, the standard environment variables apply:

```env
HTTPS_PROXY=http://proxy.internal:3128
NO_PROXY=localhost,.internal
```

## Trusted certificates

A proxy that inspects HTTPS traffic presents its own certificate, signed by a corporate root. Without that root, connections fail with an untrusted-certificate error.

1. Get the root certificate (public part, PEM) from your IT team. The file starts with `-----BEGIN CERTIFICATE-----`.
2. Under **Trusted certificates**, paste it or upload the `.pem`, `.crt` or `.cer` file, then click **Check certificate**.
3. Compare the fingerprint with the one your IT team published, give it a name and click **Trust this certificate**.

The certificates are added to the system roots; public sites keep working. Each entry shows how long the certificate is valid; who it belongs to, who issued it and its SHA-256 fingerprint are under **Details**. Certificates that are expired or expire within 30 days are flagged, with a warning at the top of the section.

> [!WARNING]
> Never paste a private key. A text that contains a `PRIVATE KEY` block is refused and nothing is stored.

To see what a server presents, use **Test a server certificate**: it shows the certificates the server sends and whether they are trusted with the current settings.

Things that bypass the platform read the standard `NODE_EXTRA_CA_CERTS` environment variable instead, set to a PEM file path on the host or in the container:

```env
NODE_EXTRA_CA_CERTS=/etc/ssl/certs/corporate-root.pem
```

Connections that the platform opens itself, outside `fetch`, have their own option **Trust Checkstack's certificates** (on by default, also for existing configurations). With it on, the connection trusts the system roots plus the certificates listed here, read on every connection, so a certificate you add applies without a restart. The option is on:

| Connection | Where to find the option |
| --- | --- |
| HTTP health check | Check configuration |
| PostgreSQL and MySQL health checks | Check configuration (applies when **Use SSL/TLS** is on; a custom CA certificate is added on top) |
| Redis and gRPC health checks | Check configuration (applies when TLS is on) |
| LDAP sign-in | The strategy's **TLS options** under Advanced (applies to `ldaps://` URLs; a custom CA is added on top) |
| Email (SMTP) notification channel | The channel configuration |

Two connections deliberately do not use the list. The **TLS health check** judges a server's certificate against the system roots only, so a certificate from a private CA still shows as untrusted there. Satellites and S3 object storage read their own settings; give a satellite the certificate through `NODE_EXTRA_CA_CERTS`.

## Mirrors

A mirror rule sends downloads for a URL prefix to your own repository. Rules are checked in order and the first enabled match wins.

1. Under **Mirrors**, click **Add rule**, or start from an example.
2. **When the address starts with** is the start of the original address, for example `https://huggingface.co`. **Use this address instead** is where your repository serves it.
3. Optionally pick a **secret** for credentials and choose how it is sent: **Basic** (the secret holds `user:password`) or **Bearer token** (the secret holds the token). Create the secret under **Settings > Organization > Secrets** first. The credentials are sent only to the mirror's own host and are dropped if the mirror redirects elsewhere.
4. Save, then click **Test this rule**: it rewrites a sample URL and sends a HEAD request to the mirror through the proxy and the trusted certificates.

A URL is rewritten by replacing the prefix and keeping the rest. `https://huggingface.co/ggml/resolve/main/m.bin` with the rule above becomes `https://nexus.corp.example/repository/hf-proxy/ggml/resolve/main/m.bin`.

### Artifactory

Create a **Generic** remote repository that proxies the upstream (for example `https://github.com` or `https://huggingface.co`), then:

| Field | Value |
| --- | --- |
| When the address starts with | `https://huggingface.co` |
| Use this address instead | `https://artifactory.corp.example/artifactory/huggingface-remote` |
| Sign in with | A secret holding an access token, sent as **Bearer token** |

### Nexus

Create a **raw (proxy)** repository for the upstream, then:

| Field | Value |
| --- | --- |
| When the address starts with | `https://github.com` |
| Use this address instead | `https://nexus.corp.example/repository/github-proxy` |
| Sign in with | A secret holding `user:password`, sent as **Basic** |

## When a mirror fails

**Use the original address when a mirror fails** controls what happens when a mirror does not have a file or is down. On (the default), the original address is tried next, through the proxy. Turn it off where that address must never be contacted directly: a failing mirror then fails the download with an error that names the mirror and the URL it tried. Downloads that no rule covers still go to their own host.

## Test a download

Enter an address under **Test a connection** and click **Test download**. The page shows which URLs the download would try, in order (mirror first, then the original when fallback is allowed), whether a proxy applies, and the result of a HEAD request to each, with a hint for each failure: a missing certificate, a proxy that wants credentials (407), a 403 or 404 on the mirror, or a name that does not resolve.

## Offline bundle

For an install with no internet access, features list the files they download. The page groups them by what they belong to, for example "Kokoro, 20 files, 97.1 MB, Apache-2.0". Open a group to see each file, with its address and SHA-256 under **Details**. Under **Offline bundle**:

1. Click **File list (JSON)** and **Download script**.
2. On a machine with internet access, run the script. It downloads every file with `curl` and verifies size and SHA-256.

```bash
sh fetch-checkstack-bundle.sh ./bundle
```

3. Upload the files to your mirror at the path the page shows under **Details** as **On your mirror** (the URL a mirror rule would request). Downloads then come from the mirror and are verified against the same checksums.

The manifest is a JSON document (`format: checkstack-offline-bundle`, `version: 1`) listing `id`, `title`, `group`, `platform`, `owner`, `url`, `effectiveUrl`, `sha256`, `size`, `license` and `filename` per file.

> [!NOTE]
> The speech provider library downloads its engines and whisper models through this same network policy, also from the init-container prefetch command, and accepts uploaded files when no download is possible. See [Choose speech providers](/checkstack/user-guide/guides/choose-speech-providers-for-voice-calls/).

## Verifying with real downloads

To prove your network setup end to end, run the smoke test that downloads two real speech artifacts (the Alpine `flite` text-to-speech package, 14 MB, and the whisper.cpp `ggml-tiny.en.bin` speech-to-text model, 78 MB, both pinned by SHA-256). It downloads them through a credentialed mirror (with direct fallback off) and through a real HTTP proxy, stores them in S3 (MinIO) and in a local folder, and then starts a second process that reads them back from storage and re-hashes them. It also checks that a wrong checksum stores nothing and that memory stays bounded while streaming.

The test needs the integration services (`bun run it:up`) and internet access, so it is opt-in:

```bash
CHECKSTACK_IT=1 CHECKSTACK_E2E_NETWORK=1 \
CHECKSTACK_IT_PG_URL=postgres://ituser:it-postgres-pass@127.0.0.1:25432/checkstack_it \
bun test scripts/speech-artifacts-smoke.it.test.ts
```

Each run downloads about 87 MB per path and cleans up the objects, folder and database schema it created. The normal `bun run test` never runs it.

## Satellites and other processes

Satellites and any process that is not the main backend read their own environment. Give a satellite `HTTPS_PROXY`, `NO_PROXY` and `NODE_EXTRA_CA_CERTS` in its container; it does not read these settings.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Untrusted certificate | A proxy re-signs HTTPS. Add its root under **Trusted certificates** and use **Test a server certificate** to confirm. |
| Proxy error (407) | The proxy needs credentials. Put them in the proxy URL. |
| Mirror answers 401 or 403 | Check the secret's value and its type (Basic or Bearer), and that the account may read the path. |
| Mirror answers 404 | Upload the file to the path shown under **Offline bundle**, or allow the original address under **When a mirror fails**. |
| Checksum mismatch | The mirror serves a different file than the pinned one. The bytes were discarded. |
