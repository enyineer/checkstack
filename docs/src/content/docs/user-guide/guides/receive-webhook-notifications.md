---
title: "Receive notifications with a webhook"
description: "Send your Checkstack notifications to your own HTTPS endpoint, read the JSON body and check its signature."
---

The webhook channel sends every notification you receive as a JSON request to an address of your choice. Use it to feed a tool that has no Checkstack integration of its own.

## Before you start

Your endpoint must be reachable from the Checkstack server.

## Add your endpoint

1. Open **Settings > Personal > Notification settings** (`/settings/notifications`), choose **Your channels** and expand the **Webhook** card.
2. Enter the address of your endpoint. Only `http` and `https` addresses are accepted.
   The address is stored encrypted and not shown again. Leave the field blank later to keep it.
3. Enter a signing secret. It is optional, but without one your endpoint cannot tell a request from Checkstack from any other request.
4. Click **Save changes**, then **Send test notification**.

## Read the request

Checkstack sends a `POST` request with this JSON body:

```json
{
  "version": 1,
  "timestamp": "2026-07-08T10:00:00.000Z",
  "type": "healthcheck.alert",
  "title": "System health critical: Payments API",
  "body": "Health check **\"HTTP probe\"** on **Payments API** is failing.",
  "importance": "critical",
  "action": { "label": "View failing checks", "url": "https://app/..." },
  "subjects": [
    {
      "kind": "catalog.system",
      "id": "sys-1",
      "name": "Payments API",
      "url": "https://app/sys-1",
      "status": "unhealthy"
    },
    { "kind": "healthcheck.healthcheck", "id": "cfg-9", "name": "HTTP probe" }
  ],
  "source": "Health checks",
  "fields": [{ "name": "Status", "value": "Failing" }],
  "occurredAt": "2026-07-08T09:59:30.000Z",
  "imageUrl": "https://app/chart.png"
}
```

| Field | Meaning |
| --- | --- |
| `version` | Version of this format. New fields keep version 1; ignore fields you do not know. |
| `timestamp` | When the request was sent. |
| `type` | Which kind of notification it is. |
| `title`, `body` | The text. `body` is Markdown. |
| `importance` | `info`, `warning` or `critical`. |
| `action` | Optional link back into Checkstack. |
| `subjects` | What the notification is about. `url` and `status` are optional. |
| `source`, `fields`, `occurredAt`, `imageUrl` | Optional details: who sent it, a list of `{ name, value, inline? }` facts, when the event happened and an image. |

Answer with a `2xx` status. A redirect counts as a failed delivery, so enter the final address.

## Check the signature

With a signing secret, every request carries two headers:

- `X-Checkstack-Timestamp`: seconds since the epoch.
- `X-Checkstack-Signature`: `sha256=<hmac>`, an HMAC-SHA256 with your secret over `<timestamp>.<body>`, where `<body>` is the request body exactly as received.

Compute the same value and compare it in constant time. Reject an old timestamp too, so nobody can send a captured request again:

```ts
import { createHmac, timingSafeEqual } from "node:crypto";

export function isFromCheckstack({
  body,
  headers,
  secret,
}: {
  body: string;
  headers: Headers;
  secret: string;
}): boolean {
  const timestamp = headers.get("x-checkstack-timestamp") ?? "";
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const hmac = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  const expected = Buffer.from(`sha256=${hmac}`);
  const received = Buffer.from(headers.get("x-checkstack-signature") ?? "");
  return received.length === expected.length && timingSafeEqual(received, expected);
}
```

## Which addresses are allowed

Checkstack refuses an address that points at the Checkstack server itself (`127.0.0.0/8`, `::1`, `0.0.0.0/8`), at link-local or cloud metadata addresses, or at IPv6 unique local addresses. Other private addresses (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10`) are allowed, so an endpoint in your own network works.
