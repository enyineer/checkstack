---
"@checkstack/frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/ui": patch
"@checkstack/common": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/tracestream-frontend": patch
---

Faster first load on slow links: inline small shared chunks (about 570 boot requests become about 190, with a build guard that fails if a singleton module is duplicated), `modulepreload` the App chunk and start the session request at HTML parse time (reused by the auth client, one request), load `rehype-raw` (parse5), Ajv and `fast-xml-parser` on first use, and align `lucide-react` to one version.
