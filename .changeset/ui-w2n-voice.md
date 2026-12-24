---
"@checkstack/voice-common": major
"@checkstack/voice-frontend": minor
"@checkstack/voice-backend-api": patch
"@checkstack/voice-backend": patch
"@checkstack/speech-espeak-backend": patch
"@checkstack/speech-flite-backend": patch
"@checkstack/speech-neural-backend": patch
"@checkstack/speech-openai-compatible-backend": patch
"@checkstack/speech-whisper-backend": patch
"@checkstack/voice-sip-backend": patch
"@checkstack/voice-twilio-backend": patch
---

The settings of voice calls stand in the order you set them up: Phone provider, Call flows, Voices, Pronunciations, Assistant. Call flows are a table, and a card on a phone, so a long name no longer breaks in the middle of a word. The "Install a voice" step stands on the same page as the choice of the phone provider, and every text that sends you to another setting is a link.

A card under Voices starts with the languages, how it sounds, the size and where it runs. Requirements, cost, privacy, licenses and the files for an installation without internet access are under "Details". The defaults appear once something is installed.

The call flow editor speaks of steps and answers. A step is called by its title and by what it says, never by its id, and the field for that id is gone. Problems read like `"Press 9" of Ask for a key has no next step`. Texts show "system name" instead of a placeholder in braces, a new step does not open with a list of errors, and the buttons that add a step fit on one line.

A test call says how it ended in words. An entry of the speech library can name how it sounds with the optional field `quality`.

BREAKING CHANGES:

- `renameNodeId` left `@checkstack/voice-common`: ids of steps are not edited any more.
- `formatBytes`, `formatMegabytes` and `sizeText` left `@checkstack/voice-common`: use `formatBytes` of `@checkstack/ui`.
- `nodeTitle` answers "Unknown step" for a type that is not installed, not the id of the type. For the name a person reads use `flowStepName`.
