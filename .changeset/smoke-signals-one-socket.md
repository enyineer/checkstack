---
"@checkstack/signal-frontend": patch
---

A page load opens one signals WebSocket and logs no error. In development, React's StrictMode mounted the provider twice and closed the first socket mid-handshake, which logged "WebSocket is closed before the connection is established" and "SignalProvider: WebSocket error" on every page load. The provider now opens its socket on the next task and closes a socket that is still connecting once it opens, and a closed provider no longer schedules a reconnect.
