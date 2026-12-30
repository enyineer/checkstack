---
title: "Guarded outbound HTTP"
description: "createGuardedFetch issues SSRF-guarded HTTP requests to attacker-influenced URLs, pinning each connection to the validated IP."
---

Use `createGuardedFetch` from `@checkstack/backend-api` whenever a backend plugin sends an HTTP request to a URL that a user, a config, or a remote server controls (a webhook target, a scrape endpoint, a vendor base URL). It returns a function with the `fetch` signature, so you can hand it anywhere a `fetch` is expected.

## Usage

```ts
import {
  createGuardedFetch,
  DEFAULT_EGRESS_DENY_CIDRS,
  GuardedFetchError,
} from "@checkstack/backend-api";

const guardedFetch = createGuardedFetch({
  logger,
  denyCidrs: DEFAULT_EGRESS_DENY_CIDRS, // cloud-metadata + link-local + IPv6 ULA
  maxRedirects: 20, // 0 hands the first 3xx back unfollowed
});

try {
  const response = await guardedFetch(config.url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
} catch (error) {
  if (error instanceof GuardedFetchError) {
    // The URL, a resolved address, or a redirect hop was refused.
  }
}
```

## What the guard enforces

- Only `http:` and `https:` URLs are requested.
- The host is resolved and the request is refused when ANY resolved address falls in `denyCidrs`. IPv6 spellings of a denied IPv4 address (`::ffff:a9fe:a9fe`, NAT64, 6to4, Teredo) are matched against the IPv4 ranges.
- Redirects are followed manually, up to `maxRedirects`. Every hop is re-resolved and re-validated, methods are rewritten like `fetch` (POST to GET on 301/302, anything but HEAD to GET on 303, 307/308 replay), and `Authorization`, `Proxy-Authorization`, and `Cookie` are dropped when a hop crosses origins.

## DNS-rebind pinning

By default each hop is sent through a pinned transport built on `node:http` / `node:https`. The host is resolved once, every returned address is validated, and the socket's `lookup` returns only that validated set. The connection therefore goes to exactly the IP that was checked: a short-TTL name cannot answer an allowed address to the guard and `169.254.169.254` or loopback to the socket.

The URL keeps its hostname, so the `Host` header, TLS SNI, certificate verification, and `Response.url` are the same as with `fetch`. The returned value is a real `Response`:

- Status, status text, and every header (multiple `set-cookie` values are preserved).
- A streaming body, decoded from `gzip`, `deflate`, `br`, or `zstd` like `fetch` does.
- `fetch`'s default request headers (`accept`, `accept-encoding`, `user-agent`) when you do not set them.
- String, `Uint8Array`, `ArrayBuffer`, `URLSearchParams`, `FormData`, and `Blob` request bodies.
- An abort through `init.signal` rejects with the signal's reason (for example a `TimeoutError` from `AbortSignal.timeout`), before or during the body.

Each request opens a fresh connection (no keep-alive pool), so a socket opened under one guard's denylist is never reused under another.

A `tls` option on the request (`ca`, `cert`, `key`, `rejectUnauthorized`) applies to the pinned connection, so a client certificate or a private CA works with the guard.

## When native fetch is used instead

Two cases keep Bun's native `fetch` for a hop. The host is still validated before every hop, but `fetch` resolves the name again, so a narrow DNS-rebind window remains:

- **An environment egress proxy applies.** When `HTTP_PROXY` or `HTTPS_PROXY` is set (either case) and `NO_PROXY` does not exempt the target, the request goes through `fetch`, which honors those variables. The proxy resolves the name itself and is the egress boundary, so deployments that can only reach the internet through a proxy keep working.
- **You inject `fetchImpl`.** Tests inject a stub here. The HTTP health check also passes native `fetch` on purpose, because it needs HTTP/2 and `fetch`'s connection reuse for its timing model.

> [!IMPORTANT]
> Do not pass `fetchImpl: fetch` in production code just to get `fetch` semantics. It reopens the DNS-rebind window. Inject `fetchImpl` only from tests, and only when the caller genuinely depends on a `fetch`-only feature.

## Signature

```ts
function createGuardedFetch(options: {
  logger: Logger;
  denyCidrs?: readonly string[]; // default DEFAULT_EGRESS_DENY_CIDRS
  lookupFn?: GuardedLookupFn; // DNS seam for tests
  maxRedirects?: number; // default 5
  fetchImpl?: typeof fetch; // opt out of pinning (tests, health check)
  proxyEnv?: Readonly<Record<string, string | undefined>>; // default process.env
}): typeof fetch;
```

The lower-level `resolveAndValidateAddresses({ host, denyCidrs, lookupFn })` returns every validated address for a host (or throws `SsrfBlockedError`) if you need to pin a non-HTTP connection yourself.
