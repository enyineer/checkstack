---
title: "Connect Twilio for voice calls"
description: "Let Checkstack phone people through your Twilio account: credentials, the public webhook address, signature checks and a test call."
---

The **Twilio** phone provider places phone calls through your Twilio account. The callee hears the call flow's prompts and can press keys ("press 1 to acknowledge") or, in a listen step, answer by speaking; Twilio recognizes the words and Checkstack acts on them. This page covers what to prepare in Twilio and what to enter in Checkstack.

## Before you start

You need:

- a Twilio account with a **voice-capable phone number** (the number calls come from). A trial account works, but it can only call numbers you have verified and plays a short trial message first;
- the **Account SID** and **Auth token** (Twilio console, Account info);
- a **public https address** of your Checkstack instance that Twilio can reach, for example `https://checkstack.example.com`. Twilio fetches what to say next from Checkstack while the call is running, so a private address does not work.

> [!IMPORTANT]
> Twilio calls your instance back for every step of a call. If the address is wrong or blocked, the phone rings but the callee hears an error message and the call ends as failed. Test it (below) before you rely on it for paging.

## Settings

Open **Settings > Organization > Voice calls > Phone provider**, choose **Twilio** and fill in:

| Setting | Meaning |
|---------|---------|
| Account SID | Starts with `AC`. |
| Auth token | Always required: Twilio signs every webhook with it. Store it as a secret and reference it as `${{ secrets.NAME }}`. It is never shown again or written to logs. |
| API key SID and secret | Optional. When set, calls are created with the API key (revocable on its own) while the auth token is still used to verify webhooks. Set both or neither. |
| From number | Your Twilio number in international form, for example `+14155550100`. |
| Public base URL | The https address of this instance. Twilio's webhooks go to `<base URL>/api/voice-twilio/hooks/...`. |
| Voice | Optional Twilio voice, for example `Polly.Joanna`. Empty picks a voice that matches the call's language. |
| Ring timeout | Give up when nobody answers within this many seconds. |

To keep a saved token or key, leave its field blank. Any other field you empty is removed.

Then make Twilio the **active** provider. Use **Test** on the provider: with no phone number it checks the credentials without calling anyone; with a number it places a short call that says one sentence, at most one every half minute.

## Webhook address and signatures

Checkstack gives Twilio three addresses for each call, all under your public base URL:

| Address | Called when |
|---------|-------------|
| `/api/voice-twilio/hooks/twiml` | The call is answered: returns what to say first. |
| `/api/voice-twilio/hooks/gather` | The callee pressed a key, spoke, or stayed silent: returns what comes next. |
| `/api/voice-twilio/hooks/status` | The call rings, ends, is busy, unanswered or fails. |

You do not configure these in the Twilio console: Checkstack sends them with each call. What you must ensure is that `https://<your instance>/api/voice-twilio/hooks/` is reachable from the internet (reverse proxies and firewalls must pass POST requests to it).

Every request is checked against Twilio's `X-Twilio-Signature` header, computed with your auth token over the exact public URL and the form fields. A request with a missing or wrong signature, a different account, an unknown call or an already handled step is refused, and nothing about the call is revealed to it. Because the signature covers the **public** URL, the **Public base URL** must match the address Twilio really uses (including `https`, host and any path prefix your proxy keeps).

## Troubleshooting

| Symptom | Likely cause |
|---------|--------------|
| Test says "Twilio answered HTTP 401 (Twilio error 20003)" | Wrong Account SID or auth token. |
| Test call works but real calls fail with "an application error" | Twilio cannot reach the public base URL, or the URL does not match what Twilio sees, so signatures fail. Check the proxy and the setting. |
| Call ends as `failed` with "Twilio answered HTTP 400" | The number is not allowed: a trial account calling an unverified number, or a country your account has no permission for (Twilio console, Voice, Geo permissions). |
| Callee hears the prompt but pressing keys does nothing | A proxy removed the request body, or the call was transferred through a system that eats keypad tones. |
| Calls stay in "placing" | Checkstack never heard from Twilio. After about 20 minutes the call is closed as failed with "no result from provider". |
