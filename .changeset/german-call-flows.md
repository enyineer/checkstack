---
"@checkstack/voice-common": major
"@checkstack/voice-backend-api": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-frontend": minor
"@checkstack/ai-backend": minor
---

Call flows have a language: English or German. A call speaks and listens in the language of the flow it runs, and every text of a flow is written in it. **New call flow** can start from the alert call in German, and the editor says when a German voice or a speech model is missing. Existing flows stay English and say what they said before.

The **Language** setting of the phone channel is gone (a stored value is ignored).

The interpreter's own sentences ("Sorry, I can't answer that.", "Anything else?") are spoken in German in a
German flow, and the call assistant never says a German sentence that claims it acknowledged, escalated or
changed something.

BREAKING CHANGES:
- `SUPPORTED_LOCALES` is removed from `@checkstack/voice-common`. Use `FLOW_LANGUAGES`.
- `thinkingSoundPcm()` in `@checkstack/voice-common` returns a promise. Await it.
