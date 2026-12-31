---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": patch
"@checkstack/auth-frontend": patch
---

The "Waiting for approval" page of an account link request now notices when the request is denied ("This wasn't me" or an administrator) and shows "This request was declined" with a way to start over, instead of waiting forever.

- `getPendingLinkByCode` returns `{ status: "none", denied: true }` while the browser's link flow is still valid and its request was denied. `denied` is a new optional output field; the existing shapes are unchanged.
- "This wasn't me" keeps the browser's link flow (it expires on its own) and clears its open code instead of deleting it, so the waiting browser can read the denial. Sending or confirming a code for a denied request still fails with `no-pending-link`.
- The waiting page polls `getPendingLinkByCode` every 5 seconds while the request is pending.
