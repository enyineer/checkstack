---
title: "Choose voices for voice calls"
description: "Install a voice on your servers, connect your own speech server or pick a cloud service, and choose the default per language."
---

Voice calls speak prompts (text to speech) and can listen to spoken answers (speech recognition). **Settings > Organization > Voice calls > Voices** lists every way to do both. Each card starts with the languages, how it sounds, the size and where it runs. **Details** holds what it needs from your servers, what it costs, where the audio goes and the licenses. You need the permission to manage phone providers.

## A voice is required before calls are activated

Checkstack does not ship a speech engine. A phone provider on which Checkstack itself speaks (the SIP trunk) cannot be **activated** until at least one text-to-speech engine can speak:

- a local engine that shows **Ready** on at least one of your servers, or
- a saved connection to your own speech server or to a cloud option (OpenAI).

The Twilio provider speaks through Twilio, so it needs no engine here.

The fastest way to satisfy it is the **Install a voice** step in **Settings > Organization > Voice calls > Phone provider**. One click installs the recommended voice, **Kokoro** (about 95 MB): a natural sounding voice that runs on your CPU. It needs 2 CPU cores (4 are comfortable) and about 1.2 GB RAM on each server that speaks. For a server with little memory **Voices** also offers Flite, a tiny robotic fallback. The step shows the install progress per server (Installing, Ready, or Failed with the reason), and **Use this provider** stays disabled with the reason until a voice is ready. Calling the API too (`setActiveProvider`) is refused with the same reason.

You cannot remove the last working engine while such a provider is active: the removal is refused and says to install or connect another engine, or to choose a different phone provider first.

## What is in the library

| Entry | Does | Setup | Audio leaves your servers |
|---|---|---|---|
| **Kokoro** | Text to speech, English, natural voices (recommended) | Installed on your servers (about 95 MB) | No |
| **Kitten TTS** | Text to speech, English, natural voices, a little less RAM | Installed on your servers (about 90 MB) | No |
| **Flite** | Text to speech, English, robotic but tiny (fallback) | Installed on your servers | No |
| **eSpeak NG** | Text to speech, 100+ languages | Installed on your servers (GPL-3.0, see below) | No |
| **Kokoro (German)** | Text to speech, German, natural voice | Installed on your servers (about 320 MB, uses eSpeak NG) | No |
| **TinyASR** | Speech recognition, 75 languages, understands while the person speaks | Installed on your servers (30 to 40 MB per language pack) | No |
| **Whisper** | Speech recognition, English or many languages depending on the model | Installed on your servers (model download) | No |
| **Your own speech server** | Both | Your own server with an OpenAI-compatible audio API | Only to your server |
| **OpenAI audio API** | Both | API key | Yes, to OpenAI |
| **Twilio speech** | Both | Nothing to install, Twilio provider only | Yes, to Twilio |

Use the **Language** filter above the cards to see only the engines (and voices) that speak a language. An engine that does not name its languages, such as a server of your own, stays in the list. **Details** on a card shows the requirements, the typical speed, cost, privacy, strengths and limitations, and the license of the engine and of every file it downloads.

## Natural voices on your own servers

**Kokoro** and **Kitten TTS** are small neural models that run on the CPU of your Checkstack servers, with no GPU and no account. They come from the *Neural speech voices* plugin, so the library lists them like any other engine.

| | Kokoro | Kitten TTS |
|---|---|---|
| CPU | 2 cores minimum, 4 recommended | 2 cores minimum, 4 recommended |
| RAM | about 1.2 GB on each server that speaks | about 1 GB |
| Download | about 95 MB | about 90 MB |
| Voices | 5 American and 4 British English voices | 11 American English voices |
| License | Apache-2.0 | Apache-2.0 |

All voices of a model are installed with it, so switching voices downloads nothing. Kitten TTS speaks American English. Kokoro offers two variants under **Languages and voices**, and you pick one before you install:

- **English (US and UK)**: American and British English voices. Nothing else is downloaded.
- **Multilingual**: adds Spanish, French, Italian, Brazilian Portuguese and Hindi voices. It uses eSpeak NG (GPL-3.0) to read those languages: eSpeak NG is downloaded from Alpine when you install the variant (you accept its license first), runs as a separate program and is never part of the Checkstack image. You cannot uninstall the eSpeak NG card while Multilingual is in use. The **Language** filter also lists cards whose other variant offers the language, with a note naming that variant.

The **Language** filter and the voice list follow the installed variant: Spanish and the other voices appear only after you install Multilingual. Previews speak a sample in the voice's own language. Call flows are written in English or German; the Spanish, French and other voices are for previews. In the card, **Voice** lists the voices grouped by dialect; **Preview** speaks a sample sentence on the server that answers and plays it in your browser, exactly as a caller hears it on the phone (8 kHz).

Only servers that actually speak load the model (the first time a call or preview needs it) and keep it in memory while it is used; a requirement check per server shows whether a server has the cores. The model uses `min(4, cores)` threads; set `CHECKSTACK_VOICE_TTS_THREADS` to change it.

## Speaking speed

If a voice talks too fast or too slowly on the phone, change its speed in **Settings > Organization > Voice calls > Voices**:

1. Find the voice marked **In use**. An engine with a single voice has the setting on its card.
2. Choose a value under **Speed**, from 70 % to 130 %. "Normal" is 100 %.
3. Click **Preview** to hear it at that speed before you save.
4. Click **Save changes**.

Each voice keeps its own speed. Calls use the new speed at once, and the fixed texts of your call flows are prepared again in the background. Every built-in voice starts at a speed that is easy to follow on a phone:

| Voices | Starting speed |
| --- | --- |
| Kokoro: Heart, Bella, Emma, Isabella, George | 90 % |
| Kokoro: Michael, Fenrir | 100 % |
| Kokoro: Nicole | 110 % |
| Kokoro: Fable | 80 % |
| Kokoro: French and Hindi voices | 90 % |
| Kokoro: Spanish, Italian and Portuguese voices | 80 % |
| Kokoro (German): Anna | 80 % |
| Kitten TTS: Otis, Max, Danny | 90 % |
| Kitten TTS: all other voices | 80 % |
| eSpeak NG | 90 % for German, 100 % otherwise |
| Flite | 90 % |

Any speed you save replaces the starting speed, for eSpeak NG in every language. Your own speech server and the OpenAI API start at 100 %. OpenAI's `gpt-4o-mini-tts` model and some speech servers ignore the speed.

An assistant can do the same: ask it to make a voice speak slower.

## German calls

**Kokoro (German)** speaks German with the voice **Anna**. It is a German version of Kokoro made by [Software Mansion](https://huggingface.co/software-mansion/Kokoro-82M-ExecuTorch) and published under Apache-2.0.

| | Kokoro (German) |
|---|---|
| CPU | 2 cores minimum, 4 recommended |
| RAM | about 1.4 GB on each server that speaks |
| Download | about 320 MB |
| Speaks | German only |
| Also installs | eSpeak NG (GPL-3.0), which knows how German is pronounced. You accept its license first. It runs as a separate program. |

> [!NOTE]
> The maker does not say whose recordings the voice was trained on. The voice style file is the same as that of Kokoro's English voice Heart.

You can install it next to the English Kokoro, so one server speaks both languages. A server that has spoken with both needs about 1.6 GB while both are loaded. A model that was not used for 15 minutes is released, and the next call loads it again in under a second. The memory is then free for the other model, but the server does not give it back to the system.

A [call flow](/checkstack/user-guide/concepts/call-flows/#languages) set to German uses a German voice automatically. English flows keep their voice. Checkstack reads dates, times, numbers, units, host names and common IT words in German. A rare product name can still sound wrong: add it under Pronunciations.

### Why the first words are heard quickly

A neural model takes a few seconds for a whole prompt on 2 to 4 cores, so Checkstack never waits for the whole prompt:

- A prompt is split into short chunks (sentences, then clauses of about 3 to 10 words). The first chunk is spoken as soon as it is ready while the next is computed.
- Every chunk is stored in your shared storage under its engine, voice and text. A fixed prompt such as "Press 1 to acknowledge" is synthesized once for the whole cluster. Fixed texts of a call flow are prepared in the background when you save it; a call then only synthesizes what it fills in (the problem title, the system name).
- Without shared large-file storage the chunks use the shared platform cache instead.

### Pronunciations

Before speaking, Checkstack reads dates ("2026-12-18" becomes "December eighteenth, twenty twenty six"), clock times, phone numbers digit by digit, and splits words such as "on-call". For words a model gets wrong, open **Settings > Organization > Voice calls > Pronunciations**:

- A **respelling** is read as ordinary words: `Kubernetes` as `koo ber net eez`.
- A **phonetic spelling (for experts)** uses the symbols of the International Phonetic Alphabet: `kˌubɚnˈɛtiz`.

A word you add applies to every text on every server and replaces the built-in pronunciation of that word. **Hear** speaks the word with the saved pronunciation. Prepared prompts that contain the word are rendered again in the background.

## Install a local engine

Click **Install** on a card. Nothing is downloaded by your browser or by the server that answered: the click writes one shared setting, and every Checkstack server then downloads its own checksum-verified copy into its data volume (`CHECKSTACK_DATA_DIR`, below `voice/engines/`). The card lists **Your servers** with a requirement check per server (CPU cores, architecture) and the install state of each: **Not installed**, **Installing 40%**, **Ready** or **Failed** with the reason. A failed install is retried every minute.

- A server that is still installing keeps serving normal traffic. It does not place a call that needs the engine; another server that is ready takes the call.
- With storage for large files set up (**Settings > Platform > Storage**), one server downloads each file from the internet and shares it with the others. Without one, every server downloads for itself, and the page says so.
- Uninstalling removes the setting; every server deletes its copy. The last working voice cannot be removed while a provider that speaks with Checkstack's engines is active.

## GPL licenses and what you agree to

Checkstack is licensed Elastic-2.0 and never ships software under an incompatible license. espeak-ng is GPL-3.0, so it is not in the image. You can still install it: the card shows a **license notice** and the **Install** button asks you to tick that you accept the terms. Checkstack records who accepted and when, and shows it under **Details** on the card. The same applies to the LGPL audio library that Flite and espeak-ng load (alsa-lib), which is why the Flite card shows a notice too.

## Connect your own speech server

On the card **Your own speech server**, open **Set up the connection** and enter the server address (for example `http://gpu-box:8000/v1`), the model and voice, and the **API key** (pick a stored secret, or create one there). Choosing a secret, or changing the address a saved key is sent to, needs the right to use secrets. Click **Test**: Checkstack speaks "Press one to acknowledge", transcribes it back and reports what it heard and how long each step took. Calls to the server use your outbound network settings (proxy, trusted certificates).

Example servers you can run yourself (reference only, Checkstack does not include them). Licenses verified on their GitHub pages: speaches (formerly faster-whisper-server) is MIT, Kokoro-FastAPI and the Kokoro-82M model are Apache-2.0. openedai-speech is AGPL-3.0: it runs as your own separate server, but check that license fits your use before you choose it. Check the license of any model you choose too.

```yaml
services:
  stt:
    image: ghcr.io/speaches-ai/speaches:latest-cuda   # MIT (formerly faster-whisper-server), speech recognition on a GPU
    ports: ["8000:8000"]
    deploy:
      resources:
        reservations:
          devices: [{ driver: nvidia, count: 1, capabilities: [gpu] }]
  tts:
    image: ghcr.io/remsky/kokoro-fastapi-gpu:latest   # Apache-2.0, Kokoro voices
    ports: ["8880:8880"]
    deploy:
      resources:
        reservations:
          devices: [{ driver: nvidia, count: 1, capabilities: [gpu] }]
```

speaches answers `/v1/audio/transcriptions` and Kokoro-FastAPI answers `/v1/audio/speech`. The connection form takes one server address for both, so put a reverse proxy in front that routes the two paths, or run one server that offers both endpoints.

## Choose the default per language

Once something is installed, **Default voice** and **Default for spoken answers** pick which engine speaks and listens. Open **Use another voice for one language** to make an exception. With "Automatic", the best installed engine wins.

## Air-gapped and corporate networks

Downloads follow the [outbound network settings](/checkstack/user-guide/guides/running-in-a-corporate-network/): proxy, mirror rules and custom certificate authorities. To prepare an offline install, export the offline bundle from the Outbound network page: it lists every pinned file of every library entry with its SHA-256.

### Upload the files (no internet access at all)

Each card of a voice that runs on your servers has **Details**, and there **Install without internet access**. It lists the files of the entry (the same URL, SHA-256 and size as the offline bundle). On a computer with internet access download each file, then upload it here:

1. Configure large-file storage first (an S3-compatible bucket or a shared folder in **Settings > Platform > Storage**). Without it the page says so and the upload controls stay disabled.
2. Choose the file under its row. The server streams it into the shared storage and checks the pinned SHA-256 and size while writing. A file that does not match is rejected with a clear message and nothing is stored. The row turns **Uploaded** when the file is accepted.
3. Click **Install** (or **Switch model**). Every server pulls the files from your storage and never contacts the internet.

You can upload before you install. You need the permission to manage phone providers. A file can be up to 2 GiB (`CHECKSTACK_MAX_UPLOAD_BYTES` raises or lowers that ceiling; every other endpoint keeps its own, lower limit).

## Prefetch for an init container

To start a pod with the engines and models already present, run the prefetch command once as an init container. It runs the same installer as the app, with the same settings: the proxy, mirror rules and trusted certificates saved under **Outbound network**, and the shared storage (a file the app or an upload already stored is pulled from there, not downloaded again). It installs every entry that is installed in the library, whisper models included; name entries to restrict it.

It reads the settings from the database, so it needs the environment the app pod has:

| Variable | Why |
|---|---|
| `DATABASE_URL` | The install list and the settings. Required. |
| `ENCRYPTION_MASTER_KEY` (and `ENCRYPTION_MASTER_KEY_PREVIOUS` during a key rotation) | Decrypts a proxy URL with credentials or an S3 secret key. |
| `CHECKSTACK_DATA_DIR` | Must be the SAME volume the app mounts (`/app/data`). |

Mirror credentials are read from the local secret store; a secret held by Vault cannot be read, so use a mirror without credentials there (the app still installs it at its own start).

```yaml
spec:
  initContainers:
    - name: speech-prefetch
      image: ghcr.io/enyineer/checkstack:1.0.0
      workingDir: /app
      command: ["bun", "run", "core/voice-speech-prefetch/src/main.ts"]
      envFrom:
        - secretRef:
            name: checkstack-env   # DATABASE_URL, ENCRYPTION_MASTER_KEY, ...
      env:
        - name: CHECKSTACK_DATA_DIR
          value: /app/data
      volumeMounts:
        - name: data
          mountPath: /app/data
```

The command exits 0 when everything is ready (or nothing is installed), 1 when an entry failed, 2 when it could not start. The app's own installer then finds the files and downloads nothing.
