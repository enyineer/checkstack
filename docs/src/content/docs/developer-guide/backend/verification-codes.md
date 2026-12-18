---
title: "Verification codes"
description: "Prove that the signed-in user controls an outside address with a 6-digit code: coreServices.verification issues, stores, limits and audits it."
---

`coreServices.verification` lets a plugin prove that the signed-in user controls something outside Checkstack (a chat account, a Backstage identity, a team room, a phone number). You send a 6-digit code there and the user types it back into Checkstack. The platform service issues the code, stores only a hash of it, expires it, limits guesses and requests, and writes an audit trail. Your plugin only delivers the code, so the service stays free of channel knowledge and every plugin, platform or domain, can use it.

## Issue and confirm

Depend on the service in `registerInit`, issue a code for the signed-in user, deliver it, and confirm what the user types:

```ts
import { coreServices } from "@checkstack/backend-api";

env.registerInit({
  deps: { verification: coreServices.verification },
  init: async ({ verification }) => {
    // 1. The signed-in user asks to connect something.
    const issued = await verification.issue({
      userId: user.id,
      purpose: "notification.identity", // <pluginId>.<what>
      subject: "backstage:user:default/jane", // what is being proven
      requester: { name: user.name, email: user.email },
      action: "send Checkstack alerts to this Backstage user",
      context: { entityRef: "user:default/jane" }, // optional, shown on the confirm screen
    });
    if (!issued.ok) {
      // "rate-limited": ask again after issued.retryAfterMs
      return;
    }
    // 2. You deliver it. issued.message is ready-to-send text:
    // "Jane Doe (jane@acme.com) asked to send Checkstack alerts to this
    // Backstage user. Your Checkstack verification code is 482 913. It
    // expires in 10 minutes. If this wasn't you, ignore this message."
    await sendToBackstage({ text: issued.message });

    // 3. Later, the same signed-in user types the code.
    const result = await verification.confirm({
      userId: user.id,
      purpose: "notification.identity",
      challengeId: issued.challengeId,
      code: input.code,
    });
    if (result.ok) {
      // result.subject and result.context are the values you issued with.
    }
  },
});
```

Return `challengeId` to your frontend and send it back with the typed code. The code itself never leaves your delivery path: never return it to the browser, store it or log it.

## Reference

```ts
interface VerificationService {
  issue(input: {
    userId: string; // only this user may confirm
    purpose: string; // "<pluginId>.<what>", lower case
    subject: string; // what is proven; max 500 chars
    requester: { name: string; email?: string }; // named in the message
    action: string; // completes "<requester> asked to ..."
    context?: Record<string, string>; // non-secret display data, max 20 entries
    ttlMs?: number; // default 10 min, 1 min to 1 h
    maxAttempts?: number; // default 5, max 10
  }): Promise<
    | { ok: true; challengeId: string; code: string; expiresAt: Date; message: string }
    | { ok: false; reason: "rate-limited"; retryAfterMs: number }
  >;

  confirm(input: {
    userId: string;
    purpose: string;
    challengeId: string;
    code: string; // spaces, dashes and dots are ignored
  }): Promise<
    | { ok: true; subject: string; context: Record<string, string> }
    | { ok: false; reason: "wrong"; attemptsLeft: number }
    | { ok: false; reason: "expired" | "locked" | "not-yours" | "not-found" }
  >;

  inspect(input: {
    userId: string;
    purpose: string;
    challengeId: string;
  }): Promise<
    | { status: "pending"; subject: string; context: Record<string, string>; expiresAt: Date; attemptsLeft: number }
    | { status: "not-yours" }
    | undefined
  >;
}
```

`@checkstack/backend-api` also exports `buildVerificationMessage`, `formatVerificationCode` (`482913` to `482 913`) and `normalizeVerificationCode` for callers that word their own message.

| Result | Meaning |
|---|---|
| `wrong` | The code did not match. `attemptsLeft` more tries remain. |
| `locked` | `maxAttempts` wrong codes were entered. Issue a new code. |
| `expired` | The code is past its lifetime. |
| `not-yours` | Another signed-in user tried to confirm. It does not use up an attempt. |
| `not-found` | Unknown, already used, replaced by a newer code, or issued for another purpose. |

## Guarantees

- **Bound to one user.** Only `userId` can confirm. `inspect` shows the challenge only to that user, so a confirm screen can tell anyone else to sign in with the right account.
- **Bound to one purpose.** A code issued for `notification.identity` cannot confirm `statuspage.subscriber`.
- **One open code per (purpose, subject, user).** Issuing again replaces the previous code, so only the newest one works.
- **Single use.** A correct code consumes the challenge. A replayed confirm, even a concurrent one on another pod, gets `not-found`.
- **Hashed at rest.** The `verification_challenges` table (core schema) stores an HMAC-SHA256 of the code, keyed with a pepper derived from `ENCRYPTION_MASTER_KEY` and bound to the challenge id. A database dump alone cannot recover codes. Rotating the master key invalidates open codes and nothing else.
- **Guess limit.** Each confirm spends an attempt atomically in Postgres before comparing, so concurrent guesses across pods never exceed `maxAttempts`. Comparison is constant time.
- **Exact request limits across pods.** One user may request 5 codes per hour, and one subject may receive 3 codes per hour whoever asks, so nobody can flood someone else's inbox. The counters are rows of the `verification_rate_limits` table (core schema), one per limit, in fixed one-hour windows. An issue counts against both limits in one Postgres transaction with an `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` per counter: concurrent requests on any number of pods wait for each other's row lock, so a limit is never exceeded. A refused request is rolled back and counts against neither limit.
- **Audited.** `issued`, `confirmed`, `wrong-code`, `locked`, `expired`, `not-yours` and `rate-limited` events are written to `verification_events` with purpose, subject, user and challenge id, and to the log. The code is never recorded. Events are kept for 90 days.
- **Swept.** The core `verification-sweep` job runs hourly, once per cluster, and deletes expired challenges, audit events past retention and rate-limit windows that are over.

> [!IMPORTANT]
> The message names who asked on purpose. A person who receives a code they did not expect learns who tried to use their address. Keep the requester's name and email in any custom wording.

## Where it is used

- **Chat accounts behind Acknowledge buttons.** An unlinked click on a button in Slack, Discord or Telegram replies (only to the clicker) with a link and a code bound to the Checkstack user the alert was sent to. That user signs in, enters the code, and the chat account is linked (purpose `notification.chat-link`). See [Digests, threads and interactions](/checkstack/developer-guide/backend/notifications/digests-threads-interactions/).
- **Team channels.** A new or re-addressed team channel gets a code through its own strategy; a team manager types it back before the channel receives alerts (purpose `notification.team-channel`, subject `team-channel:<id>`, the context carries an address fingerprint). See [Team channels](/checkstack/developer-guide/backend/notifications/team-channels/).

- **Approving an account link request.** When a new external sign-in matches an existing user's email, the owner of that account can approve it themselves with a code (purpose `auth.link-identity`, subject = the link request id, `userId` = the existing user). The code goes only to a channel that account confirmed before: its verified, non-placeholder email, or a linked chat identity. Channels come from `linkCodeChannelExtensionPoint` (`@checkstack/auth-backend-api`), which notification-backend contributes to, so auth never imports notification code. The code is only accepted in the browser holding the HttpOnly `checkstack_link_flow` cookie set by the sign-in that created the request. See [Connect sign-in methods](/checkstack/user-guide/guides/connect-sign-in-methods/#approve-it-yourself-with-a-code).

## When not to use it

- **Domain ownership.** Custom-domain checks use DNS TXT records, a different mechanism.
- **Sending a code to an address you were just given.** A code proves control of a channel only when the channel was confirmed before. Account linking never sends a code to an email an identity provider asserted.
