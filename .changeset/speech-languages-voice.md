---
"@checkstack/voice-common": major
"@checkstack/voice-backend-api": major
"@checkstack/voice-backend": minor
"@checkstack/voice-frontend": minor
"@checkstack/speech-neural-backend": minor
"@checkstack/speech-flite-backend": major
"@checkstack/speech-espeak-backend": major
"@checkstack/speech-whisper-backend": major
"@checkstack/speech-openai-compatible-backend": major
"@checkstack/voice-twilio-backend": major
---

Speech engine and voice languages are now structured and filterable. A library entry's `languages` is no longer free text: it is `{ kind: "tags", tags: ["en-US", "en-GB"] }`, `{ kind: "many", count?, tags }` or `{ kind: "depends" }` with BCP-47 tags, and a voice may carry a `language` tag. The speech library page names the languages with `Intl.DisplayNames` in the viewer's language, has a **Language** filter, and groups the voices of a model by dialect.

Kokoro gains four British English voices (Emma, Isabella, George, Fable), phonemized with the British dictionary, and an install variant **Multilingual** with Spanish, French, Italian, Brazilian Portuguese and Hindi voices. The variant installs the eSpeak NG entry (GPL-3.0, downloaded on request from Alpine, run as a separate process, never vendored) after the license is acknowledged. Library variants can now be a set of files, carry their own languages and notice, and require other entries; a voice names the file that holds it and is offered only while that file is installed. Voice previews speak a sample in the voice's language. eSpeak lists the languages it names, so the filter can find it.

The Multilingual voices were checked by synthesizing a test text per language with the real model and transcribing it with a multilingual Whisper model: eSpeak NG's phonemes are mapped to Kokoro's symbols with the same replacement table as the reference pipeline (misaki), and symbols the model's vocabulary lacks are dropped. The language filter also finds a language that only another variant offers (for example Spanish on Kokoro) and points to that variant. The eSpeak entry is named "eSpeak NG", and the per-language default engine is picked from a language list instead of typing a locale.

BREAKING CHANGES:
- `SpeechLibraryEntryMeta.languages` changes from `string[]` to the structured value above. Library entries of your own must pass tags (`languages: { kind: "tags", tags: ["en"] }`) instead of display text. Entry metadata is never stored, so no data migration is needed.
