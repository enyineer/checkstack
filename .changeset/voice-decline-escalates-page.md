---
"@checkstack/voice-common": major
"@checkstack/voice-backend": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-frontend": minor
"@checkstack/oncall-common": minor
"@checkstack/oncall-backend": minor
"@checkstack/oncall-frontend": minor
---

Pressing a key in an on-call phone call can now send the page on, and the outcome cards of a call flow are real end cards. `voice.action` has three variants shown as distinct cards: **Acknowledge** (takes the page), **Escalate** (new: moves the page to its next escalation level right away; at the last level the policy's usual end applies, repeat or expire; people still reached at the earlier level can still acknowledge) and **Decline** (only recorded; the level's timer decides, exactly as before). Behaviour is the meaning of the card, never a setting of it. The outcome cards are terminal: they have no `done` output and end the call after their confirmation text. The built-in default flow now reads "Press 1 to acknowledge, press 2 to escalate to the next person, press 9 to repeat", with 2 leading to Escalate and no answer to Hang up; flows already stored are not replaced.

Oncall records "declined on a phone call" and "asked to escalate on a phone call" on the page timeline and shows "Escalated to level 2: Name asked on a phone call". Simultaneous Escalate presses on any pods escalate exactly once (one conditional update claims the page's timer). New hook `oncall.page.declined` and automation trigger "Page declined"; `oncall.page.escalated` gains an optional `reason` (`timeout` or `requested`); the call outcome `escalate` is new on `voice.call.finished`. The migrations add `page_events.notification_id` (nullable, unique per event type) so a call maps back to its page, and rewrite stored call flows (see below).

BREAKING CHANGES:

- `voice.action` no longer has a `done` output (`VOICE_NODE_PORTS.action` is empty, `PORT_DONE` is unused) and `ActionKind` gains `escalate`; `CALL_OUTCOMES` and `PAGE_EVENT_TYPES` gain `escalate`, `declined` and `escalate_requested` (exhaustive switches need new cases).
- Migration `0009_outcome_cards_terminal` converts stored flows: Say cards and a Hang up that followed an outcome card are folded into its confirmation text and removed, which is exact for fixed texts reached only from there. An outcome card that led on to a question, a Pause, an assistant-written Say or a Say shared with other outputs now ends the call after its own confirmation (the decision is unchanged; a notice names the flow).
