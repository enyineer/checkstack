# @checkstack/notification-webhook-backend

## 0.1.19

### Patch Changes

- Updated dependencies [8b8bc53]
  - @checkstack/backend-api@0.38.0
  - @checkstack/notification-backend@1.8.18

## 0.1.18

### Patch Changes

- @checkstack/notification-backend@1.8.17

## 0.1.17

### Patch Changes

- @checkstack/backend-api@0.37.1
- @checkstack/notification-backend@1.8.16

## 0.1.16

### Patch Changes

- Updated dependencies [698bd63]
  - @checkstack/notification-backend@1.8.15

## 0.1.15

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [114acf5]
- Updated dependencies [4a4dce4]
  - @checkstack/common@0.25.0
  - @checkstack/backend-api@0.37.0
  - @checkstack/notification-backend@1.8.14

## 0.1.14

### Patch Changes

- b946952: Close the DNS-rebind window on notification delivery to user-supplied URLs.

  The Webhook, Discord, Slack, Gotify, and Backstage channels now deliver through the new `createWebhookFetch` helper (exported from `@checkstack/notification-backend`), built on the platform guarded fetch: the host is resolved once, validated against the same webhook egress denylist as `validateWebhookUrl`, and the connection is pinned to exactly the validated IP. A short-TTL name can no longer pass the pre-flight with a public address and then connect to loopback or the cloud-metadata endpoint. Any 3xx response still fails the delivery closed instead of being followed.

  `postJson` accepts a new optional `fetchImpl`, and each of these strategies is now built by a factory that takes an optional `egress` seam (`lookupFn` / `fetchImpl`) so tests no longer need real DNS. No configuration change is required; deliveries through an `HTTP(S)_PROXY` keep using the proxy as before.

- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
  - @checkstack/backend-api@0.36.0
  - @checkstack/notification-backend@1.8.13
  - @checkstack/common@0.24.1

## 0.1.13

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4
  - @checkstack/notification-backend@1.8.12

## 0.1.12

### Patch Changes

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/backend-api@0.35.3
  - @checkstack/notification-backend@1.8.11

## 0.1.11

### Patch Changes

- Updated dependencies [68ef4b2]
  - @checkstack/backend-api@0.35.2
  - @checkstack/notification-backend@1.8.10

## 0.1.10

### Patch Changes

- @checkstack/notification-backend@1.8.9

## 0.1.9

### Patch Changes

- @checkstack/notification-backend@1.8.8
- @checkstack/backend-api@0.35.1

## 0.1.8

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/backend-api@0.35.0
  - @checkstack/notification-backend@1.8.7

## 0.1.7

### Patch Changes

- @checkstack/notification-backend@1.8.6
- @checkstack/backend-api@0.34.1

## 0.1.6

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/backend-api@0.34.0
  - @checkstack/common@0.23.0
  - @checkstack/notification-backend@1.8.5

## 0.1.5

### Patch Changes

- @checkstack/backend-api@0.33.0
- @checkstack/common@0.22.0
- @checkstack/notification-backend@1.8.4

## 0.1.4

### Patch Changes

- @checkstack/notification-backend@1.8.3

## 0.1.3

### Patch Changes

- Updated dependencies [d00e099]
  - @checkstack/backend-api@0.33.0
  - @checkstack/common@0.22.0
  - @checkstack/notification-backend@1.8.2

## 0.1.2

### Patch Changes

- @checkstack/notification-backend@1.8.1
- @checkstack/backend-api@0.32.1

## 0.1.1

### Patch Changes

- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0
  - @checkstack/notification-backend@1.8.0

## 0.1.0

### Minor Changes

- 43e4484: Add a generic outgoing webhook notification channel. Each user registers their
  own URL; Checkstack POSTs a stable, versioned JSON envelope for every
  notification they are subscribed to. User-supplied URLs are guarded against SSRF
  with the platform egress guard (blocking loopback, `0.0.0.0/8`, cloud-metadata,
  link-local, and IPv6 ULA hosts, while allowing internal RFC1918 receivers) plus
  `redirect: "error"`, and an optional shared secret enables HMAC-SHA256 request
  signing via the `X-Checkstack-Signature` header.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

### Patch Changes

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/backend-api@0.31.1
  - @checkstack/notification-backend@1.7.0
