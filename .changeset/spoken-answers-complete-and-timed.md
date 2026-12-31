---
"@checkstack/voice-backend-api": minor
"@checkstack/voice-common": minor
"@checkstack/voice-twilio-backend": patch
"@checkstack/voice-sip-backend": patch
"@checkstack/voice-backend": patch
"@checkstack/ai-backend": patch
---

Spoken answers of the call assistant are said to their end. Before, everything after 45 words was left out, often the
answer to the second half of a question. When a very long answer is still shortened, the call's details say what was
left out.

The assistant no longer names a clock time while the time zone of the person is not known. Such an answer is asked for
again and says how long ago something happened. It also keeps the start of the problem apart from how long the whole
system has been degraded.

German refusals and changes of mind are understood: "ich übernehme das nicht" or "ich übernehme das, ach nein, geben
Sie es weiter" no longer acknowledges the alert. Only a short, plain answer is taken by its phrase alone; a longer one
is decided by the assistant, when the flow uses it.

Answers come faster with models that used to write their answer as plain text first, because the first request already
requires a proper one. A test call no longer mixes sample data the flow never mentions into the assistant's answers.
