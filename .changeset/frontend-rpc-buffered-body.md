---
"@checkstack/frontend": patch
---

Fix every RPC call failing in the browser with `net::ERR_ALPN_NEGOTIATION_FAILED` on an HTTP/1.1 origin. The client re-addresses requests to the versioned API path; it now buffers the request body instead of carrying it over as a stream, which browsers only send over HTTP/2.
