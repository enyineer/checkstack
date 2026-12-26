---
title: "App boot and the bootstrap contract"
description: "How the Checkstack SPA boots: the server-inlined bootstrap blob, non-blocking plugin loading, and skeleton-streamed first paint."
---

You do not need this page to write a plugin. It explains how the admin and
public bundles start up, how the server hands its configuration to the browser,
and why the page of an installed plugin can appear slightly after the shell.

## The bootstrap contract

The backend inlines a small, non-user-specific JSON blob into the served HTML so
the SPA can read its config and plugin list synchronously, with zero network
round-trips, before it renders.

The blob is written as a global immediately before the entry module script:

```html
<script>
  window.__CHECKSTACK_BOOTSTRAP__ = {
    "config": { "baseUrl": "https://app.example.com" },
    "enabledPlugins": [{ "name": "@acme/widget-frontend", "path": "/dist", "version": "1.2.0" }]
  };
</script>
<script type="module" crossorigin src="/mf-entry-bootstrap-...js"></script>
```

- `config` is the same payload `/api/config` returns (the API/WS `baseUrl`, plus
  an opaque `publicHost` hint on a custom-domain public host).
- `enabledPlugins` is the same payload `/api/plugins` returns: the remote
  (installed) frontend plugins to load as Module Federation remotes. It is empty
  on a public host.

The per-user session is deliberately **not** inlined; it stays a better-auth
fetch so the served HTML never carries user-specific data. The HTML is served
`Cache-Control: no-cache` with a strong `ETag` of the final injected bytes (it
changes when an operator installs a plugin; a matching `If-None-Match` gets a
`304`), while the hashed `/assets/*` chunks stay immutably cacheable (see
[Load speed](#load-speed)).

> [!NOTE]
> The Vite dev server serves a static `index.html` with no inlined blob. When
> the global is absent, the frontend falls back to fetching `/api/config` and
> `/api/plugins`.

### Server side

The injection is a pure function, `injectBootstrap`, in `@checkstack/backend`.
It escapes every `<` in the serialized JSON to its unicode escape form so a
value (e.g. a status-page slug) can never break out of the `<script>` element. The SPA
fallback route reads the bundle HTML, injects the blob, and serves it.

### Client side

`@checkstack/frontend-api/host` exposes `readBootstrap()` to the app, which returns the parsed
blob (or `undefined` in dev). It is consumed in two places:

- `main.tsx` reads `config.publicHost` to choose the admin or public bundle, and
  `App` passes `enabledPlugins` to the remote-plugin loader, all without a fetch.
- `RuntimeConfigProvider` seeds its config from the blob. A seeded config whose
  `baseUrl` is the current origin is trivially reachable, so the provider
  renders immediately and skips the reachability probe. A seeded cross-origin
  `baseUrl` (the rare misconfigured `BASE_URL` case) still runs the
  fetch-and-probe path so the loud diagnostic is preserved.
- A server that does not answer `/api/config`, the session or the caller's access
  rules keeps the loading frame on screen. After three seconds it says "Still
  loading...", after five "Checkstack cannot be reached. Trying again..." with
  "Try again now". The app keeps asking with growing waits and opens the page the
  person was on as soon as the server is back. Only an answer of the server (an
  empty session or a 401) counts as signed out.
- A page whose code could not be fetched shows `PageLoadFailure`. While the
  server is away it asks from time to time and loads the page again when it
  answers. When the server answers at once, the page itself is broken and it
  waits for "Reload page", so it never reloads in a loop.

## Plugin loading

`main.tsx` renders the app immediately. `App` then loads the bundled plugins (one
chunk each, in parallel) and after them the installed remotes. The sidebar and
top bar wait behind the boot loader until every bundled plugin is registered and
the caller's access is known. Remotes are not waited for: their routes and
entries appear when they register, so your plugin's page can show up slightly
after the shell. The dev server of a plugin boots the same way.

> [!IMPORTANT]
> The shell renders before the auth plugin registers, so the access API starts as a hook-free placeholder and is then replaced by the real one, which calls hooks. The host registers that placeholder with `placeholderApi(...)` and renders `<PlaceholderApiBoundary>` inside its `<ApiProvider>`, which remounts the whole app once on the swap, so no component ever calls the access API hooks of both implementations. The admin shell mounts its chrome only behind `AccessApiReady` (`core/frontend/src/shell/AccessApiReady.tsx`), which shows the boot loader until the swap has happened, so that remount discards nothing: before it, an already-open command palette closed itself when the auth plugin registered a moment after the click. The same gate also waits for every bundled plugin to have registered and for the caller's access facts to arrive, so the sidebar is complete in the first frame instead of growing entry by entry; runtime remote plugins are not waited for and stream in. Register any other hook-free host default the same way, and never call `useApi(<placeholder ref>)` in a provider above the boundary. `scripts/placeholder-api-boundary.test.ts` checks every frontend for these rules.

> [!TIP]
> Keep the shell's own static imports lean. Importing one provider/hook from a
> package whose barrel is not tree-shakeable drags that package's whole component
> graph into first paint. The shell-imported packages declare `sideEffects` (CSS
> only) so a `SessionProvider` import does not pull, say, an admin settings form.
> Heavy, conditionally-rendered shell content (e.g. the announcement banner's
> Markdown body) is behind `React.lazy`.

## Lean public bundle for public surfaces

A request is a PUBLIC surface when it is a custom-domain host (`publicHost` set)
OR its path matches a backend-advertised public prefix. Plugins declare those
prefixes through the platform's `publicPathExtensionPoint`; the backend returns
them in `/api/config` and the inlined boot blob. `main.tsx` then loads the
minimal `public-app` (no admin app, no plugin loader, no eager plugin
components) for those paths, driving the slug from the URL. A published status
page at `/statuspage/view/:slug` therefore loads none of the admin frontend.

## Skeleton-streamed first paint

There is no SSR; the SPA equivalent of streaming is to render the static shell
chrome immediately and let each region fill via Suspense with skeletons rather
than a full-page spinner:

- A lazily-loaded route page suspends with a content-area `PageSkeleton`, so the
  header and sidebar stay rendered around it.
- The brief pre-providers window (only reached in dev or for a cross-origin
  `baseUrl`) shows a full `ShellSkeleton` instead of a centered spinner.

The inline boot splash in `index.html` (a no-JS, theme-aware spinner) still
covers the window between HTML parse and the first React commit; it is removed
once the app mounts.

## Load speed

The boot path is tuned for slow, high-latency links, where the number of
requests (not the bytes) dominates. Four mechanisms work together.

**Caching.** The backend serves content-hashed files under `/assets/` with
`Cache-Control: public, max-age=31536000, immutable`, so a reload fetches none
of them. Everything without a hash in its name (the HTML shells, `/favicon.svg`,
a remote's `mf-manifest.json` and `remoteEntry.js`) is `no-cache` with a strong
`ETag` derived from the bytes only (never mtimes), so any pod answers a
revalidation with the same `304`. A request for a missing `/assets/...` file is
a hard `404`, never the SPA `index.html`: a stale tab whose HTML names a deleted
hash fails loudly instead of executing HTML as a script. Runtime plugin assets
(`/assets/plugins/<package>/@<version>/<file>`) follow the same rules, and the
per-file `plugins` lookup is cached on the shared platform cache
(`core.plugin-assets` scope) and deleted on every install, update and uninstall.

**Fewer files.** The host build enables Rolldown's
`experimentalInlineCommonChunks` (`maxSize` 30 KB), which copies small shared
chunks into their importers: about 570 boot requests become about 190. Modules
that own state (React, router, query, `@checkstack/frontend-api`, `@checkstack/ui`
providers, the oRPC client, Module Federation) are excluded, and
`chunkSingletonGuardPlugin` fails the build if any of them still lands in more
than one chunk. A new singleton owner belongs in
`core/frontend/src/build/chunk-singleton-guard.ts`.

**Preload and early session.** `bootHintsPlugin` appends, at the end of
`<body>` (after the stylesheet, font preloads and boot-shell style, so first
paint is not delayed), a `modulepreload` for the App chunk's static imports and
an inline script that starts `GET /api/auth/get-session` at parse time. The auth
client reuses that exact response for its first session call (one request, not
two), and the script does nothing on public hosts, public path prefixes or a
cross-origin `baseUrl`. Both live between `admin-hints` markers that
`public.html` strips.

**Lazy heavy dependencies.** `rehype-raw` (parse5), Ajv and `fast-xml-parser`
load on first use (`Markdown` with embedded HTML, `DynamicForm`, an XML result
body) instead of with every plugin entry. `lazy-heavy-deps.guard.test.ts` keeps
them behind `import()`.

```ts
// core/frontend/vite.config.ts
build: {
  rolldownOptions: {
    output: {
      codeSplitting: {
        experimentalInlineCommonChunks: {
          maxSize: 30 * 1024,
          exclude: [...INLINE_COMMON_CHUNKS_EXCLUDE],
        },
      },
    },
  },
},
```
